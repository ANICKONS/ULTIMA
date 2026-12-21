import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, sep } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildLocaBinary as buildGameLoca } from '../../../../tests/helpers/loca';
import { createTempDir } from '../../../../tests/helpers/temp';
import { extractZip, listZip } from '../../../core/archive';
import type {
  ModpackPackInput,
  ModpackPassport,
  ModpackUnit,
  PipelineContext,
} from '../../contract';
import { createDivine, type Divine } from '../divine';
import { parseLocaBinary } from '../loca-binary';
import { parseLocaXml } from '../loca-xml';
import { parseMetaLsx } from '../meta-lsx';
import { mcmHandle } from '../mcm';
import type { Bg3ModpackData, ModpackSourceFile } from './collect';
import { buildModpackPak } from './pack';
import { scanPak } from './pak-scan';

let temp: Awaited<ReturnType<typeof createTempDir>>;
beforeEach(async () => {
  temp = await createTempDir();
});
afterEach(() => temp.cleanup());

const GAME_FILES: Record<string, Record<string, Buffer>> = {
  'English.pak': {
    'Localization/English/english.loca': buildGameLoca([
      { uid: 'hGame', text: 'Fireball' },
      { uid: 'hDiff', text: 'Original' },
    ]),
  },
  'Russian.pak': {
    'Localization/Russian/russian.loca': buildGameLoca([
      { uid: 'hGame', text: 'Огненный шар' },
      { uid: 'hDiff', text: 'Оригинал' },
    ]),
  },
};

async function walk(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) =>
      entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)],
    ),
  );
  return nested.flat();
}

/** Divine в памяти: паки игры — готовые файлы, собранный пак — снимок папки сборки. */
function fakeDivine(options: { tamper?: (path: string, data: Buffer) => Buffer } = {}) {
  const built = new Map<string, Map<string, Buffer>>();
  /** Приоритет каждого собранного пака. */
  const priorities = new Map<string, number>();
  const divine: Divine = {
    list(pak) {
      const files = built.get(pak);
      if (files === undefined) return Promise.reject(new Error(`unknown pak ${pak}`));
      return Promise.resolve([...files].map(([path, data]) => ({ path, size: data.length })));
    },
    async extract(pak, destination) {
      const files = built.get(pak) ?? new Map(Object.entries(GAME_FILES[basename(pak)] ?? {}));
      for (const [path, data] of files) {
        const target = join(destination, ...path.split('/'));
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, data);
      }
    },
    async create(source, pak, createOptions) {
      priorities.set(pak, createOptions?.priority ?? 0);
      const files = new Map<string, Buffer>();
      for (const file of await walk(source)) {
        const path = relative(source, file).split(sep).join('/');
        const data = await readFile(file);
        files.set(path, options.tamper?.(path, data) ?? data);
      }
      built.set(pak, files);
      await writeFile(pak, 'PAK');
    },
    convertLoca: () => Promise.reject(new Error('not expected')),
  };
  return { divine, built, priorities };
}

async function game(): Promise<string> {
  const dir = join(temp.dir, 'game', 'Data', 'Localization');
  await mkdir(join(dir, 'Russian'), { recursive: true });
  await writeFile(join(dir, 'English.pak'), 'pak');
  await writeFile(join(dir, 'Russian', 'Russian.pak'), 'pak');
  return join(temp.dir, 'game');
}

const source = (
  path: string,
  entries: [string, string][],
  native: [string, string][] | null = null,
): ModpackSourceFile => ({
  mod: 0,
  pak: 'D:/mods/A/PAK_FILES/A.pak',
  path,
  mirror: path.replace('/English/', '/Russian/'),
  native: native === null ? null : 'Mod RU / Mod RU.pak',
  nativeEntries: native?.map(([uid, text]) => [uid, text, '1']) ?? null,
  entries: entries.map(([uid, text]) => [uid, text, '1']),
});

const PACK = {
  name: 'DIQ_RU',
  folder: 'DIQ_RU_1234abcd',
  uuid: '0f1e2d3c-4b5a-4968-8776-655443322110',
  author: 'ULTIMA',
  description: 'Перевод сборки «DIQ».',
  build: 3,
  revision: 148,
};

