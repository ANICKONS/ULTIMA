// Конвейер мода BG3: чтение пака и сборка перевода.
//
// Чтение: список пака → все файлы `Localization/<English>/` (включая близнецов, BG3-4) и
// meta.lsx оригинала → выборочная распаковка → XML каждого файла в кэш проекта.
// Сборка: в отдельной временной папке, без изменений кэша и исходника (BG3-1, DATA-7):
// meta.lsx перевода + зеркальные файлы локализации → пак → проверка каждой строки
// перечитыванием готового пака (BG3-19) → zip `{<Folder>.pak, info.json}` → атомарно в цель.
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { z } from 'zod';
import { withLanguageSuffix } from '@shared/languages';
import type { PackReport, ProjectMeta } from '@shared/projects';
import { writeFileAtomic } from '../../core/atomic';
import { AppError, throwIfAborted } from '../../core/errors';
import { resolveInside, sanitizeFileName } from '../../core/fs-safe';
import { buildZip } from '../../core/zip-write';
import type { ModPipeline, PipelineContext, SourceSnapshot, SourceString } from '../contract';
import { createDivine } from './divine';
import { toLarianFolder } from './folder';
import { larianFolder, SOURCE_LANGUAGE_FOLDER } from './languages';
import { isLocalizationFile, languageOf, mirrorLocalizationPath } from './layout';
import {
  buildLocaXml,
  hasXmlInvalidChars,
  parseLocaXml,
  sanitizeLocaText,
  type LocaEntry,
} from './loca-xml';
import {
  buildInfoJson,
  buildTranslationMetaLsx,
  decodeVersion64,
  DEFAULT_VERSION64,
  parseDependencies,
  parseMetaLsx,
  UUID_RE,
  type ModuleInfo,
} from './meta-lsx';
import { installTranslation } from './install';
import { DIVINE } from './tools';

const SaveVersionSchema = z.strictObject({
  major: z.number().int().nonnegative(),
  minor: z.number().int().nonnegative(),
  revision: z.number().int().nonnegative(),
  build: z.number().int().nonnegative(),
});

const ModuleInfoSchema = z.strictObject({
  name: z.string(),
  author: z.string(),
  description: z.string(),
  folder: z.string(),
  uuid: z.string(),
  version64: z.string(),
  md5: z.string(),
  publishHandle: z.string(),
  saveVersion: SaveVersionSchema,
});

/** Данные BG3 в снимке исходника. */
const Bg3DataSchema = z.strictObject({
  /** Папка языка оригинала (`English`). */
  sourceLanguage: z.string().min(1),
  /** Файлы локализации оригинала: путь в паке и XML в кэше (`files/0.xml`). */
  files: z.array(
    z.strictObject({ path: z.string().min(1), cached: z.string().regex(/^files\/\d+\.xml$/) }),
  ),
  /** meta.lsx оригинала; `null`, если в паке его нет. */
  meta: ModuleInfoSchema.nullable(),
});
type Bg3Data = z.infer<typeof Bg3DataSchema>;

const META_RE = /(^|\/)Mods\/([^/]+)\/meta\.lsx$/i;
/** Выборочная распаковка: локализация и meta.lsx, без текстур и моделей. */
const EXTRACT_EXPRESSION = '(?i)(^|/)Localization/|(^|/)Mods/[^/]+/meta\\.lsx$';

const isXmlForm = (path: string): boolean => extname(path).toLowerCase() === '.xml';
const segments = (path: string): string[] => path.split('/');

/**
 * Файлы оригинала: папка English, иначе язык с наибольшим числом файлов. Имена не
 * фильтруются: Mod Toolkit Larian кладёт весь текст мода в
 * `Localization/English/__MT_GEN_LOCA_<uuid>.loca` (1.x пропускал файлы на `__` и не видел
 * строк таких модов).
 */
function chooseSourceFiles(paths: readonly string[]): { language: string; files: string[] } {
  const groups = new Map<string, { language: string; files: string[] }>();
  for (const path of paths) {
    if (!isLocalizationFile(path)) continue;
    const language = languageOf(path);
    if (language === null) continue;
    const key = language.toLowerCase();
    const group = groups.get(key) ?? { language, files: [] };
    group.files.push(path);
    groups.set(key, group);
  }
  const english = groups.get(SOURCE_LANGUAGE_FOLDER.toLowerCase());
  const chosen = english ?? [...groups.values()].sort((a, b) => b.files.length - a.files.length)[0];
  if (chosen === undefined) {
    throw new AppError('NO_STRINGS', 'Mod has no localization files', {
      reason: 'no-localization',
    });
  }
  return { language: chosen.language, files: chosen.files.sort() };
}

