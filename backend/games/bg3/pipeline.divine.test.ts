// Интеграционные тесты BG3 с настоящим Divine (перенос и расширение 1.x
// `bg3TranslationLayout.test.js`). Нужны Divine 1.20.4 и .NET 8; без них тесты пропускаются.
// Divine ищется в ULTIMA_DIVINE, в установке dev-сборки и в рабочей копии 1.x.
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { IntegrationStatus } from '@shared/games';
import type { Project } from '@shared/projects';
import { extractZip, listZip } from '../../core/archive';
import { createAppPaths } from '../../core/paths';
import type { IntegrationService } from '../../services/integration/integration-service';
import { createProjectRepository } from '../../services/projects/project-repository';
import {
  createProjectService,
  type OperationOptions,
} from '../../services/projects/project-service';
import type { ToolManager } from '../../services/tools/tool-manager';
import { createMemoryLogger, createTempDir } from '../../../tests/helpers/temp';
import { buildZip } from '../../../tests/helpers/zip';
import { createGameRegistry } from '../registry';
import type { PipelineContext } from '../contract';
import { createDivine } from './divine';
import { parseLocaXml } from './loca-xml';
import { mcmHandle } from './mcm';
import { parseDependencies, parseMetaLsx } from './meta-lsx';
import { bg3Pipeline } from './pipeline';

const candidates = [
  process.env.ULTIMA_DIVINE,
  join(
    process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming'),
    'ULTIMA-dev',
    'Tools',
    'BG3',
    'divine',
    '1.20.4',
    'Divine.exe',
  ),
  resolve(
    import.meta.dirname,
    '..',
    '..',
    '..',
    '..',
    'ULTIMA',
    'tools',
    'BG3',
    'Divine',
    'Divine.exe',
  ),
];
const DIVINE_EXE =
  process.platform === 'win32'
    ? candidates.find((path) => path !== undefined && existsSync(path))
    : undefined;

const meta = (name: string, uuid: string): string => `<?xml version="1.0" encoding="utf-8"?>
<save>
  <version major="4" minor="8" revision="0" build="500" />
  <region id="Config">
    <node id="root">
      <children>
        <node id="Dependencies" />
        <node id="ModuleInfo">
          <attribute id="Author" type="LSString" value="test" />
          <attribute id="Description" type="LSString" value="" />
          <attribute id="Folder" type="LSString" value="${name}" />
          <attribute id="MD5" type="LSString" value="md5-${name}" />
          <attribute id="Name" type="LSString" value="${name}" />
          <attribute id="PublishHandle" type="uint64" value="77" />
          <attribute id="UUID" type="FixedString" value="${uuid}" />
          <attribute id="Version64" type="int64" value="36028797018963970" />
        </node>
      </children>
    </node>
  </region>
</save>`;

const locaXml = (rows: readonly [string, string][]): string =>
  `<?xml version="1.0" encoding="utf-8"?>\n<contentList>\n${rows
    .map(([handle, text]) => `  <content contentuid="${handle}" version="2">${text}</content>`)
    .join('\n')}\n</contentList>\n`;

const operation = (): OperationOptions => ({
  signal: new AbortController().signal,
  onProgress: () => undefined,
});

/** Хэндл вида Larian без строки в локализации мода. */
const NO_LOCA = 'h9f8e7d6c5b4a49382716a5b4c3d2e1f0g0aa';