const PASSPORT: ModpackPassport = {
  format: 'ultima-modpack-translation',
  version: 1,
  language: 'ru',
  modpack: 'DIQ',
  pack: { name: PACK.name, folder: PACK.folder, uuid: PACK.uuid, build: 3, revision: 148 },
  author: 'ULTIMA',
  createdAt: '2026-12-15T10:00:00.000Z',
  engines: ['google'],
  entries: [['hOurs', 'hash', 'Hello', 'Привет', 'ai', 0, 1]],
};

async function pack(
  data: Bg3ModpackData,
  translations: Record<string, string>,
  divine: Divine = fakeDivine().divine,
  units: ModpackUnit[] = [],
) {
  const phases: string[] = [];
  const tempDir = await mkdtemp(join(temp.dir, 'op-'));
  const input: ModpackPackInput = {
    scan: { units, data },
    resolve: (key) => translations[key] ?? null,
    pack: PACK,
    passport: PASSPORT,
    gamePath: await game(),
    language: 'ru',
    cacheDir: join(temp.dir, 'cache'),
    outputPath: join(temp.dir, 'out', 'DIQ_RU.zip'),
  };
  const context: PipelineContext = {
    tempDir,
    resolveTool: () => Promise.resolve('Divine.exe'),
    progress: (phase) => {
      if (phases.at(-1) !== phase) phases.push(phase);
    },
  };
  const report = await buildModpackPak(divine, input, context);
  return { report, phases, input };
}

const index = (patch: Partial<Bg3ModpackData['index']> = {}): Bg3ModpackData['index'] => ({
  paths: {},
  folders: {},
  uuids: {},
  vanilla: [],
  ...patch,
});

const entriesOf = (files: Map<string, Buffer>, path: string) => {
  const data = files.get(path);
  if (data === undefined) throw new Error(`no ${path}`);
  return (path.endsWith('.xml') ? parseLocaXml(data.toString('utf8')) : parseLocaBinary(data)).map(
    (entry) => [entry.uid, entry.text],
  );
};