function chooseMeta(paths: readonly string[], localization: readonly string[]): string | null {
  const metas = paths.filter((path) => META_RE.test(path));
  if (metas.length <= 1) return metas[0] ?? null;
  // Несколько модулей в одном паке: берём тот, в папке которого лежит локализация.
  const owner = metas.find((meta) => {
    const folder = META_RE.exec(meta)?.[2]?.toLowerCase();
    return localization.some((file) => file.toLowerCase().startsWith(`mods/${folder}/`));
  });
  return owner ?? metas[0] ?? null;
}

function parseData(snapshot: SourceSnapshot): Bg3Data {
  const parsed = Bg3DataSchema.safeParse(snapshot.data);
  if (!parsed.success) throw new AppError('DATA_CORRUPT', 'Cached mod data is damaged');
  return parsed.data;
}

function defaultDescription(original: string, language: string, folder: string): string {
  return language === 'ru'
    ? `Перевод мода ${original} на русский язык.`
    : `Translation of "${original}" to ${folder}.`;
}

async function readCachedEntries(cacheDir: string, cached: string): Promise<LocaEntry[]> {
  return parseLocaXml(await readFile(resolveInside(cacheDir, cached), 'utf8'));
}

/** Version64 перевода — как у оригинала (так же в `pack`). */
function translationVersion(original: ModuleInfo | null): string {
  return original?.version64 !== undefined && original.version64 !== ''
    ? original.version64
    : DEFAULT_VERSION64;
}

