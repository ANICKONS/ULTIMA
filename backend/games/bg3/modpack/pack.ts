// Один пак перевода сборки (перенос 1.x `packer.js` и `packValidator.js` с поправками).
//
//   Mods/<Folder>/meta.lsx                       без зависимостей: грузится после всей сборки
//   Mods/<Folder>/ULTIMA/translation.json        паспорт перевода (shared/passport.ts)
//   <путь каждого английского файла с папкой языка проекта>
//
// Перевод действует, только если лежит по зеркальному пути файла мода (layout.ts), поэтому на
// каждый английский файл — свой файл перевода со всей его таблицей. Наш пак грузится последним,
// поэтому запись без нашего перевода повторяет то, что игра показала бы без пака: перевод мода
// (файл на том же пути, иначе последний перевод ключа в сборке) → перевод игры для её ключа →
// английский как есть. Запись, совпадающая с текстом игры, всегда получает перевод игры (или
// мода): наш перевод того же текста под другим ключом его не перекрывает. Файл пишется, только
// если наш перевод в нём что-то меняет. Если мод уже кладёт перевод по этому пути, наш файл его
// перекрывает: записи того файла, которых нет в английском, переносятся как есть. Ключ, который
// есть в нескольких английских файлах (патч перекрывает базовый мод), во всех наших файлах
// получает перевод действующего текста: какой из наших файлов игра прочтёт последним, неважно.
//
// Проверка — как пак прочитает игра: Divine перечитывает готовый пак; meta.lsx, паспорт, все файлы, ни
// одного файла по пути языкового пака игры, Folder и UUID не заняты модами сборки, каждая
// запись каждого файла совпадает с тем, что писали.
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';
import { AppError, throwIfAborted } from '../../../core/errors';
import { resolveInside } from '../../../core/fs-safe';
import { writeFileAtomic } from '../../../core/atomic';
import { buildZip } from '../../../core/zip-write';
import type { ModpackPackInput, ModpackPackReport, PipelineContext } from '../../contract';
import { createDivine, type Divine } from '../divine';
import { larianFolder } from '../languages';
import { buildLocaBinary, fitsLocaBinary, parseLocaBinary } from '../loca-binary';
import {
  buildLocaXml,
  hasXmlInvalidChars,
  parseLocaXml,
  sanitizeLocaText,
  type LocaEntry,
} from '../loca-xml';
import {
  buildInfoJson,
  buildTranslationMetaLsx,
  decodeVersion64,
  encodeVersion64,
  parseMetaLsx,
} from '../meta-lsx';
import { DIVINE } from '../tools';
import { PASSPORT_FILE, parsePassport } from '../../shared/passport';
import type { Bg3ModpackData } from './collect';
import { loadVanilla } from './vanilla';

const segments = (path: string): string[] => path.split('/');
const isXml = (path: string): boolean => /\.xml$/i.test(path);

async function walk(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const nested = await Promise.all(
    entries.map((entry) => {
      const path = join(dir, entry.name);
      return entry.isDirectory() ? walk(path) : Promise.resolve([path]);
    }),
  );
  return nested.flat();
}

function verifyFailed(reason: string, details: Record<string, unknown> = {}): AppError {
  return new AppError('PACK_VERIFY_FAILED', 'Built modpack translation did not pass verification', {
    reason,
    ...details,
  });
}

export async function packBg3Modpack(
  input: ModpackPackInput,
  context: PipelineContext,
): Promise<ModpackPackReport> {
  return buildModpackPak(createDivine(await context.resolveTool(DIVINE.id)), input, context);
}

