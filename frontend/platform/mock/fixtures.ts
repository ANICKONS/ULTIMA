// Данные заглушки. Описания игр повторяют backend/games/*/index.ts.
import type { GameDescriptor, GameId, ToolStatus } from '@shared/games';
import type { MenuAuthorRequest, MenuField, MenuPlace } from '@shared/mod-menu';
import type { Project, ProjectDocument, ProjectSummary } from '@shared/projects';
import type { ModpackProfileSummary, ModpackScanSummary } from '@shared/modpacks';

export const MOCK_GAMES: GameDescriptor[] = [
  {
    id: 'bg3',
    name: "Baldur's Gate 3",
    developer: 'Larian Studios',
    steamAppId: 1086940,
    sourceExtensions: ['.pak', '.zip', '.rar'],
    features: {
      modpacks: true,
      dictionary: true,
      classifier: false,
      customStrings: false,
      install: true,
      autoTranslate: true,
      modUuid: true,
      xmlExchange: true,
      sampleMod: true,
    },
    tools: [
      {
        id: 'divine',
        name: 'LSLib Divine',
        kind: 'tool',
        version: '1.20.4',
        sizeBytes: 5_792_327,
        requiredFor: 'open',
      },
      {
        id: 'dotnet8',
        name: '.NET 8 Runtime',
        kind: 'runtime',
        version: '8.0',
        sizeBytes: 0,
        requiredFor: 'open',
        homepage: 'https://dotnet.microsoft.com/download/dotnet/8.0',
        installVia: 'winget',
      },
    ],
    components: [],
    packModes: [],
  },
  {
    id: 'mysummercar',
    name: 'My Summer Car',
    developer: 'Amistech Games',
    steamAppId: 516750,
    sourceExtensions: ['.dll', '.zip', '.rar'],
    features: {
      modpacks: false,
      dictionary: true,
      classifier: true,
      customStrings: true,
      install: true,
      autoTranslate: false,
      modUuid: false,
      xmlExchange: false,
      sampleMod: true,
    },
    tools: [
      {
        id: 'mscloc-tool',
        name: 'MscLocTool',
        kind: 'tool',
        version: '1.1.0',
        sizeBytes: 68_670_291,
        requiredFor: 'open',
      },
    ],
    components: [
      {
        id: 'mscloc-api',
        name: 'MSCLoc API',
        version: '1.1.1',
        sizeBytes: 18_432,
        requires: {
          name: 'MSCLoader',
          homepage: 'https://github.com/piotrulos/MSCModLoader/releases',
        },
      },
    ],
    packModes: ['patch', 'replace'],
  },
];

export function initialTools(ready: boolean): Record<GameId, ToolStatus[]> {
  return {
    bg3: [
      {
        id: 'divine',
        state: ready ? 'installed' : 'missing',
        installedVersion: ready ? '1.20.4' : null,
      },
      { id: 'dotnet8', state: 'installed', installedVersion: '8.0.22' },
    ],
    mysummercar: [{ id: 'mscloc-tool', state: 'installed', installedVersion: '1.1.0' }],
  };
}

const hoursAgo = (hours: number): string => new Date(Date.now() - hours * 3_600_000).toISOString();