export const bg3Pipeline: ModPipeline = {
  // Пак в Mods и запись в порядке загрузки сразу после оригинала (install.ts).
  installer: {
    install({ zipPath, report, snapshot }, context) {
      const original = parseData(snapshot).meta;
      const originalUuid = original !== null && UUID_RE.test(original.uuid) ? original.uuid : null;
      return installTranslation(
        {
          zipPath,
          entry: {
            folder: report.folder,
            md5: '',
            name: report.name,
            publishHandle: '0',
            uuid: report.uuid,
            version64: translationVersion(original),
          },
          originalUuid,
          originalName: snapshot.mod.name,
        },
        context,
      );
    },
  },
  // XML локализации Larian, как экспорт и импорт 1.x: contentuid, version="1", текст.
  exchange: {
    filter: { name: 'Larian XML', extensions: ['xml'] },
    build: (strings) =>
      buildLocaXml(
        strings.map((item) => ({ uid: item.key, version: '1', text: sanitizeLocaText(item.text) })),
      ),
    parse: (xml) => parseLocaXml(xml).map((entry) => ({ key: entry.uid, text: entry.text })),
  },
  modFileExtensions: ['.pak'],
  outputFilter: { name: 'BG3 Mod Manager (zip)', extensions: ['zip'] },

  async ingest(modFile, cacheDir, context) {
    const divine = createDivine(await context.resolveTool(DIVINE.id));
    context.progress('read', 0, 1);
    const listing = (await divine.list(modFile, context.signal)).map((entry) => entry.path);
    const source = chooseSourceFiles(listing);
    const metaPath = chooseMeta(listing, source.files);

    const extracted = join(context.tempDir, 'extract');
    context.progress('extract', 0, 1);
    await divine.extract(modFile, extracted, EXTRACT_EXPRESSION, context.signal);

    const files: Bg3Data['files'] = [];
    const strings: SourceString[] = [];
    const seen = new Set<string>();
    await mkdir(join(cacheDir, 'files'), { recursive: true });
    for (const [index, path] of source.files.entries()) {
      throwIfAborted(context.signal);
      context.progress('convert', index, source.files.length);
      const from = resolveInside(extracted, ...segments(path));
      const cached = `files/${index}.xml`;
      const to = resolveInside(cacheDir, cached);
      if (isXmlForm(path)) await copyFile(from, to);
      else await divine.convertLoca(from, to, context.signal);
      for (const entry of await readCachedEntries(cacheDir, cached)) {
        if (seen.has(entry.uid)) continue;
        seen.add(entry.uid);
        strings.push({ key: entry.uid, text: entry.text });
      }
      files.push({ path, cached });
    }
    if (strings.length === 0) {
      throw new AppError('NO_STRINGS', 'Mod localization is empty', { reason: 'empty' });
    }

    let meta: ModuleInfo | null = null;
    if (metaPath !== null) {
      meta = parseMetaLsx(await readFile(resolveInside(extracted, ...segments(metaPath)), 'utf8'));
    }
    const data: Bg3Data = { sourceLanguage: source.language, files, meta };
    return {
      mod: {
        name:
          meta?.name !== undefined && meta.name !== ''
            ? meta.name
            : basename(modFile, extname(modFile)),
        author: meta?.author ?? '',
        description: meta?.description ?? '',
        version: decodeVersion64(meta?.version64 ?? DEFAULT_VERSION64),
      },
      strings,
      data,
    };
  },

  defaultMeta(snapshot, language, uuid): ProjectMeta {
    const name = withLanguageSuffix(snapshot.mod.name, language);
    let folder = 'English';
    try {
      folder = larianFolder(language);
    } catch {
      // Язык без папки Larian: описание всё равно нужно, сборка сообщит об ошибке.
    }
    return {
      name,
      author: snapshot.mod.author,
      description: defaultDescription(snapshot.mod.name, language, folder),
      uuid,
    };
  },

  outputFileName(project) {
    return `${sanitizeFileName(project.meta.name, 'translation')}.zip`;
  },

  async pack(
    { project, snapshot, cacheDir, outputPath },
    context: PipelineContext,
  ): Promise<PackReport> {
    const data = parseData(snapshot);
    const divine = createDivine(await context.resolveTool(DIVINE.id));
    const targetLanguage = larianFolder(project.target.language);
    if (targetLanguage.toLowerCase() === data.sourceLanguage.toLowerCase()) {
      throw new AppError('VALIDATION', 'Target language equals the source language', {
        reason: 'same-language',
      });
    }
    const original = data.meta;
    const originalName = snapshot.mod.name;
    const name =
      project.meta.name.trim() || withLanguageSuffix(originalName, project.target.language);
    const uuid = project.meta.uuid;
    const folder = toLarianFolder(name, uuid);
    const author = project.meta.author.trim() || original?.author || '';
    const description =
      project.meta.description.trim() ||
      defaultDescription(originalName, project.target.language, targetLanguage);
    const version64 =
      original?.version64 !== undefined && original.version64 !== ''
        ? original.version64
        : DEFAULT_VERSION64;

    const stage = join(context.tempDir, 'stage');
    const metaPath = `Mods/${folder}/meta.lsx`;
    const metaXml = buildTranslationMetaLsx({
      name,
      folder,
      uuid,
      author,
      description,
      version64,
      saveVersion: original?.saveVersion ?? { major: 4, minor: 8, revision: 0, build: 500 },
      dependency: original,
    });
    const metaFile = resolveInside(stage, ...segments(metaPath));
    await mkdir(dirname(metaFile), { recursive: true });
    await writeFile(metaFile, metaXml, 'utf8');

    // Зеркальные файлы перевода: те же имена и формат, другая папка языка.
    const expected = new Map<string, LocaEntry[]>();
    const sourceKeys = new Set(snapshot.strings.map((item) => item.key));
    const sanitized = new Set<string>();
    for (const [index, file] of data.files.entries()) {
      throwIfAborted(context.signal);
      context.progress('write', index, data.files.length);
      const entries = (await readCachedEntries(cacheDir, file.cached)).map((entry) => {
        const translation = project.translations[entry.uid];
        // Переносы строк из редактора (\r\n) приводятся к виду, в котором их хранит игра.
        let text =
          translation !== undefined && translation.trim() !== ''
            ? translation.replace(/\r\n?/g, '\n')
            : entry.text;
        if (hasXmlInvalidChars(text)) {
          sanitized.add(entry.uid);
          text = sanitizeLocaText(text);
        }
        return { uid: entry.uid, version: entry.version, text };
      });
      const mirrored = mirrorLocalizationPath(file.path, targetLanguage);
      const target = resolveInside(stage, ...segments(mirrored));
      await mkdir(dirname(target), { recursive: true });
      const xml = buildLocaXml(entries);
      if (isXmlForm(file.path)) {
        await writeFile(target, xml, 'utf8');
      } else {
        const temp = join(context.tempDir, 'convert', `${index}.xml`);
        await mkdir(dirname(temp), { recursive: true });
        await writeFile(temp, xml, 'utf8');
        await divine.convertLoca(temp, target, context.signal);
      }
      expected.set(mirrored, entries);
    }

    context.progress('pack', 0, 1);
    const pak = join(context.tempDir, `${folder}.pak`);
    await divine.create(stage, pak, context.signal);

    context.progress('verify', 0, 1);
    await verifyPack({ divine, pak, context, metaPath, folder, uuid, name, original, expected });

    context.progress('save', 0, 1);
    const info = buildInfoJson(
      { name, folder, uuid, author, description, version64 },
      original,
      new Date(),
    );
    const zip = buildZip([
      { name: `${folder}.pak`, data: await readFile(pak) },
      { name: 'info.json', data: `${JSON.stringify(info, null, 2)}\n` },
    ]);
    await writeFileAtomic(outputPath, zip);

    const translated = snapshot.strings.filter(
      (item) => (project.translations[item.key] ?? '').trim() !== '',
    ).length;
    const stale = Object.entries(project.translations).filter(
      ([key, text]) => text.trim() !== '' && !sourceKeys.has(key),
    ).length;
    return {
      outputPath,
      name,
      folder,
      uuid,
      files: expected.size,
      strings: snapshot.strings.length,
      translated,
      stale,
      sanitized: sanitized.size,
    };
  },
};