describe('пак перевода сборки', () => {
  it('меню модов: своя локализация на мод, blueprint с хэндлами — только если они нужны, пак с наибольшим приоритетом', async () => {
    const { divine, built, priorities } = fakeDivine();
    const blueprintPath = 'Mods/Menu/MCM_blueprint.json';
    const locaPath = 'Localization/Russian/ULTIMA_MCM_Menu.loca';
    const text = JSON.stringify({
      Settings: [
        { Id: 'on', Name: 'Enable', Type: 'checkbox', Default: true },
        { Id: 'tip', Name: 'Tip', Type: 'checkbox', Handles: { NameHandle: 'hTip' } },
      ],
    });
    const generated = mcmHandle('Menu', 'setting:on.name');
    const mcmUnit = (
      key: string,
      english: string,
      native: ModpackUnit['native'] = null,
    ): ModpackUnit => ({
      key,
      text: english,
      hash: '',
      version: '1',
      mods: [0],
      vanilla: false,
      native,
      official: null,
    });
    const units = [
      mcmUnit(generated, 'Enable'),
      mcmUnit('hTip', 'Tip', { text: 'Совет из мода', version: '1', mod: 1 }),
      mcmUnit('hNone', 'None'),
    ];
    const data: Bg3ModpackData = {
      sources: [],
      index: index(),
      mcm: [
        {
          mod: 0,
          path: blueprintPath,
          owner: 'Menu',
          text,
          keys: [generated, 'hTip', 'hNone'],
          generated: [generated],
          mirror: locaPath,
          // Файл ULTIMA на том же пути (пак перевода мода): его записи переносятся.
          nativeEntries: [['hOld', 'Старое', '1']],
        },
      ],
    };
    const latest = () => {
      const files = [...built.values()].at(-1);
      if (files === undefined) throw new Error('pak was not built');
      return files;
    };

    const { report } = await pack(data, { [generated]: 'Включить' }, divine, units);
    // Свой blueprint в паке: игра не покажет пак в списке модов — сборка об этом скажет.
    expect(report).toMatchObject({ files: 1, translated: 1, native: 2, menuFiles: 1 });
    // Приоритет пака — наибольший: иначе игра берёт blueprint мода (у него бывает 100).
    expect([...priorities.values()].at(-1)).toBe(255);
    expect([...latest().keys()].sort()).toEqual([
      locaPath,
      'Mods/DIQ_RU_1234abcd/ULTIMA/translation.json',
      'Mods/DIQ_RU_1234abcd/meta.lsx',
      blueprintPath,
    ]);
    expect(entriesOf(latest(), locaPath)).toEqual([
      [generated, 'Включить'],
      ['hTip', 'Совет из мода'],
      ['hOld', 'Старое'],
    ]);
    expect(JSON.parse(latest().get(blueprintPath)?.toString('utf8') ?? '')).toEqual({
      Settings: [
        {
          Id: 'on',
          Name: 'Enable',
          Type: 'checkbox',
          Default: true,
          Handles: { NameHandle: generated },
        },
        { Id: 'tip', Name: 'Tip', Type: 'checkbox', Handles: { NameHandle: 'hTip' } },
      ],
    });

    // Переведена только строка с хэндлом мода — blueprint мода не перекрывается.
    const own = await pack(data, { hTip: 'Совет' }, divine, units);
    expect(own.report.menuFiles).toBe(0);
    expect(latest().has(blueprintPath)).toBe(false);
    expect(entriesOf(latest(), locaPath)).toEqual([
      ['hTip', 'Совет'],
      ['hOld', 'Старое'],
    ]);

    // Своего перевода нет — меню модов в пак не идёт.
    await expect(pack(data, {}, divine, units)).rejects.toMatchObject({ code: 'NO_STRINGS' });
  });

  it('наш перевод, иначе то, что игра показала бы без пака; zip с паком и info.json', async () => {
    const { divine, built } = fakeDivine();
    const data: Bg3ModpackData = {
      sources: [
        source('Mods/A/Localization/English/a.loca', [
          ['hOurs', 'Hello'],
          // Совпадает с игрой — перевод игры, даже если тот же текст мы перевели иначе.
          ['hGame', ' Fireball '],
          // Мод поменял текст ключа игры: без нашего перевода игра покажет свой перевод.
          ['hDiff', 'Changed by mod'],
          // Перевод ключа есть в другом моде сборки.
          ['hOther', 'Other mod text'],
          ['hEng', 'Untouched'],
        ]),
        // Ничего не переведено — файла нет: игра покажет то же, что и без пака.
        source('Mods/B/Localization/English/b.loca', [['hNone', 'Nothing']]),
        // Корневой перевод мода на том же пути: наш пак его перекрывает и переносит лишние записи.
        source(
          'Localization/English/c.xml',
          [
            ['hKept', 'Mod text'],
            ['hNew', 'Other'],
          ],
          [
            ['hKept', 'Перевод мода'],
            ['hExtra', 'Лишняя'],
          ],
        ),
        // Перевод мода и так полный — свой файл не нужен.
        source('Mods/D/Localization/English/d.loca', [['hD', 'D']], [['hD', 'Д']]),
        // Наш «перевод» — принятый перевод мода из другого файла: ничего не меняет.
        source('Mods/E/Localization/English/e.loca', [['hOther', 'Other mod text']]),
      ],
      index: index(),
    };
    const units: ModpackUnit[] = [
      {
        key: 'hOther',
        text: 'Other mod text',
        hash: '',
        version: '1',
        mods: [0],
        vanilla: false,
        native: { text: 'Из другого мода', version: '1', mod: 1 },
        official: null,
      },
    ];
    const { report, phases } = await pack(
      data,
      // hOther: сервис отдаёт принятый перевод мода как наш.
      { hOurs: 'Привет', hNew: 'Другое', hGame: 'Свой шар', hOther: 'Из другого мода' },
      divine,
      units,
    );

    expect(report).toEqual({
      outputPath: join(temp.dir, 'out', 'DIQ_RU.zip'),
      pakName: 'DIQ_RU_1234abcd.pak',
      version: '1.0.148.3',
      files: 2,
      entries: 8,
      translated: 2,
      fromGame: 2,
      native: 3,
      english: 1,
      overridden: 1,
      sanitized: 0,
      menuFiles: 0,
    });
    expect(phases).toEqual(['vanilla', 'write', 'pack', 'verify', 'save']);

    const files = [...built.values()][0];
    if (files === undefined) throw new Error('pak was not built');
    // Файл из папки мода — в папке пака сборки, с папкой мода в имени: в папках чужих модулей
    // файлов нет, пак виден в списке модов игры.
    expect([...files.keys()].sort()).toEqual([
      'Localization/Russian/c.xml',
      'Mods/DIQ_RU_1234abcd/Localization/Russian/A_a.loca',
      'Mods/DIQ_RU_1234abcd/ULTIMA/translation.json',
      'Mods/DIQ_RU_1234abcd/meta.lsx',
    ]);
    expect(
      JSON.parse(files.get('Mods/DIQ_RU_1234abcd/ULTIMA/translation.json')?.toString('utf8') ?? ''),
    ).toEqual(PASSPORT);
    expect(entriesOf(files, 'Mods/DIQ_RU_1234abcd/Localization/Russian/A_a.loca')).toEqual([
      ['hOurs', 'Привет'],
      ['hGame', 'Огненный шар'],
      ['hDiff', 'Оригинал'],
      ['hOther', 'Из другого мода'],
      ['hEng', 'Untouched'],
    ]);
    expect(entriesOf(files, 'Localization/Russian/c.xml')).toEqual([
      ['hKept', 'Перевод мода'],
      ['hNew', 'Другое'],
      ['hExtra', 'Лишняя'],
    ]);
    const meta = parseMetaLsx(files.get('Mods/DIQ_RU_1234abcd/meta.lsx')?.toString('utf8') ?? '');
    expect(meta).toMatchObject({ uuid: PACK.uuid, folder: PACK.folder, name: 'DIQ_RU' });
    expect(meta?.version64).toBe(String((1n << 55n) + (148n << 31n) + 3n));

    const zip = join(temp.dir, 'out', 'DIQ_RU.zip');
    expect((await listZip(zip)).map((entry) => entry.path).sort()).toEqual([
      'DIQ_RU_1234abcd.pak',
      'info.json',
    ]);
    await extractZip(zip, join(temp.dir, 'unzipped'));
    const info = JSON.parse(await readFile(join(temp.dir, 'unzipped', 'info.json'), 'utf8')) as {
      Mods: { UUID: string; Folder: string; Version: string; Dependencies: unknown[] }[];
    };
    expect(info.Mods[0]).toMatchObject({
      UUID: PACK.uuid,
      Folder: PACK.folder,
      Version: '1.0.148.3',
      Dependencies: [],
    });
  });

  it('ключ в базовом моде и в патче — в обоих наших файлах перевод действующего текста', async () => {
    const { divine, built } = fakeDivine();
    const data: Bg3ModpackData = {
      sources: [
        source('Mods/Base/Localization/English/base.loca', [
          ['hShared', 'Old text'],
          ['hBase', 'Base only'],
        ]),
        source('Mods/Patch/Localization/English/patch.loca', [['hShared', 'Patched text']]),
      ],
      index: index(),
    };
    const units: ModpackUnit[] = [
      ['hShared', 'Patched text'],
      ['hBase', 'Base only'],
    ].map(([key, text]) => ({
      key: key ?? '',
      text: text ?? '',
      hash: '',
      version: '1',
      mods: [0],
      vanilla: false,
      native: null,
      official: null,
    }));
    await pack(data, { hShared: 'Исправленный текст', hBase: 'Только база' }, divine, units);
    const files = [...built.values()][0];
    if (files === undefined) throw new Error('pak was not built');
    expect(entriesOf(files, 'Mods/DIQ_RU_1234abcd/Localization/Russian/Base_base.loca')).toEqual([
      ['hShared', 'Исправленный текст'],
      ['hBase', 'Только база'],
    ]);
    expect(entriesOf(files, 'Mods/DIQ_RU_1234abcd/Localization/Russian/Patch_patch.loca')).toEqual([
      ['hShared', 'Исправленный текст'],
    ]);
  });

  it('перевод мода в папке мода наш файл не перекрывает: его записи не переносятся', async () => {
    const { divine, built } = fakeDivine();
    const data: Bg3ModpackData = {
      sources: [
        source(
          'Mods/M/Localization/English/m.xml',
          [
            ['hKept', 'Mod text'],
            ['hNew', 'Other'],
          ],
          [
            ['hKept', 'Перевод мода'],
            ['hExtra', 'Лишняя'],
          ],
        ),
      ],
      index: index(),
    };
    const { report } = await pack(data, { hNew: 'Другое' }, divine);
    expect(report).toMatchObject({ files: 1, entries: 2, overridden: 0 });
    const files = [...built.values()][0];
    if (files === undefined) throw new Error('pak was not built');
    // Файл мода остаётся и действует сам: в нашем — только записи английского файла.
    expect(entriesOf(files, 'Mods/DIQ_RU_1234abcd/Localization/Russian/M_m.xml')).toEqual([
      ['hKept', 'Перевод мода'],
      ['hNew', 'Другое'],
    ]);
  });

  it('ничего не переведено — NO_STRINGS', async () => {
    const data: Bg3ModpackData = {
      sources: [source('Localization/English/x.loca', [['h1', 'Text']])],
      index: index(),
    };
    await expect(pack(data, {})).rejects.toMatchObject({ code: 'NO_STRINGS' });
  });

  it('проверка: путь языкового пака игры, занятые папка и UUID, запись не совпала', async () => {
    const sources = [source('Localization/English/x.loca', [['h1', 'Text']])];
    const ours = { h1: 'Текст' };
    // Мод кладёт английский файл под именем файла игры: перевод перекрыл бы перевод игры.
    await expect(
      pack(
        {
          sources: [source('Localization/English/russian.loca', [['h1', 'Text']])],
          index: index(),
        },
        ours,
      ),
    ).rejects.toMatchObject({ code: 'PACK_VERIFY_FAILED', details: { reason: 'collides-game' } });
    await expect(
      pack({ sources, index: index({ folders: { diq_ru_1234abcd: 'Old / Old.pak' } }) }, ours),
    ).rejects.toMatchObject({
      code: 'PACK_VERIFY_FAILED',
      details: { reason: 'folder-taken', owner: 'Old / Old.pak' },
    });
    await expect(
      pack({ sources, index: index({ uuids: { [PACK.uuid]: 'Old / Old.pak' } }) }, ours),
    ).rejects.toMatchObject({ code: 'PACK_VERIFY_FAILED', details: { reason: 'uuid-taken' } });

    const broken = fakeDivine({
      tamper: (path, data) =>
        path.endsWith('.loca')
          ? Buffer.from(data.toString('latin1').replace('h1', 'h2'), 'latin1')
          : data,
    });
    await expect(pack({ sources, index: index() }, ours, broken.divine)).rejects.toMatchObject({
      code: 'PACK_VERIFY_FAILED',
      details: { reason: 'roundtrip', file: 'Localization/Russian/x.loca', samples: ['h1'] },
    });
  });

  it('скан без данных сборки — NOT_FOUND', async () => {
    await expect(pack({} as Bg3ModpackData, {})).rejects.toMatchObject({
      code: 'NOT_FOUND',
      details: { reason: 'no-scan' },
    });
  });
});