export const MOCK_PROJECTS: ProjectSummary[] = [
  {
    id: '6f1c2a4e-0b55-4d8e-9a61-1a2b3c4d5e01',
    gameId: 'bg3',
    name: '5R Fount of Moonlight_RU',
    sourceName: 'FountOfMoonlight.pak',
    targetLanguage: 'ru',
    translated: 130,
    total: 142,
    updatedAt: hoursAgo(0.4),
    sourceMissing: false,
  },
  {
    id: '6f1c2a4e-0b55-4d8e-9a61-1a2b3c4d5e02',
    gameId: 'bg3',
    name: 'Goblin Hunter Set_RU',
    sourceName: 'GoblinHunterSet.zip',
    targetLanguage: 'ru',
    translated: 48,
    total: 48,
    updatedAt: hoursAgo(26),
    sourceMissing: false,
  },
  {
    id: '6f1c2a4e-0b55-4d8e-9a61-1a2b3c4d5e03',
    gameId: 'bg3',
    name: 'Reckless Attack 5e_RU',
    sourceName: 'RecklessAttack5e.pak',
    targetLanguage: 'ru',
    translated: 12,
    total: 37,
    updatedAt: hoursAgo(70),
    sourceMissing: false,
  },
  {
    id: '6f1c2a4e-0b55-4d8e-9a61-1a2b3c4d5e04',
    gameId: 'bg3',
    name: 'Tav Customizer Plus_UK',
    sourceName: 'TavCustomizerPlus.pak',
    targetLanguage: 'uk',
    translated: 211,
    total: 540,
    updatedAt: hoursAgo(170),
    sourceMissing: false,
  },
  {
    id: '6f1c2a4e-0b55-4d8e-9a61-1a2b3c4d5e05',
    gameId: 'bg3',
    name: 'Spell Expansion_RU',
    sourceName: 'SpellExpansion.pak',
    targetLanguage: 'ru',
    translated: 0,
    total: 1260,
    updatedAt: hoursAgo(400),
    sourceMissing: true,
  },
  {
    id: '6f1c2a4e-0b55-4d8e-9a61-1a2b3c4d5e11',
    gameId: 'mysummercar',
    name: 'Better Satsuma_RU',
    sourceName: 'BetterSatsuma.dll',
    targetLanguage: 'ru',
    translated: 64,
    total: 91,
    updatedAt: hoursAgo(5),
    sourceMissing: false,
  },
  {
    id: '6f1c2a4e-0b55-4d8e-9a61-1a2b3c4d5e12',
    gameId: 'mysummercar',
    name: 'MOP_RU',
    sourceName: 'MOP.dll',
    targetLanguage: 'ru',
    translated: 302,
    total: 302,
    updatedAt: hoursAgo(98),
    sourceMissing: false,
  },
];

/** Проект на 10 000 строк (`?mock=big`): проверка скорости ввода и прокрутки редактора. */
/** Профили экземпляра MO2 сборки DIQ (как их читает ULTIMA). */
export const MOCK_MO2_PATH = 'D:\\Mod Organizer Instances\\DIQ';
export const MOCK_MO2_PROFILES: ModpackProfileSummary[] = [
  {
    name: 'Difficulty, Immersion, Quality',
    active: true,
    mods: 1034,
    paks: 1014,
    bytes: 33_930_000_000,
  },
  { name: 'Default', active: false, mods: 12, paks: 9, bytes: 412_000_000 },
];

/** Итог скана DIQ (порядок величин — как у настоящей сборки). */
export const MOCK_MO2_SCAN: ModpackScanSummary = {
  scannedAt: '2026-12-14T09:40:00.000Z',
  paks: 1013,
  paksWithText: 742,
  notInLoadOrder: 12,
  loadOrder: true,
  conflicts: 0,
  strings: 84_512,
  mcm: 214,
  vanillaSame: 41_230,
  native: 12_340,
  sourceFiles: 1_104,
  nativeFiles: 96,
  previous: ['DIQ_RU'],
  errors: [{ pak: 'Broken Mod / Broken.pak', message: 'Divine failed' }],
  errorCount: 1,
  changes: null,
  continued: null,
  transferred: 0,
};

export const BIG_PROJECT: ProjectSummary = {
  id: '6f1c2a4e-0b55-4d8e-9a61-1a2b3c4d5eff',
  gameId: 'bg3',
  name: 'Spell Compendium_RU',
  sourceName: 'SpellCompendium.pak',
  targetLanguage: 'ru',
  translated: 2500,
  total: 10000,
  updatedAt: hoursAgo(1),
  sourceMissing: false,
};