export async function buildModpackPak(
  divine: Divine,
  input: ModpackPackInput,
  context: PipelineContext,
): Promise<ModpackPackReport> {
  const data = input.scan.data as Bg3ModpackData;
  if (!Array.isArray(data?.sources)) {
    throw new AppError('NOT_FOUND', 'Modpack is not scanned', { reason: 'no-scan' });
  }
  const folder = input.pack.folder;
  const language = larianFolder(input.language);

  context.progress('vanilla', 0, 1);
  const vanilla = await loadVanilla(
    divine,
    {
      gamePath: input.gamePath,
      folder: language,
      cacheDir: input.cacheDir,
      tempDir: context.tempDir,
    },
    context.signal,
  );

  // Перевод модов, который действует в игре без нашего пака (последний по порядку загрузки), и
  // действующий английский текст ключа.
  const nativeByKey = new Map<string, string>();
  const effective = new Map<string, string>();
  for (const unit of input.scan.units) {
    effective.set(unit.key, unit.text);
    if (unit.native !== null && unit.native.text.trim() !== '') {
      nativeByKey.set(unit.key, unit.native.text);
    }
  }
  // Файлы перевода: по одному на английский файл (у файла на одном пути — один победитель,
  // collect.ts), записи — по порядку английского файла.
  const files = new Map<string, LocaEntry[]>();
  const report = {
    translated: 0,
    fromGame: 0,
    native: 0,
    english: 0,
    overridden: 0,
    sanitized: 0,
  };
  data.sources.forEach((source, index) => {
    if (index % 50 === 0) {
      throwIfAborted(context.signal);
      context.progress('write', index, data.sources.length);
    }
    const counts = { translated: 0, fromGame: 0, native: 0, english: 0, sanitized: 0 };
    let changes = 0;
    const keys = new Set<string>();
    const native = source.nativeEntries;
    const nativeText = new Map(native?.map(([uid, text]) => [uid, text]) ?? []);
    const entries: LocaEntry[] = source.entries.map(([uid, own, version]) => {
      keys.add(uid);
      const text = effective.get(uid) ?? own;
      const mod = nativeText.get(uid) ?? nativeByKey.get(uid) ?? null;
      const game = vanilla.target.get(uid) ?? null;
      const sameAsGame =
        game !== null && text.trim() !== '' && vanilla.english.get(uid)?.trim() === text.trim();
      const ours = sameAsGame ? null : input.resolve(uid, text);
      const shown = mod ?? game ?? text;
      // Наш перевод, равный показанному (принятый перевод мода), считается по источнику.
      if (ours !== null && ours !== shown) {
        counts.translated += 1;
        changes += 1;
      } else if (mod !== null) counts.native += 1;
      else if (game !== null) counts.fromGame += 1;
      else if (ours !== null) counts.translated += 1;
      else counts.english += 1;
      let out = (ours ?? shown).replace(/\r\n?/g, '\n');
      if (hasXmlInvalidChars(out)) {
        counts.sanitized += 1;
        out = sanitizeLocaText(out);
      }
      return { uid, version, text: out };
    });
    // Без нашего перевода файл повторил бы то, что игра и так показывает.
    if (changes === 0) return;
    if (native !== null) {
      for (const [uid, text, version] of native) {
        if (keys.has(uid)) continue;
        entries.push({ uid, version, text });
        counts.native += 1;
      }
      report.overridden += 1;
    }
    files.set(source.mirror, entries);
    report.translated += counts.translated;
    report.fromGame += counts.fromGame;
    report.native += counts.native;
    report.english += counts.english;
    report.sanitized += counts.sanitized;
  });
  if (files.size === 0) {
    throw new AppError('NO_STRINGS', 'Nothing is translated in the modpack yet', {
      reason: 'nothing-translated',
    });
  }

  // Сборка: meta.lsx и файлы. `.loca` пишется сам (тот же формат, что у Divine): файлов сотни.
  const stage = join(context.tempDir, 'stage');
  const metaPath = `Mods/${folder}/meta.lsx`;
  const passportPath = `Mods/${folder}/${PASSPORT_FILE}`;
  const version64 = encodeVersion64(1, 0, input.pack.revision ?? 0, input.pack.build);
  const metaFile = resolveInside(stage, ...segments(metaPath));
  await mkdir(dirname(metaFile), { recursive: true });
  await writeFile(
    metaFile,
    buildTranslationMetaLsx({
      name: input.pack.name,
      folder,
      uuid: input.pack.uuid,
      author: input.pack.author,
      description: input.pack.description,
      version64,
      saveVersion: { major: 4, minor: 8, revision: 0, build: 500 },
      dependency: null,
    }),
    'utf8',
  );
  const passportFile = resolveInside(stage, ...segments(passportPath));
  await mkdir(dirname(passportFile), { recursive: true });
  await writeFile(passportFile, JSON.stringify(input.passport), 'utf8');
  let written = 0;
  for (const [path, entries] of files) {
    if (written % 50 === 0) {
      throwIfAborted(context.signal);
      context.progress('write', written, files.size);
    }
    written += 1;
    const target = resolveInside(stage, ...segments(path));
    await mkdir(dirname(target), { recursive: true });
    if (isXml(path)) {
      await writeFile(target, buildLocaXml(entries), 'utf8');
    } else if (fitsLocaBinary(entries)) {
      await writeFile(target, buildLocaBinary(entries));
    } else {
      const xml = join(context.tempDir, 'convert', `${written}.xml`);
      await mkdir(dirname(xml), { recursive: true });
      await writeFile(xml, buildLocaXml(entries), 'utf8');
      await divine.convertLoca(xml, target, context.signal);
    }
  }

  context.progress('pack', 0, 1);
  const pak = join(context.tempDir, `${folder}.pak`);
  await divine.create(stage, pak, context.signal);

  context.progress('verify', 0, 1);
  await verify({
    divine,
    pak,
    metaPath,
    passportPath,
    passport: input.passport,
    folder,
    uuid: input.pack.uuid,
    files,
    data,
    vanilla: vanilla.paths,
    context,
  });

  context.progress('save', 0, 1);
  const info = buildInfoJson(
    {
      name: input.pack.name,
      folder,
      uuid: input.pack.uuid,
      author: input.pack.author,
      description: input.pack.description,
      version64,
    },
    null,
    new Date(),
  );
  await writeFileAtomic(
    input.outputPath,
    buildZip([
      { name: `${folder}.pak`, data: await readFile(pak) },
      { name: 'info.json', data: `${JSON.stringify(info, null, 2)}\n` },
    ]),
  );
  return {
    outputPath: input.outputPath,
    pakName: `${folder}.pak`,
    version: decodeVersion64(version64),
    files: files.size,
    entries: [...files.values()].reduce((sum, entries) => sum + entries.length, 0),
    ...report,
  };
}