// Настоящий Divine: сборка с проверкой — секунды, под нагрузкой параллельных тестов дольше.
describe.skipIf(DIVINE_EXE === undefined)('BG3 с Divine', { timeout: 60_000 }, () => {
  const divine = createDivine(DIVINE_EXE ?? '');
  let temp: { dir: string; cleanup(): Promise<void> };
  let counter = 0;
  const fresh = async (name: string): Promise<string> => {
    counter += 1;
    const dir = join(temp.dir, `${name}-${counter}`);
    await mkdir(dir, { recursive: true });
    return dir;
  };
  const context = async (): Promise<PipelineContext> => ({
    tempDir: await fresh('ctx'),
    resolveTool: () => Promise.resolve(DIVINE_EXE ?? ''),
    progress: () => undefined,
  });

  /**
   * Пак мода. `files`: путь локализации → 'loca' (бинарный) или 'xml' (текстом как есть);
   * `extra` — другие файлы как есть (blueprint MCM).
   */
  async function makeMod(
    name: string,
    uuid: string,
    files: Record<string, 'loca' | 'xml'>,
    rows: readonly [string, string][],
    extra: Record<string, string> = {},
  ): Promise<string> {
    const root = await fresh(name);
    const src = join(root, 'src');
    await mkdir(join(src, 'Mods', name), { recursive: true });
    await writeFile(join(src, 'Mods', name, 'meta.lsx'), meta(name, uuid), 'utf8');
    for (const [path, text] of Object.entries(extra)) {
      const out = join(src, ...path.split('/'));
      await mkdir(dirname(out), { recursive: true });
      await writeFile(out, text, 'utf8');
    }
    for (const [path, kind] of Object.entries(files)) {
      const out = join(src, ...path.split('/'));
      await mkdir(dirname(out), { recursive: true });
      if (kind === 'xml') {
        await writeFile(out, locaXml(rows), 'utf8');
      } else {
        const xml = join(root, `${counter}.xml`);
        await writeFile(xml, locaXml(rows), 'utf8');
        await divine.convertLoca(xml, out);
      }
    }
    const pak = join(root, `${name}.pak`);
    await divine.create(src, pak);
    return pak;
  }

  /** Приоритет пака из заголовка LSPK v18: подпись, версия, смещение списка (8), размер (4), флаги. */
  const priorityOf = async (pak: string): Promise<number | null> => {
    const header = await readFile(pak);
    return header.readUInt32LE(4) === 18 ? header.readUInt8(21) : null;
  };

  /** Файлы локализации и meta.lsx из zip перевода, как их прочитает игра; приоритет пака. */
  async function readTranslation(zipPath: string) {
    const out = await fresh('read');
    const paks = (await listZip(zipPath)).filter((entry) => entry.path.endsWith('.pak'));
    // Всё — одним паком.
    expect(paks).toHaveLength(1);
    await extractZip(zipPath, out);
    const pak = join(out, paks[0]?.path ?? '');
    const listing = (await divine.list(pak)).map((entry) => entry.path);
    const priority = await priorityOf(pak);
    const content = join(out, 'content');
    await divine.extract(pak, content);
    const text: Record<string, { uid: string; version: string; text: string }[]> = {};
    for (const path of listing.filter((item) => /\.(loca|xml)$/i.test(item))) {
      const file = join(content, ...path.split('/'));
      if (path.toLowerCase().endsWith('.loca')) {
        await divine.convertLoca(file, `${file}.xml`);
        text[path] = parseLocaXml(await readFile(`${file}.xml`, 'utf8'));
      } else {
        text[path] = parseLocaXml(await readFile(file, 'utf8'));
      }
    }
    const metaPath = listing.find((item) => item.endsWith('/meta.lsx')) ?? '';
    const metaXml = await readFile(join(content, ...metaPath.split('/')), 'utf8');
    const info = JSON.parse(await readFile(join(out, 'info.json'), 'utf8')) as {
      Mods: { UUID: string; Dependencies: { UUID: string }[] }[];
    };
    return { listing, text, metaPath, metaXml, info, content, priority };
  }
  beforeAll(async () => {
    temp = await createTempDir('ultima-divine-');
  });
  afterAll(async () => {
    await temp.cleanup();
  });

  const cases: {
    name: string;
    uuid: string;
    files: Record<string, 'loca' | 'xml'>;
    expected: string[];
  }[] = [
    {
      name: 'AlphaMod',
      uuid: '11111111-1111-4111-8111-111111111111',
      files: { 'Localization/English/AlphaMod.loca': 'loca' as const },
      expected: ['Localization/Russian/AlphaMod.loca'],
    },
    {
      name: 'BetaMod',
      uuid: '22222222-2222-4222-8222-222222222222',
      files: { 'Mods/BetaMod/Localization/English/english.xml': 'xml' as const },
      expected: ['Mods/BetaMod_RU/Localization/Russian/english.xml'],
    },
    {
      name: 'GammaMod',
      uuid: '33333333-3333-4333-8333-333333333333',
      files: {
        'Mods/GammaMod/Localization/English/Gamma.loca': 'loca' as const,
        'Mods/GammaMod/Localization/English/Gamma.xml': 'xml' as const,
        'Mods/GammaMod/Localization/English/Extra.loca.xml': 'xml' as const,
      },
      expected: [
        'Mods/GammaMod_RU/Localization/Russian/Gamma.loca',
        'Mods/GammaMod_RU/Localization/Russian/Gamma.xml',
        'Mods/GammaMod_RU/Localization/Russian/Extra.loca.xml',
      ],
    },
    {
      // Текст в папках двух модулей: к именам спереди папка модуля, иначе совпадут.
      name: 'EpsilonMod',
      uuid: 'e1e1e1e1-e1e1-4e1e-8e1e-e1e1e1e1e1e1',
      files: {
        'Mods/EpsA/Localization/English/english.xml': 'xml' as const,
        'Mods/EpsB/Localization/English/english.xml': 'xml' as const,
      },
      expected: [
        'Mods/EpsilonMod_RU/Localization/Russian/EpsA_english.xml',
        'Mods/EpsilonMod_RU/Localization/Russian/EpsB_english.xml',
      ],
    },
    {
      // Мод из Mod Toolkit Larian: весь текст — в сгенерированном файле с `__` в начале
      // (как 5R Fount of Moonlight с Nexus).
      name: 'DeltaMod',
      uuid: '66666666-6666-4666-8666-666666666666',
      files: {
        'Localization/English/__MT_GEN_LOCA_6ef907d1-21d3-4263-becc-cccc85aab7d1.loca':
          'loca' as const,
      },
      expected: ['Localization/Russian/__MT_GEN_LOCA_6ef907d1-21d3-4263-becc-cccc85aab7d1.loca'],
    },
  ];

  for (const testCase of cases) {
    it(`${testCase.name}: перевод каждого файла оригинала, текст и version на месте`, async () => {
      const rows: [string, string][] = [
        ['h1aaa', `${testCase.name} &lt;LSTag Tooltip="X"&gt;text&lt;/LSTag&gt;`],
        ['h2bbb', 'Untranslated line'],
      ];
      const pak = await makeMod(testCase.name, testCase.uuid, testCase.files, rows);
      const cacheDir = await fresh('cache');
      const snapshot = await bg3Pipeline.ingest(pak, cacheDir, await context());
      expect(snapshot.strings).toEqual([
        { key: 'h1aaa', text: `${testCase.name} <LSTag Tooltip="X">text</LSTag>` },
        { key: 'h2bbb', text: 'Untranslated line' },
      ]);
      expect(snapshot.mod.name).toBe(testCase.name);

      const project: Project = {
        schemaVersion: 4,
        id: '0c1d2e3f-4a5b-4c6d-8e7f-001122334455',
        gameId: 'bg3',
        revision: 1,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
        source: { path: pak, format: 'pak', sha256: null, size: null, entry: null },
        target: { language: 'ru' },
        meta: bg3Pipeline.defaultMeta(snapshot, 'ru', '9b2f1c3e-5d4a-4e6b-8c7d-1e2f3a4b5c6d'),
        translations: { h1aaa: `Перевод <LSTag Tooltip="X">текст</LSTag>\r\nвторая строка` },
        rows: { bookmarked: [], hidden: [], technical: {}, machine: [] },
        custom: [],
        stats: { total: snapshot.strings.length, translated: 1 },
      };
      const outputPath = join(await fresh('out'), `${testCase.name}_RU.zip`);
      const report = await bg3Pipeline.pack(
        { project, snapshot, cacheDir, outputPath, mode: null },
        await context(),
      );
      expect(report).toMatchObject({
        files: testCase.expected.length,
        strings: 2,
        translated: 1,
        stale: 0,
      });

      const result = await readTranslation(outputPath);
      expect(Object.keys(result.text).sort()).toEqual([...testCase.expected].sort());
      // Ни одного файла в папке чужого модуля: такой пак игра в списке модов не показывает.
      expect(
        result.listing.every(
          (path) =>
            path.startsWith(`Mods/${testCase.name}_RU/`) || path.startsWith('Localization/'),
        ),
      ).toBe(true);
      for (const path of testCase.expected) {
        expect(result.text[path]).toEqual([
          {
            uid: 'h1aaa',
            version: '2',
            text: 'Перевод <LSTag Tooltip="X">текст</LSTag>\nвторая строка',
          },
          { uid: 'h2bbb', version: '2', text: 'Untranslated line' },
        ]);
      }
      expect(
        result.listing.some((path) => path.toLowerCase() === 'localization/russian/russian.loca'),
      ).toBe(false);
      const translationMeta = parseMetaLsx(result.metaXml);
      expect(translationMeta).toMatchObject({
        name: `${testCase.name}_RU`,
        folder: `${testCase.name}_RU`,
        uuid: '9b2f1c3e-5d4a-4e6b-8c7d-1e2f3a4b5c6d',
        version64: '36028797018963970',
      });
      expect(result.metaPath).toBe(`Mods/${testCase.name}_RU/meta.lsx`);
      expect(result.info.Mods[0]?.Dependencies[0]?.UUID).toBe(testCase.uuid);
      expect(parseDependencies(result.metaXml)).toEqual([testCase.uuid]);
      // Наибольший приоритет: файлы перевода перекрывают мод на тех же путях.
      expect(result.priority).toBe(255);
    });
  }
  it('меню модов MCM: строки blueprint, своя локализация и blueprint с хэндлами в паке', async () => {
    const blueprint = {
      SchemaVersion: 1,
      Tabs: [
        {
          TabId: 'main',
          TabName: 'Main',
          Settings: [
            // Хэндл есть в локализации мода — обычная строка.
            { Id: 'on', Name: 'Enable', Type: 'checkbox', Handles: { NameHandle: 'h1aaa' } },
            {
              Id: 'mode',
              Name: 'Mode',
              Type: 'enum',
              Default: 'Fast',
              Options: { Choices: ['Fast', 'Slow'] },
            },
            // Хэндл есть, а строки нет.
            { Id: 'tip', Name: 'Tip', Type: 'checkbox', Handles: { NameHandle: NO_LOCA } },
            // Вместо хэндла — текст: он и ключ строки (MCM ищет строку по нему как есть).
            {
              Id: 'party',
              Name: 'Party checks',
              Type: 'checkbox',
              Handles: { NameHandle: 'Party checks' },
            },
          ],
        },
      ],
    };
    const pak = await makeMod(
      'MenuMod',
      '77777777-7777-4777-8777-777777777777',
      { 'Mods/MenuMod/Localization/English/MenuMod.loca': 'loca' },
      [['h1aaa', 'Enable']],
      {
        'Mods/MenuMod/MCM_blueprint.json': JSON.stringify(blueprint, null, 2),
        // Описание мода в meta.lsx: в blueprint своего нет — его показывает MCM.
        'Mods/MenuMod/meta.lsx': meta('MenuMod', '77777777-7777-4777-8777-777777777777').replace(
          '<attribute id="Description" type="LSString" value="" />',
          '<attribute id="Description" type="LSString" value="Menu tweaks" />',
        ),
      },
    );
    const cacheDir = await fresh('cache');
    const snapshot = await bg3Pipeline.ingest(pak, cacheDir, await context());
    const handle = (place: string) => mcmHandle('MenuMod', place);
    expect(snapshot.strings.map(({ key, text }) => ({ key, text }))).toEqual([
      { key: 'h1aaa', text: 'Enable' },
      { key: handle('mod.description'), text: 'Menu tweaks' },
      { key: handle('tab:main.name'), text: 'Main' },
      { key: handle('setting:mode.name'), text: 'Mode' },
      { key: handle('setting:mode.choice:Fast'), text: 'Fast' },
      { key: handle('setting:mode.choice:Slow'), text: 'Slow' },
      { key: NO_LOCA, text: 'Tip' },
      { key: 'Party checks', text: 'Party checks' },
    ]);
    // Строка локализации, которую показывает меню, — тоже строка меню; у всех — место в меню.
    expect(snapshot.strings.map((item) => [item.menu?.item, item.menu?.field])).toEqual([
      ['menumod/setting:on', 'name'],
      ['menumod/mod', 'description'],
      ['menumod/tab:main', 'name'],
      ['menumod/setting:mode', 'name'],
      ['menumod/setting:mode', 'choice'],
      ['menumod/setting:mode', 'choice'],
      ['menumod/setting:tip', 'name'],
      ['menumod/setting:party', 'name'],
    ]);
    expect(bg3Pipeline.isCurrent?.(snapshot)).toBe(true);
    // Снимок до меню модов и до мест в меню — мод читается заново.
    for (const patch of [{ mcm: undefined }, { menuVersion: undefined }]) {
      expect(
        bg3Pipeline.isCurrent?.({ ...snapshot, data: { ...(snapshot.data as object), ...patch } }),
      ).toBe(false);
    }

    const pack = async (translations: Record<string, string>) => {
      const project: Project = {
        schemaVersion: 4,
        id: '0c1d2e3f-4a5b-4c6d-8e7f-001122334455',
        gameId: 'bg3',
        revision: 1,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
        source: { path: pak, format: 'pak', sha256: null, size: null, entry: null },
        target: { language: 'ru' },
        meta: bg3Pipeline.defaultMeta(snapshot, 'ru', '9b2f1c3e-5d4a-4e6b-8c7d-1e2f3a4b5c6d'),
        translations,
        rows: { bookmarked: [], hidden: [], technical: {}, machine: [] },
        custom: [],
        stats: { total: snapshot.strings.length, translated: 1 },
      };
      const outputPath = join(await fresh('out'), 'MenuMod_RU.zip');
      const report = await bg3Pipeline.pack(
        { project, snapshot, cacheDir, outputPath, mode: null },
        await context(),
      );
      return { report, result: await readTranslation(outputPath) };
    };

    const { report, result } = await pack({
      h1aaa: 'Включить',
      [handle('tab:main.name')]: 'Основное',
      [handle('setting:mode.choice:Fast')]: 'Быстро',
      [NO_LOCA]: 'Совет',
      [handle('mod.description')]: 'Настройки меню',
      'Party checks': 'Проверка группы',
    });
    // Свой blueprint в паке: сборка скажет, что пак не виден в списке модов игры.
    expect(report).toMatchObject({ files: 2, strings: 8, translated: 6, menuFile: true });
    // Наибольший приоритет: иначе игра берёт blueprint мода, а не наш (у Fix Stragglers — 100).
    expect(result.priority).toBe(255);
    expect(result.text['Mods/MenuMod_RU/Localization/Russian/MenuMod.loca']).toEqual([
      { uid: 'h1aaa', version: '2', text: 'Включить' },
    ]);
    expect(result.text['Localization/Russian/ULTIMA_MCM_MenuMod.loca']).toEqual([
      { uid: handle('mod.description'), version: '1', text: 'Настройки меню' },
      { uid: handle('tab:main.name'), version: '1', text: 'Основное' },
      { uid: handle('setting:mode.choice:Fast'), version: '1', text: 'Быстро' },
      { uid: NO_LOCA, version: '1', text: 'Совет' },
      { uid: 'Party checks', version: '1', text: 'Проверка группы' },
    ]);
    // Всё одним паком: текст мода — в своей папке, blueprint меню — по пути мода (переведены
    // строки без хэндла; в списке модов игры такой пак не виден — решение владельца).
    expect([...result.listing].sort()).toEqual([
      'Localization/Russian/ULTIMA_MCM_MenuMod.loca',
      'Mods/MenuMod/MCM_blueprint.json',
      'Mods/MenuMod_RU/Localization/Russian/MenuMod.loca',
      'Mods/MenuMod_RU/meta.lsx',
    ]);
    const packed = JSON.parse(
      await readFile(join(result.content, 'Mods', 'MenuMod', 'MCM_blueprint.json'), 'utf8'),
    ) as typeof blueprint;
    const settings = packed.Tabs[0]?.Settings ?? [];
    expect(packed.Tabs[0]).toMatchObject({ Handles: { NameHandle: handle('tab:main.name') } });
    // Описание — хэндлом, текст MCM берёт из meta.lsx; «хэндл»-текст остаётся как есть.
    expect(packed).toMatchObject({ Handles: { DescriptionHandle: handle('mod.description') } });
    expect(packed).not.toHaveProperty('ModDescription');
    expect(settings[3]).toEqual(blueprint.Tabs[0]?.Settings[3]);
    expect(settings[0]).toEqual(blueprint.Tabs[0]?.Settings[0]);
    expect(settings[1]).toMatchObject({
      Default: 'Fast',
      Options: { Choices: ['Fast', 'Slow'] },
      Handles: {
        NameHandle: handle('setting:mode.name'),
        ChoicesHandles: [handle('setting:mode.choice:Fast'), handle('setting:mode.choice:Slow')],
      },
    });

    // Переведены только строки с хэндлами (и «хэндлом»-текстом) — blueprint мода не
    // перекрывается: пак виден в списке модов игры.
    const own = await pack({ [NO_LOCA]: 'Совет', 'Party checks': 'Проверка группы' });
    expect(own.result.text['Localization/Russian/ULTIMA_MCM_MenuMod.loca']).toEqual([
      { uid: NO_LOCA, version: '1', text: 'Совет' },
      { uid: 'Party checks', version: '1', text: 'Проверка группы' },
    ]);
    expect(own.result.listing.some((path) => path.endsWith('MCM_blueprint.json'))).toBe(false);
    expect(own.report.menuFile).toBeUndefined();

    // Строки без хэндла помечены; просьба к автору — с теми же хэндлами, что в паке.
    const noHandle = [
      handle('mod.description'),
      handle('tab:main.name'),
      handle('setting:mode.name'),
      handle('setting:mode.choice:Fast'),
      handle('setting:mode.choice:Slow'),
    ];
    expect(
      snapshot.strings.filter((item) => item.menu?.noHandle === true).map((item) => item.key),
    ).toEqual(noHandle);
    const requests =
      (await bg3Pipeline.menuRequests?.({ snapshot, cacheDir, language: 'ru' })) ?? [];
    expect(
      requests.map(({ owner, mod, strings, fileName }) => ({ owner, mod, strings, fileName })),
    ).toEqual([{ owner: 'MenuMod', mod: 'MenuMod', strings: 5, fileName: 'MCM_blueprint.json' }]);
    expect(JSON.parse(requests[0]?.file ?? '')).toEqual(packed);
    expect(requests[0]?.letter).toContain(`"DescriptionHandle": "${handle('mod.description')}"`);
  });

  it('мод без локализации, но с меню модов, открывается; без обоих — NO_STRINGS', async () => {
    const blueprint = { Settings: [{ Id: 'on', Name: 'Enable', Type: 'checkbox' }] };
    const pak = await makeMod('OnlyMenu', '88888888-8888-4888-8888-888888888888', {}, [], {
      'Mods/OnlyMenu/MCM_blueprint.json': JSON.stringify(blueprint),
    });
    const snapshot = await bg3Pipeline.ingest(pak, await fresh('cache'), await context());
    expect(snapshot.strings.map(({ key, text }) => ({ key, text }))).toEqual([
      { key: mcmHandle('OnlyMenu', 'setting:on.name'), text: 'Enable' },
    ]);
    const bare = await makeMod('Bare', '99999999-9999-4999-8999-999999999999', {}, []);
    await expect(
      bg3Pipeline.ingest(bare, await fresh('cache'), await context()),
    ).rejects.toMatchObject({ code: 'NO_STRINGS', details: { reason: 'no-localization' } });
  });

  describe('через сервис проектов', () => {
    const status: IntegrationStatus = {
      gameId: 'bg3',
      gamePath: null,
      tools: [],
      components: [],
      canOpen: true,
      canPack: true,
    };
    let service: ReturnType<typeof createProjectService>;
    let repository: ReturnType<typeof createProjectRepository>;
    let userData = '';

    beforeAll(async () => {
      userData = await fresh('userdata');
      const paths = createAppPaths(userData);
      repository = createProjectRepository({
        workspaceDir: paths.workspace,
        log: createMemoryLogger(),
      });
      service = createProjectService({
        games: createGameRegistry(),
        repository,
        integration: { status: () => Promise.resolve(status) } as unknown as IntegrationService,
        userDirs: { documents: join(userData, 'docs'), home: join(userData, 'home') },
        tools: {
          status: () =>
            Promise.resolve({
              state: 'installed',
              installedVersion: '1.20.4',
              entryPath: DIVINE_EXE ?? '',
            }),
        } as unknown as ToolManager,
        paths,
        localAppData: join(userData, 'localappdata'),
        isRunning: () => Promise.resolve(false),
        log: createMemoryLogger(),
      });
    });

    it('упаковать → открыть снова → упаковать: meta.lsx тот же, зависимость — оригинал (BG3-1)', async () => {
      const uuid = '44444444-4444-4444-8444-444444444444';
      const pak = await makeMod(
        'DeltaMod',
        uuid,
        { 'Mods/DeltaMod/Localization/English/Delta.loca': 'loca' },
        [['h1ddd', 'Hello']],
      );
      const opened = await service.open('bg3', { path: pak, entry: null }, operation());
      expect(opened).toMatchObject({
        created: true,
        project: { name: 'DeltaMod_RU', total: 1, translated: 0 },
      });
      const stored = await repository.get('bg3', 'BG3', opened.project.id);
      await repository.save('BG3', stored, {
        ...stored.project,
        translations: { h1ddd: 'Привет' },
      });

      const out = await fresh('out');
      const first = await service.pack(
        'bg3',
        opened.project.id,
        join(out, 'first.zip'),
        operation(),
      );
      const again = await service.open('bg3', { path: pak, entry: null }, operation());
      expect(again).toMatchObject({
        created: false,
        project: { id: opened.project.id, translated: 1 },
      });
      const second = await service.pack(
        'bg3',
        opened.project.id,
        join(out, 'second.zip'),
        operation(),
      );
      expect(second.uuid).toBe(first.uuid);
      expect(second.folder).toBe(first.folder);

      const a = await readTranslation(join(out, 'first.zip'));
      const b = await readTranslation(join(out, 'second.zip'));
      expect(b.metaXml).toBe(a.metaXml);
      expect(parseDependencies(b.metaXml)).toEqual([uuid]);
      expect(b.text['Mods/DeltaMod_RU/Localization/Russian/Delta.loca']?.[0]?.text).toBe('Привет');
    });

    it('проект 1.x: бэкап при первом сохранении, прогресс — только по строкам мода', async () => {
      const pak = await makeMod(
        'ThetaMod',
        '88888888-8888-4888-8888-888888888888',
        { 'Localization/English/Theta.loca': 'loca' },
        [
          ['h1ttt', 'One'],
          ['h2ttt', 'Two'],
        ],
      );
      const dir = join(userData, 'workspace', 'BG3');
      await mkdir(dir, { recursive: true });
      const id = 'a1b2c3d4-0000-4000-8000-0000000000aa';
      await writeFile(
        join(dir, `${id}.json`),
        JSON.stringify({
          schemaVersion: 3,
          id,
          name: 'Theta',
          pakPath: pak,
          targetLanguage: 'ru',
          translations: { h1ttt: 'Один', hGone: 'Строки нет в моде', name: 'Theta RU' },
          createdAt: 1_700_000_000_000,
          updatedAt: 1_700_000_500_000,
        }),
      );
      // До первого чтения мода снимка нет: прогресс считается по самим переводам.
      const before = (await service.list('bg3')).find((item) => item.id === id);
      expect(before).toMatchObject({ translated: 2, total: 0 });

      const opened = await service.open('bg3', { path: pak, entry: null }, operation());
      expect(opened).toMatchObject({
        created: false,
        project: { id, name: 'Theta RU', translated: 1, total: 2 },
      });
      const files = await readdir(dir);
      expect(files).toContain(`${id}.v3.bak.json`);
      const backup = JSON.parse(await readFile(join(dir, `${id}.v3.bak.json`), 'utf8')) as {
        schemaVersion: number;
      };
      expect(backup.schemaVersion).toBe(3);
      const stored = await repository.get('bg3', 'BG3', id);
      expect(stored.project.translations).toEqual({ h1ttt: 'Один', hGone: 'Строки нет в моде' });

      const report = await service.pack(
        'bg3',
        id,
        join(await fresh('out'), 'theta.zip'),
        operation(),
      );
      expect(report).toMatchObject({ strings: 2, translated: 1, stale: 1 });
      await service.remove('bg3', id);
    });

    it('память из других проектов: переводы с оригиналом и пометкой ИИ, без своего проекта', async () => {
      const make = async (name: string, uuid: string, rows: [string, string][]) => {
        const pak = await makeMod(
          name,
          uuid,
          { [`Localization/English/${name}.loca`]: 'loca' },
          rows,
        );
        const opened = await service.open('bg3', { path: pak, entry: null }, operation());
        return service.load('bg3', opened.project.id, operation());
      };
      const lambda = await make('LambdaMod', '12121212-1212-4121-8121-121212121212', [
        ['h1lll', 'Cannot cast spells.'],
        ['h2lll', 'Gain resistance.'],
        ['h3lll', 'Untranslated here.'],
      ]);
      await service.save('bg3', lambda.project.id, lambda.project.revision, {
        target: lambda.project.target,
        meta: lambda.project.meta,
        translations: { h1lll: 'Не может колдовать.', h2lll: 'Получает устойчивость.' },
        rows: { bookmarked: [], hidden: [], technical: {}, machine: ['h2lll'] },
        custom: [],
      });
      const mu = await make('MuMod', '34343434-3434-4343-8343-343434343434', [['h1mmm', 'Mu']]);

      const memory = await service.memory('bg3', 'ru', mu.project.id);
      expect(memory).toEqual(
        expect.arrayContaining([
          { text: 'Cannot cast spells.', translation: 'Не может колдовать.' },
          { text: 'Gain resistance.', translation: 'Получает устойчивость.', machine: true },
        ]),
      );
      expect(memory.some((unit) => unit.text === 'Untranslated here.')).toBe(false);
      // Свой проект исключается, другой язык не берётся.
      const own = await service.memory('bg3', 'ru', lambda.project.id);
      expect(own.some((unit) => unit.text === 'Cannot cast spells.')).toBe(false);
      expect(await service.memory('bg3', 'de', null)).toEqual([]);
      await service.remove('bg3', lambda.project.id);
      await service.remove('bg3', mu.project.id);
    });

    it('редактор: load → save с ревизией → конфликт старой ревизии → pack отдаёт ревизию', async () => {
      const pak = await makeMod(
        'IotaMod',
        '99999999-9999-4999-8999-999999999999',
        { 'Localization/English/Iota.loca': 'loca' },
        [
          ['h1iii', 'One'],
          ['h2iii', 'Two'],
        ],
      );
      const opened = await service.open('bg3', { path: pak, entry: null }, operation());
      const id = opened.project.id;
      const doc = await service.load('bg3', id, operation());
      expect(doc.strings).toEqual([
        { key: 'h1iii', text: 'One' },
        { key: 'h2iii', text: 'Two' },
      ]);
      expect(doc).toMatchObject({ sourceMissing: false, original: { name: 'IotaMod' } });

      const changes = {
        target: doc.project.target,
        meta: { ...doc.project.meta, author: 'Переводчик' },
        translations: { h1iii: 'Один', h2iii: 'Два' },
        rows: { bookmarked: ['h2iii'], hidden: [], technical: {}, machine: [] },
        custom: [],
      };
      const first = await service.save('bg3', id, doc.project.revision, changes);
      expect(first.project).toMatchObject({ translated: 2, total: 2 });
      // Полная замена: удалённый перевод не возвращается (DATA-2 из 1.x).
      const second = await service.save('bg3', id, first.revision, {
        ...changes,
        translations: { h1iii: 'Один' },
      });
      expect(second.project.translated).toBe(1);
      await expect(service.save('bg3', id, first.revision, changes)).rejects.toMatchObject({
        code: 'REVISION_CONFLICT',
      });
      const stored = await repository.get('bg3', 'BG3', id);
      expect(stored.project).toMatchObject({
        translations: { h1iii: 'Один' },
        rows: { bookmarked: ['h2iii'] },
        meta: { author: 'Переводчик' },
        stats: { total: 2, translated: 1 },
      });

      const packed = await service.pack(
        'bg3',
        id,
        join(await fresh('out'), 'iota.zip'),
        operation(),
      );
      expect(packed).toMatchObject({ translated: 1, strings: 2, revision: second.revision });
      await service.remove('bg3', id);
    });

    it('установка в игру: пак в Mods, запись сразу после оригинала', async () => {
      const uuid = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
      const pak = await makeMod('KappaMod', uuid, { 'Localization/English/Kappa.loca': 'loca' }, [
        ['h1kkk', 'One'],
      ]);
      const opened = await service.open('bg3', { path: pak, entry: null }, operation());
      const stored = await repository.get('bg3', 'BG3', opened.project.id);
      await repository.save('BG3', stored, { ...stored.project, translations: { h1kkk: 'Один' } });

      const dataDir = join(userData, 'localappdata', 'Larian Studios', "Baldur's Gate 3");
      const settingsPath = join(dataDir, 'PlayerProfiles', 'Public', 'modsettings.lsx');
      const shortDesc = (folder: string, id: string): string =>
        [
          '                        <node id="ModuleShortDesc">',
          `                            <attribute id="Folder" type="LSString" value="${folder}"/>`,
          '                            <attribute id="MD5" type="LSString" value=""/>',
          `                            <attribute id="Name" type="LSString" value="${folder}"/>`,
          '                            <attribute id="PublishHandle" type="uint64" value="0"/>',
          `                            <attribute id="UUID" type="guid" value="${id}"/>`,
          '                            <attribute id="Version64" type="int64" value="36028797018963968"/>',
          '                        </node>',
        ].join('\n');
      await mkdir(dirname(settingsPath), { recursive: true });
      await writeFile(
        settingsPath,
        [
          '<?xml version="1.0" encoding="UTF-8"?>',
          '<save>',
          '    <version major="4" minor="8" revision="0" build="700"/>',
          '    <region id="ModuleSettings">',
          '        <node id="root">',
          '            <children>',
          '                <node id="Mods">',
          '                    <children>',
          shortDesc('GustavX', 'cb555efe-2d9e-131f-8195-a89329d218ea'),
          shortDesc('KappaMod', uuid),
          '                    </children>',
          '                </node>',
          '            </children>',
          '        </node>',
          '    </region>',
          '</save>',
          '',
        ].join('\n'),
      );

      const result = await service.install('bg3', opened.project.id, operation());
      expect(result).toMatchObject({
        order: 'added',
        originalName: 'KappaMod',
        translated: 1,
        pakPath: join(dataDir, 'Mods', `${result.folder}.pak`),
      });
      expect(existsSync(result.pakPath)).toBe(true);
      expect(result.backupPath).not.toBeNull();
      const after = await readFile(settingsPath, 'utf8');
      const folders = [...after.matchAll(/id="Folder" type="LSString" value="([^"]+)"/g)].map(
        (match) => match[1],
      );
      expect(folders).toEqual(['GustavX', 'KappaMod', result.folder]);
      expect(after).toContain(`value="${result.uuid}"`);

      const again = await service.install('bg3', opened.project.id, operation());
      expect(again.order).toBe('unchanged');
      await service.remove('bg3', opened.project.id);
    });
    it('новая версия мода с тем же именем: новый снимок, старый удалён (BG3-3)', async () => {
      const uuid = '55555555-5555-4555-8555-555555555555';
      const files = { 'Localization/English/Epsilon.loca': 'loca' as const };
      const pak = await makeMod('EpsilonMod', uuid, files, [['h1eee', 'One']]);
      const opened = await service.open('bg3', { path: pak, entry: null }, operation());
      const updated = await makeMod('EpsilonMod', uuid, files, [
        ['h1eee', 'One'],
        ['h2eee', 'Two'],
      ]);
      await writeFile(pak, await readFile(updated));
      const again = await service.open('bg3', { path: pak, entry: null }, operation());
      expect(again).toMatchObject({ created: false, project: { id: opened.project.id, total: 2 } });
      const cacheDirs = await readdir(join(userData, 'ultima-cache', 'BG3', opened.project.id));
      expect(cacheDirs).toHaveLength(1);
    });

    it('zip с несколькими паками требует выбора, затем открывается выбранный', async () => {
      const first = await makeMod(
        'ZetaMod',
        '66666666-6666-4666-8666-666666666666',
        { 'Localization/English/Zeta.loca': 'loca' },
        [['h1zzz', 'Z']],
      );
      const second = await makeMod(
        'EtaMod',
        '77777777-7777-4777-8777-777777777777',
        { 'Localization/English/Eta.loca': 'loca' },
        [['h1hhh', 'H']],
      );
      const zip = join(await fresh('zip'), 'Bundle.zip');
      await writeFile(
        zip,
        buildZip([
          { name: 'Zeta/ZetaMod.pak', data: await readFile(first) },
          { name: 'Eta/EtaMod.pak', data: await readFile(second) },
        ]),
      );
      await expect(
        service.open('bg3', { path: zip, entry: null }, operation()),
      ).rejects.toMatchObject({
        code: 'ARCHIVE_AMBIGUOUS',
        details: { entries: ['Zeta/ZetaMod.pak', 'Eta/EtaMod.pak'] },
      });
      const opened = await service.open('bg3', { path: zip, entry: 'Eta/EtaMod.pak' }, operation());
      expect(opened.project).toMatchObject({
        name: 'EtaMod_RU',
        sourceName: 'Bundle.zip',
        total: 1,
      });
    });
  });
});