/** Строки в духе BG3: разметка LSTag, переносы и плейсхолдеры, как в настоящих модах. */
const SAMPLES: readonly (readonly [string, string])[] = [
  ['Fount of Moonlight', 'Источник лунного света'],
  [
    'A cool light wreathes your body. You gain <LSTag Tooltip="Resistance">Resistance</LSTag> to [1] damage.',
    'Ваше тело окутывает прохладный свет. Вы получаете <LSTag Tooltip="Resistance">сопротивление</LSTag> к урону [1].',
  ],
  [
    'When you hit a creature with a melee attack, it takes an extra [1].<br>Lasts until a <LSTag Type="Status" Tooltip="LONG_REST">Long Rest</LSTag>.',
    'Когда вы попадаете по существу рукопашной атакой, оно получает дополнительно [1].<br>Действует до <LSTag Type="Status" Tooltip="LONG_REST">долгого отдыха</LSTag>.',
  ],
  ['Moonlight Blade', 'Клинок лунного света'],
  [
    'Deal [1] <LSTag Tooltip="Radiant">Radiant</LSTag> damage to all enemies within [2].',
    'Наносит всем врагам в пределах [2] урон <LSTag Tooltip="Radiant">излучением</LSTag>: [1].',
  ],
  [
    'You can use your <LSTag Type="ActionResource" Tooltip="BonusActionPoint">bonus action</LSTag> to cast this spell.',
    'Это заклинание можно сотворить <LSTag Type="ActionResource" Tooltip="BonusActionPoint">бонусным действием</LSTag>.',
  ],
  ['Blinded', 'Ослеплён'],
  [
    'Can\'t see. Has <LSTag Tooltip="Disadvantage">Disadvantage</LSTag> on <LSTag Tooltip="AttackRoll">Attack Rolls</LSTag>.',
    'Ничего не видит. Совершает <LSTag Tooltip="AttackRoll">броски атаки</LSTag> с <LSTag Tooltip="Disadvantage">помехой</LSTag>.',
  ],
  ['Lunar Aspect', 'Лунный облик'],
  [
    'Regain [1] hit points at the start of each turn.<br><br>Ends if you take <LSTag Tooltip="Necrotic">Necrotic</LSTag> damage.',
    'В начале каждого хода восстанавливает [1] хитов.<br><br>Заканчивается, если вы получаете урон <LSTag Tooltip="Necrotic">некротической энергией</LSTag>.',
  ],
  ['Silver Ward', 'Серебряный оберег'],
  [
    'The target can add [1] to its next saving throw.',
    'Цель может добавить [1] к следующему спасброску.',
  ],
];

/** Строки пробного мода BG3 (assets-src/samples/bg3): на них урок «Редактор» переводит сам. */
export const SAMPLE_MOD_STRINGS: readonly string[] = [
  "Scholar's Satchel",
  'A worn leather satchel that smells of old parchment. While you carry it, you have <LSTag Tooltip="Advantage">Advantage</LSTag> on Intelligence checks.',
  'Quick Study',
  'Study a creature for a moment. Your next attack against it deals an extra [1].',
  'Once per <LSTag Tooltip="ShortRest">Short Rest</LSTag>.',
  'Well-Read',
  'You add your <LSTag Tooltip="ProficiencyBonus">Proficiency Bonus</LSTag> to History checks.<br>After a <LSTag Tooltip="LongRest">Long Rest</LSTag>, you remember one more spell.',
  'Distracted',
  'Lost in thought. Has <LSTag Tooltip="Disadvantage">Disadvantage</LSTag> on Perception checks for [1] turns.',
  'Careful with that satchel. Half the notes in there are mine.',
  'You can read? Good. Then read this and tell me what it says.',
  'Notes on Translation',
  'A good translation keeps the meaning, the tone and every tag in its place.<br><br>Check each line twice. Then check it once more.',
  'Ink Bottle',
  'Half empty. Enough for [1] more pages.',
  'Not enough ink.',
];

/** Строки MSC, в которых классификатор не уверен (маркер «?»): вместо образца с этим номером. */
const MSC_UNCERTAIN = new Map<number, readonly [string, string]>([
  [1, ['Open', 'Открыть']],
  [6, ['Start', 'Старт']],
]);
/** Технические строки MSC: идут после строки с этим номером, в прогресс не входят. */
const MSC_TECHNICAL = new Map<number, string>([
  [2, 'SATSUMA_FUEL_LEVEL'],
  [4, 'GameObject_Door'],
  [8, 'fuel_tank_cap'],
]);

/** Проект превью с меню настроек мода (MCM): Reckless Attack 5e. */
const MENU_PROJECT = '6f1c2a4e-0b55-4d8e-9a61-1a2b3c4d5e03';