async function verify(input: {
  divine: Divine;
  pak: string;
  metaPath: string;
  passportPath: string;
  passport: ModpackPackInput['passport'];
  folder: string;
  uuid: string;
  files: ReadonlyMap<string, readonly LocaEntry[]>;
  data: Bg3ModpackData;
  vanilla: readonly string[];
  context: PipelineContext;
}): Promise<void> {
  const { divine, context } = input;
  const listing = new Set(
    (await divine.list(input.pak, context.signal)).map((entry) => entry.path.toLowerCase()),
  );
  const missing = [input.metaPath, input.passportPath, ...input.files.keys()].filter(
    (path) => !listing.has(path.toLowerCase()),
  );
  if (missing.length > 0) throw verifyFailed('missing-files', { files: missing.slice(0, 10) });
  const vanilla = new Set(input.vanilla.map((path) => path.toLowerCase()));
  const clash = [...input.files.keys()].filter((path) => vanilla.has(path.toLowerCase()));
  if (clash.length > 0) throw verifyFailed('collides-game', { files: clash.slice(0, 10) });
  const folderOwner = input.data.index.folders[input.folder.toLowerCase()];
  if (folderOwner !== undefined) throw verifyFailed('folder-taken', { owner: folderOwner });
  const uuidOwner = input.data.index.uuids[input.uuid.toLowerCase()];
  if (uuidOwner !== undefined) throw verifyFailed('uuid-taken', { owner: uuidOwner });

  const unpacked = join(context.tempDir, 'verify');
  await divine.extract(input.pak, unpacked, undefined, context.signal);
  const meta = parseMetaLsx(
    await readFile(resolveInside(unpacked, ...segments(input.metaPath)), 'utf8'),
  );
  if (meta === null || meta.uuid !== input.uuid || meta.folder !== input.folder) {
    throw verifyFailed('meta-mismatch');
  }
  const passport = parsePassport(
    await readFile(resolveInside(unpacked, ...segments(input.passportPath)), 'utf8'),
  );
  if (
    passport === null ||
    passport.pack.uuid !== input.passport.pack.uuid ||
    passport.entries.length !== input.passport.entries.length
  ) {
    throw verifyFailed('passport-mismatch');
  }
  const extracted = new Map(
    (await walk(unpacked)).map((file) => [
      relative(unpacked, file).split(sep).join('/').toLowerCase(),
      file,
    ]),
  );
  let index = 0;
  for (const [path, expected] of input.files) {
    if (index % 50 === 0) {
      throwIfAborted(context.signal);
      context.progress('verify', index, input.files.size);
    }
    index += 1;
    const file = extracted.get(path.toLowerCase());
    if (file === undefined) throw verifyFailed('missing-files', { files: [path] });
    const raw = await readFile(file);
    const packed = isXml(path) ? parseLocaXml(raw.toString('utf8')) : parseLocaBinary(raw);
    const samples: string[] = [];
    if (packed.length !== expected.length)
      samples.push(`count ${packed.length}/${expected.length}`);
    for (const [position, entry] of expected.entries()) {
      const actual = packed[position];
      if (
        actual?.uid !== entry.uid ||
        actual.text !== entry.text ||
        actual.version !== entry.version
      ) {
        samples.push(entry.uid);
        if (samples.length >= 10) break;
      }
    }
    if (samples.length > 0) throw verifyFailed('roundtrip', { file: path, samples });
  }
}