// Настоящий Divine (если установлен у разработчика): паспорт кладётся в пак и читается сканом.
const DIVINE_EXE = [
  process.env.APPDATA &&
    join(process.env.APPDATA, 'ULTIMA-dev', 'Tools', 'BG3', 'divine', '1.20.4', 'Divine.exe'),
].find((path) => path !== undefined && path !== '' && existsSync(path));

describe.skipIf(DIVINE_EXE === undefined)(
  'пак перевода сборки и Divine',
  { timeout: 120_000 },
  () => {
    it('паспорт в готовом паке читает скан сборки', async () => {
      const real = createDivine(DIVINE_EXE ?? '');
      const fake = fakeDivine().divine;
      // Паки игры — заглушки, всё остальное делает настоящий Divine.
      const divine: Divine = {
        ...real,
        extract: (pak, destination, expression, signal) =>
          basename(pak) in GAME_FILES
            ? fake.extract(pak, destination, expression, signal)
            : real.extract(pak, destination, expression, signal),
      };
      const data: Bg3ModpackData = {
        sources: [source('Mods/A/Localization/English/a.loca', [['hOurs', 'Hello']])],
        index: index(),
      };
      await pack(data, { hOurs: 'Привет' }, divine);
      const unzipped = join(temp.dir, 'real-unzipped');
      await extractZip(join(temp.dir, 'out', 'DIQ_RU.zip'), unzipped);
      const pakPath = join(unzipped, 'DIQ_RU_1234abcd.pak');
      const info = await stat(pakPath);
      const scanned = await scanPak(
        real,
        { path: pakPath, size: info.size, mtimeMs: Math.floor(info.mtimeMs) },
        await mkdtemp(join(temp.dir, 'scan-')),
      );
      expect(scanned.errors).toEqual([]);
      expect(scanned.passport).toEqual(PASSPORT);
      expect(scanned.meta).toMatchObject({ uuid: PACK.uuid, folder: PACK.folder });
    });
  },
);