/** Меню настроек мода превью: текст, перевод (нет — ещё не переведено) и место в меню. */
const MOCK_MENU: readonly { text: string; ru?: string; menu: MenuPlace }[] = (() => {
  const owner = 'recklessattack5e';
  const rows: [
    MenuPlace['kind'],
    string,
    string | null,
    string[],
    MenuField,
    string,
    string?,
    [number, number]?,
  ][] = [
    [
      'mod',
      'mod',
      null,
      [],
      'description',
      'Reckless Attack as in the 5e rules: Advantage for you and for your enemies.',
    ],
    ['tab', 'general', 'General', [], 'name', 'General', 'Общее'],
    [
      'setting',
      'enabled',
      'Enable Reckless Attack',
      ['General'],
      'name',
      'Enable Reckless Attack',
      'Включить безрассудную атаку',
    ],
    [
      'setting',
      'enabled',
      'Enable Reckless Attack',
      ['General'],
      'tooltip',
      'Turn off to restore the vanilla behaviour.',
    ],
    ['setting', 'duration', 'Duration', ['General'], 'name', 'Duration'],
    [
      'setting',
      'duration',
      'Duration',
      ['General'],
      'description',
      'How long enemies keep Advantage against you.',
    ],
    [
      'setting',
      'duration',
      'Duration',
      ['General'],
      'choice',
      'Until your next turn',
      undefined,
      [1, 2],
    ],
    ['setting', 'duration', 'Duration', ['General'], 'choice', 'One round', undefined, [2, 2]],
    ['section', 'advanced', 'Advanced', ['General'], 'name', 'Advanced'],
    ['setting', 'debug', 'Debug log', ['General', 'Advanced'], 'name', 'Debug log'],
    [
      'setting',
      'debug',
      'Debug log',
      ['General', 'Advanced'],
      'tooltip',
      'Writes extra lines to the Script Extender console.',
    ],
  ];
  return rows.map(([kind, id, name, path, field, text, ru, choice], order) => ({
    text,
    ...(ru === undefined ? {} : { ru }),
    menu: {
      kind,
      item: `${owner}/${kind === 'mod' ? 'mod' : `${kind}:${id}`}`,
      name,
      path,
      // В превью первая — вкладка, ниже — разделы.
      pathKinds: path.map((_, index) => (index === 0 ? ('tab' as const) : ('section' as const))),
      field,
      ...(choice === undefined ? {} : { choice: { index: choice[0], count: choice[1] } }),
      order,
      // В превью у описания мода и у «Debug log» нет кода перевода в файле меню мода.
      ...(kind === 'mod' || id === 'debug' ? { noHandle: true as const } : {}),
    },
  }));
})();

/** Просьба к автору мода в превью: строки меню без кода перевода (`noHandle`). */
export function mockMenuRequests(projectId: string): MenuAuthorRequest[] {
  if (projectId !== MENU_PROJECT) return [];
  const strings = MOCK_MENU.filter((item) => item.menu.noHandle === true);
  return [
    {
      owner: 'RecklessAttack5e',
      mod: 'Reckless Attack 5e',
      strings: strings.length,
      letter: mockMenuLetter(
        'Reckless Attack 5e',
        strings.map((item) => item.text),
      ),
    },
  ];
}

/** Письмо автору в превью: того же вида, что готовит backend (mcm.ts `menuAuthorRequest`). */
export function mockMenuLetter(mod: string, texts: readonly string[]): string {
  const handle = (index: number) =>
    `h0a1b2c3dg4e5fg6a7bg8c9dg0e1f2a3b4c${String(index).padStart(2, '0')}`;
  return [
    'Hi!',
    '',
    `I'm translating ${mod} into Russian. ${texts.length} texts in MCM_blueprint.json have no localization handle, so a translation can change them only by replacing your whole blueprint file. The game then hides the translation from its mod list.`,
    '',
    'Could you add these handles? Nothing changes for players: when a handle has no localized string, MCM shows the same text as now.',
    '',
    'Top level of the file (mod description):',
    `"Handles": {\n  "DescriptionHandle": "${handle(0)}"\n}`,
    '',
    'Setting "Debug log" (id "debug"):',
    `"Handles": {\n  "NameHandle": "${handle(1)}",\n  "TooltipHandle": "${handle(2)}"\n}`,
    '',
    'Optional, if you keep English texts in a localization file:',
    '',
    '<?xml version="1.0" encoding="utf-8"?>',
    '<contentList>',
    ...texts.map(
      (text, index) => `\t<content contentuid="${handle(index)}" version="1">${text}</content>`,
    ),
    '</contentList>',
    '',
    'The handles were generated by ULTIMA from your mod folder and element IDs, so every translation made with it uses the same ones. I can send you the whole MCM_blueprint.json with these changes if that is easier.',
    '',
    'Thank you!',
  ].join('\n');
}

export interface MockDocument {
  project: Project;
  strings: ProjectDocument['strings'];
  original: ProjectDocument['original'];
}