interface VerifyInput {
  divine: ReturnType<typeof createDivine>;
  pak: string;
  context: PipelineContext;
  metaPath: string;
  folder: string;
  uuid: string;
  name: string;
  original: ModuleInfo | null;
  expected: ReadonlyMap<string, readonly LocaEntry[]>;
}

/** Перечитывает готовый пак так, как его прочитает игра, и сверяет каждую строку. */
async function verifyPack(input: VerifyInput): Promise<void> {
  const { divine, pak, context } = input;
  const fail = (reason: string, details: Record<string, unknown> = {}): never => {
    throw new AppError('PACK_VERIFY_FAILED', 'Built translation did not pass verification', {
      reason,
      ...details,
    });
  };
  const listing = new Map(
    (await divine.list(pak, context.signal)).map((entry) => [entry.path.toLowerCase(), entry.path]),
  );
  const required = [input.metaPath, ...input.expected.keys()];
  const missing = required.filter((path) => !listing.has(path.toLowerCase()));
  if (missing.length > 0) fail('missing-files', { files: missing.slice(0, 10) });

  const unpacked = join(context.tempDir, 'verify');
  await divine.extract(pak, unpacked, undefined, context.signal);

  const metaXml = await readFile(resolveInside(unpacked, ...segments(input.metaPath)), 'utf8');
  const meta = parseMetaLsx(metaXml);
  if (meta === null) fail('meta-invalid');
  if (
    meta !== null &&
    (meta.uuid !== input.uuid || meta.folder !== input.folder || meta.name !== input.name)
  ) {
    fail('meta-mismatch', { uuid: meta.uuid, folder: meta.folder });
  }
  const dependencies = parseDependencies(metaXml);
  if (dependencies.includes(input.uuid.toLowerCase())) fail('self-dependency');
  if (
    input.original !== null &&
    input.original.uuid !== '' &&
    !dependencies.includes(input.original.uuid.toLowerCase())
  ) {
    fail('dependency-missing', { dependency: input.original.uuid });
  }

  let index = 0;
  for (const [path, expected] of input.expected) {
    throwIfAborted(context.signal);
    const real = listing.get(path.toLowerCase()) ?? path;
    const file = resolveInside(unpacked, ...segments(real));
    let xml: string;
    if (isXmlForm(real)) {
      xml = await readFile(file, 'utf8');
    } else {
      const back = join(context.tempDir, 'verify-xml', `${index}.xml`);
      await mkdir(dirname(back), { recursive: true });
      await divine.convertLoca(file, back, context.signal);
      xml = await readFile(back, 'utf8');
    }
    index += 1;
    const packed = parseLocaXml(xml);
    const samples: string[] = [];
    if (packed.length !== expected.length)
      samples.push(`count ${packed.length}/${expected.length}`);
    for (const [position, entry] of expected.entries()) {
      const actual = packed[position];
      if (
        actual === undefined ||
        actual.uid !== entry.uid ||
        actual.text !== entry.text ||
        actual.version !== entry.version
      ) {
        samples.push(entry.uid);
        if (samples.length >= 10) break;
      }
    }
    if (samples.length > 0) fail('roundtrip', { file: path, samples });
  }
}