/** Документ проекта для редактора заглушки: строки, первые `translated` из них переведены. */
export function createMockDocument(summary: ProjectSummary): MockDocument {
  const msc = summary.gameId === 'mysummercar';
  const strings: ProjectDocument['strings'] = [];
  const translations: Record<string, string> = {};
  if (summary.sample === true && !msc) {
    SAMPLE_MOD_STRINGS.forEach((text, index) => {
      strings.push({
        key: `h1a7c0f00g0001g4b2eg9d3ag5e8f0c1b2a${String(index + 1).padStart(2, '0')}`,
        text,
      });
    });
  }
  // Строки пробного мода уже есть — выдуманные не нужны. У проекта с меню настроек часть строк —
  // меню (в конце, как в снимке).
  const menu = summary.id === MENU_PROJECT ? MOCK_MENU : [];
  const count = strings.length > 0 ? 0 : Math.max(0, summary.total - menu.length);
  for (let index = 0; index < count; index += 1) {
    const sample = SAMPLES[index % SAMPLES.length] ?? ['', ''];
    const round = Math.floor(index / SAMPLES.length);
    const suffix = round === 0 ? '' : ` (${round + 1})`;
    const key = `h${((index * 2654435761) >>> 0).toString(16).padStart(8, '0')}g${index}`;
    const uncertain = msc ? MSC_UNCERTAIN.get(index) : undefined;
    strings.push(
      uncertain === undefined
        ? { key, text: `${sample[0]}${suffix}` }
        : { key, text: uncertain[0], kind: 'uncertain' },
    );
    if (index < summary.translated) {
      // Пятая строка нарочно теряет плейсхолдер [2]: видно, как работает «Проверка».
      translations[key] =
        index === 4 ? `Наносит урон излучением: [1].` : (uncertain?.[1] ?? `${sample[1]}${suffix}`);
    }
    const technical = msc ? MSC_TECHNICAL.get(index) : undefined;
    if (technical !== undefined)
      strings.push({ key: `${key}t`, text: technical, kind: 'technical' });
  }
  menu.forEach((item, index) => {
    const key = `hmcm${String(index).padStart(4, '0')}g7a2bg4c3dg9e1fg${summary.id.slice(-12)}`;
    strings.push({ key, text: item.text, menu: item.menu });
    if (item.ru !== undefined) translations[key] = item.ru;
  });
  const base = summary.sourceName.replace(/\.[^.]+$/, '');
  const extension = summary.sourceName.slice(summary.sourceName.lastIndexOf('.') + 1);
  const format =
    (['pak', 'zip', 'rar', 'dll'] as const).find((item) => item === extension) ?? 'pak';
  return {
    project: {
      schemaVersion: 4,
      id: summary.id,
      gameId: summary.gameId,
      revision: 1,
      createdAt: summary.updatedAt,
      updatedAt: summary.updatedAt,
      source: {
        path: `C:\\Mods\\${summary.sourceName}`,
        format,
        sha256: 'a'.repeat(64),
        size: 1024,
        entry: null,
      },
      target: { language: summary.targetLanguage },
      meta: {
        name: summary.name,
        author: 'ULTIMA',
        description: `Перевод мода ${base} на русский язык.`,
        uuid: '9b2f1c3e-5d4a-4e6b-8c7d-1e2f3a4b5c6d',
      },
      translations,
      rows: {
        bookmarked: strings[1] === undefined ? [] : [strings[1].key],
        hidden: [],
        technical: {},
        // Строки 4 и 6 перевёл ИИ (пометка «Авто-перевод»).
        machine: [strings[3]?.key, strings[5]?.key].filter(
          (key): key is string => key !== undefined && (translations[key] ?? '') !== '',
        ),
      },
      // Своя строка — текст, который мод собирает из частей.
      custom:
        summary.sourceName === 'BetterSatsuma.dll'
          ? [
              {
                id: '3c9e5b7a-2d41-4f86-9b0e-7a1c2d3e4f50',
                source: 'Fuel: {0} L',
                target: 'Топливо: {0} л',
              },
            ]
          : [],
      stats: { total: summary.total, translated: summary.translated },
    },
    strings,
    original: {
      name: base,
      author: 'Original Author',
      description:
        'A collection of moonlit spells and items for Baldur’s Gate 3. Adds new subclasses, reworks the Fount of Moonlight weapon and includes optional balance tweaks for every class that uses radiant damage.',
      version: '1.0.0.0',
    },
  };
}
