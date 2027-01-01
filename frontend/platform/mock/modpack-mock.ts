// Синтетическая сборка для браузерного превью: моды по категориям и строки во всех
// состояниях анализатора. Генератор детерминирован: одна и та же сборка от запуска к запуску.
// У двух модов — меню настроек (MCM): его строки идут после текстов мода.
import type { MenuAuthorRequest, MenuField, MenuPlace } from '@shared/mod-menu';
import type {
  ModpackChange,
  ModpackChangeKind,
  ModpackChangePage,
  ModpackDecision,
  ModpackFilter,
  ModpackMod,
  ModpackPackReport,
  ModpackProgress,
  ModpackRevision,
  ModpackRow,
  ModpackRows,
  ModpackScope,
} from '@shared/modpacks';
import { MODPACK_FIX_ENGINE } from '@shared/modpacks';
import { mockMenuLetter } from './fixtures';

export interface MockModpack {
  mods: { name: string; category: string | null }[];
  rows: ModpackRow[];
}

const MODS: { name: string; category: string | null; size: number }[] = [
  { name: 'Compatibility Framework', category: 'Framework', size: 40 },
  { name: 'ImpUI (ImprovedUI)', category: 'Framework', size: 260 },
  { name: 'Features from DnD 5E Spelljammer', category: 'Classes', size: 480 },
  { name: 'Homebrew Spells', category: 'Classes', size: 220 },
  { name: 'Eladrin Race', category: 'Classes', size: 120 },
  { name: 'Early Access Scenes Restored', category: 'Story', size: 640 },
  { name: 'Wyll Act 3 Romance Tweaks', category: 'Story', size: 90 },
  { name: 'ABSolutely Companions - Karlach', category: null, size: 60 },
  { name: '[DO NOT TOUCH] DIQ Native Mod Configs', category: 'Late Loaders', size: 30 },
];

const TEXTS: [string, string][] = [
  [
    'Deals <LSTag Tooltip="Damage">damage</LSTag> to all enemies within [1].',
    'Наносит <LSTag Tooltip="Damage">урон</LSTag> всем врагам в радиусе [1].',
  ],
  [
    'You gain <LSTag Tooltip="Proficiency">Proficiency</LSTag> in Nature and Perception.',
    'Вы получаете <LSTag Tooltip="Proficiency">владение</LSTag> Природой и Внимательностью.',
  ],
  [
    'I will not bring death to this sacred place, Minthara.',
    'Я не принесу смерть в это священное место, Минтара.',
  ],
  ['Astral Circle', 'Астральный круг'],
  [
    'Once per <LSTag Tooltip="ShortRest">Short Rest</LSTag>, regain one expended spell slot.',
    'Один раз за <LSTag Tooltip="ShortRest">короткий отдых</LSTag> восстанавливает одну потраченную ячейку заклинаний.',
  ],
  ['Who Are You?', 'Кто ты?'],
  [
    'The target is <LSTag Type="Status" Tooltip="FRIGHTENED">Frightened</LSTag> until the end of its next turn.',
    'Цель <LSTag Type="Status" Tooltip="FRIGHTENED">испугана</LSTag> до конца своего следующего хода.',
  ],
  [
    'Unable to start a new game. Please disable or update mods and try again!<br><br>Press Accept to return to the main menu.',
    'Невозможно начать новую игру. Отключите или обновите моды и повторите попытку!<br><br>Нажмите «Принять», чтобы вернуться в главное меню.',
  ],
];

const ENGINE = 'hf.co/tencent/Hy-MT3-7B-GGUF:Q8_0';

/** Поле меню настроек в превью: элемент, поле, оригинал и перевод (нет — ещё не переведено). */
interface MockMenuField {
  kind: MenuPlace['kind'];
  id: string;
  name: string | null;
  path: string[];
  field: MenuField;
  text: string;
  ru?: string;
  choice?: [number, number];
  /** Нет кода перевода в файле меню мода. */
  noHandle?: true;
}

const setting = (
  id: string,
  name: string,
  path: string[],
  fields: [MenuField, string, string?, [number, number]?][],
): MockMenuField[] =>
  fields.map(([field, text, ru, choice]) => ({
    kind: 'setting',
    id,
    name,
    path,
    field,
    text,
    ...(ru === undefined ? {} : { ru }),
    ...(choice === undefined ? {} : { choice }),
  }));

/** Меню настроек модов в превью: индекс мода → папка мода и поля меню по порядку. */
const MENUS: ReadonlyMap<number, { owner: string; fields: MockMenuField[] }> = new Map([
  [
    1,
    {
      owner: 'ImprovedUI',
      fields: [
        {
          kind: 'mod',
          id: 'mod',
          name: null,
          path: [],
          field: 'description',
          text: 'Improves the game interface: hotbar, tooltips and inventory.',
          ru: 'Улучшает интерфейс игры: панель действий, подсказки и инвентарь.',
          noHandle: true,
        },
        {
          kind: 'tab',
          id: 'general',
          name: 'General',
          path: [],
          field: 'name',
          text: 'General',
          ru: 'Общее',
        },
        ...setting(
          'hotbar_rows',
          'Hotbar rows',
          ['General'],
          [
            ['name', 'Hotbar rows', 'Ряды панели действий'],
            ['description', 'How many rows the hotbar shows at once.'],
            ['tooltip', 'More rows take more space on the screen.'],
          ],
        ),
        ...setting(
          'tooltips',
          'Tooltip style',
          ['General'],
          [
            ['name', 'Tooltip style', 'Стиль подсказок'],
            ['choice', 'Compact', 'Компактный', [1, 3]],
            ['choice', 'Detailed', undefined, [2, 3]],
            ['choice', 'Off', undefined, [3, 3]],
          ],
        ),
        {
          kind: 'section',
          id: 'inventory',
          name: 'Inventory',
          path: ['General'],
          field: 'name',
          text: 'Inventory',
        },
        ...setting(
          'auto_sort',
          'Auto-sort',
          ['General', 'Inventory'],
          [
            ['name', 'Auto-sort'],
            ['tooltip', 'Sorts new items by type when you pick them up.'],
          ],
        ),
        ...setting(
          'reset',
          'Reset layout',
          ['General', 'Inventory'],
          [
            ['name', 'Reset layout'],
            ['label', 'Reset now'],
            ['confirm-title', 'Reset the layout?'],
            ['confirm-message', 'All panels return to their default places.'],
          ],
        ).map((field) => ({ ...field, noHandle: true as const })),
      ],
    },
  ],
  [
    6,
    {
      owner: 'WyllRomanceTweaks',
      fields: [
        {
          kind: 'tab',
          id: 'romance',
          name: 'Romance',
          path: [],
          field: 'name',
          text: 'Romance',
          ru: 'Роман',
        },
        ...setting(
          'approval',
          'Approval gain',
          ['Romance'],
          [
            ['name', 'Approval gain', 'Рост одобрения'],
            [
              'description',
              'How fast Wyll approves of your choices.',
              'Как быстро Уилл одобряет ваши решения.',
            ],
            ['choice', 'Vanilla', 'Как в игре', [1, 2]],
            ['choice', 'Doubled', 'Вдвое быстрее', [2, 2]],
          ],
        ),
      ],
    },
  ],
]);

/** Просьбы к авторам модов в превью: моды, у полей меню которых нет кода перевода. */
export function mockModpackMenuRequests(): MenuAuthorRequest[] {
  const mods = MODS.map((mod) => mod.name);
  return [...MENUS].flatMap(([mod, menu]) => {
    const fields = menu.fields.filter((field) => field.noHandle === true);
    if (fields.length === 0) return [];
    const name = mods[mod] ?? menu.owner;
    return [
      {
        owner: menu.owner,
        mod: name,
        strings: fields.length,
        letter: mockMenuLetter(
          name,
          fields.map((field) => field.text),
        ),
      },
    ];
  });
}

/** Строки меню мода в превью: после текстов мода, переведённые — «Ваш перевод». */
function menuRows(mod: number, random: () => number): ModpackRow[] {
  const menu = MENUS.get(mod);
  if (menu === undefined) return [];
  return menu.fields.map((field, order) => {
    const place: MenuPlace = {
      kind: field.kind,
      item: `${menu.owner.toLowerCase()}/${field.kind === 'mod' ? 'mod' : `${field.kind}:${field.id}`}`,
      name: field.name,
      path: field.path,
      // В превью первая — вкладка, ниже — разделы.
      pathKinds: field.path.map((_, index) => (index === 0 ? 'tab' : 'section')),
      field: field.field,
      ...(field.choice === undefined
        ? {}
        : { choice: { index: field.choice[0], count: field.choice[1] } }),
      order,
      ...(field.noHandle === true ? { noHandle: true as const } : {}),
    };
    return {
      key: `h${hex(random)}`,
      text: field.text,
      version: '1',
      state: field.ru === undefined ? 'todo' : 'translated',
      mod,
      vanilla: false,
      translation: field.ru ?? null,
      origin: field.ru === undefined ? null : 'manual',
      engine: null,
      previous: null,
      native: null,
      failure: null,
      issues: [],
      fix: null,
      fixed: null,
      menu: place,
      menuNames: null,
    };
  });
}

/** Подписи строк меню в превью: имена элементов и вкладок — в переводе, где он есть. */
function withMenuNames(rows: ModpackRow[]): ModpackRow[] {
  const byItem = new Map<string, string>();
  const byText = new Map<string, string>();
  for (const row of rows) {
    if (row.menu?.field !== 'name' || row.translation === null) continue;
    byItem.set(row.menu.item, row.translation);
    if (row.menu.kind === 'tab' || row.menu.kind === 'section') {
      byText.set(`${row.menu.item.split('/')[0]}\u0000${row.text}`, row.translation);
    }
  }
  return rows.map((row) => {
    const menu = row.menu;
    if (menu === null) return row;
    const owner = menu.item.split('/')[0] ?? '';
    const group =
      (menu.kind === 'tab' || menu.kind === 'section') && menu.name !== null
        ? [...menu.path, menu.name]
        : menu.path;
    return {
      ...row,
      menuNames: {
        name: byItem.get(menu.item) ?? null,
        group: group.map((name) => byText.get(`${owner}\u0000${name}`) ?? name),
      },
    };
  });
}

/** Простой ГПСЧ (mulberry32). */
function prng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const hex = (random: () => number): string =>
  Array.from({ length: 36 }, () => '0123456789abcdefg'[Math.floor(random() * 17)]).join('');

/**
 * Итог сборки пака, как у pack.ts: файл перевода — на мод, где хоть что-то переведено; в нём
 * все строки мода (перевод игры, наш перевод или английский).
 */
export function mockPackReport(
  pack: MockModpack,
  outputPath: string,
  build: number,
  revision: number | null = null,
): ModpackPackReport | null {
  const translated = (row: ModpackRow) =>
    (row.state === 'translated' || row.state === 'native') && row.translation !== null;
  const mods = new Set(pack.rows.filter(translated).map((row) => row.mod));
  if (mods.size === 0) return null;
  const rows = pack.rows.filter((row) => mods.has(row.mod));
  const fromGame = rows.filter((row) => translated(row) && row.origin === 'official').length;
  const native = rows.filter((row) => row.state === 'native').length;
  const ours = rows.filter(translated).length - fromGame - native;
  return {
    outputPath,
    pakName: `${
      outputPath
        .split(/[\\/]/)
        .pop()
        ?.replace(/\.zip$/i, '') ?? 'modpack'
    }.pak`,
    version: `1.0.${revision ?? 0}.${build}`,
    files: mods.size * 2,
    entries: rows.length,
    translated: ours,
    fromGame,
    native,
    english: rows.length - ours - fromGame - native,
    overridden: Math.min(2, mods.size),
    sanitized: 0,
  };
}

export function createMockModpack(seed: number, scale = 1): MockModpack {
  const random = prng(seed);
  const rows: ModpackRow[] = [];
  MODS.forEach((mod, index) => {
    const size = Math.max(4, Math.round(mod.size * scale));
    for (let n = 0; n < size; n += 1) {
      const [en, ru] = TEXTS[Math.floor(random() * TEXTS.length)] ?? ['', ''];
      const roll = random();
      const base: ModpackRow = {
        key: `h${hex(random)}`,
        text: en,
        version: '1',
        state: 'todo',
        mod: index,
        vanilla: random() < 0.05,
        translation: null,
        origin: null,
        engine: null,
        previous: null,
        native: null,
        failure: null,
        issues: [],
        fix: null,
        fixed: null,
        menu: null,
        menuNames: null,
      };
      if (roll < 0.21)
        rows.push({ ...base, state: 'translated', translation: ru, origin: 'official' });
      else if (roll < 0.22) {
        // Правка без тега оригинала: «Проверка», «Исправить» вернёт тег.
        rows.push({
          ...base,
          state: 'translated',
          translation: ru.replace(/<[^>]+>/g, ''),
          origin: 'manual',
          issues: ru.includes('<') ? ['markup'] : ['untranslated'],
          fix: ru.includes('<') ? 'exact' : null,
        });
      } else if (roll < 0.4) {
        rows.push({ ...base, state: 'translated', translation: ru, origin: 'ai', engine: ENGINE });
      } else if (roll < 0.5) {
        rows.push({
          ...base,
          state: 'native',
          translation: ru,
          origin: 'native',
          native: { text: ru, version: '1', mod: index, issues: [] },
        });
      } else if (roll < 0.53) {
        // Часть изменилась только в числах — «Исправить» поправит их сама.
        const numbers = roll < 0.515 && /\[1\]/.test(en);
        rows.push({
          ...base,
          state: 'changed',
          previous: {
            text: numbers ? en : en.replace('all ', '').replace('one ', ''),
            translation: ru,
          },
          fix: numbers ? 'exact' : null,
        });
      } else if (roll < 0.545) {
        // Перевод мода для прежнего текста, числа сходятся: «Исправить» — черновиком на проверку.
        rows.push({
          ...base,
          version: '3',
          state: 'stale',
          native: { text: ru, version: '1', mod: index, issues: ['outdated'] },
          fix: 'draft',
        });
      } else if (roll < 0.55) {
        // Другое только оформление (курсив на одном слове): «Исправить» — черновиком.
        rows.push({
          ...base,
          state: 'stale',
          native: { text: ru, version: '1', mod: index, issues: ['style'] },
          fix: 'draft',
        });
      } else if (roll < 0.56) {
        rows.push({
          ...base,
          version: '3',
          state: 'stale',
          native: {
            text: ru.replace(/<[^>]+>/g, ''),
            version: '1',
            mod: index,
            // Теги потеряны, только если они были: у строки без тегов — только «для старого текста».
            issues: /<[^>]+>/.test(ru) ? ['outdated', 'markup'] : ['outdated'],
          },
        });
      } else if (roll < 0.565) rows.push({ ...base, state: 'failed', failure: 'markup' });
      else rows.push(base);
    }
    rows.push(...withMenuNames(menuRows(index, random)));
  });
  return { mods: MODS.map(({ name, category }) => ({ name, category })), rows };
}

const queued = (row: ModpackRow): boolean =>
  row.state === 'todo' ||
  row.state === 'changed' ||
  row.state === 'stale' ||
  row.state === 'failed';

export function inMockScope(pack: MockModpack, row: ModpackRow, scope: ModpackScope): boolean {
  if (scope.kind === 'all') return true;
  if (scope.kind === 'mod') return row.mod === scope.mod;
  if (scope.kind === 'menu') {
    return (
      row.menu !== null &&
      (scope.mod === null || row.mod === scope.mod) &&
      (scope.item === undefined || row.menu.item === scope.item)
    );
  }
  return (pack.mods[row.mod]?.category ?? null) === scope.name;
}

export function mockProgress(pack: MockModpack): ModpackProgress {
  const progress: ModpackProgress = {
    strings: pack.rows.length,
    translated: 0,
    machine: 0,
    native: 0,
    changed: 0,
    stale: 0,
    failed: 0,
    todo: 0,
  };
  for (const row of pack.rows) {
    progress[row.state] += 1;
    if (row.state === 'translated' && row.origin === 'ai') progress.machine += 1;
  }
  return progress;
}

export function mockMods(pack: MockModpack): ModpackMod[] {
  return pack.mods.map((mod, index) => {
    const rows = pack.rows.filter((row) => row.mod === index);
    const done = (list: ModpackRow[]) =>
      list.filter((row) => row.state === 'translated' || row.state === 'native').length;
    const menu = rows.filter((row) => row.menu !== null);
    return {
      index,
      ...mod,
      strings: rows.length,
      done: done(rows),
      queued: rows.filter(queued).length,
      menu:
        menu.length === 0
          ? null
          : {
              strings: menu.length,
              done: done(menu),
              queued: menu.filter(queued).length,
              noHandle: menu.filter((row) => row.menu?.noHandle === true && queued(row)).length,
            },
    };
  });
}

/** Уточнение «Переведено» — как `doneOf` в backend (rows.ts). */
function doneOf(row: ModpackRow): ModpackFilter | null {
  if (row.state === 'native') return 'native';
  if (row.state !== 'translated') return null;
  if (row.fixed !== null) return 'fixed';
  if (row.origin === 'ai') return 'machine';
  if (row.origin === 'official' || row.origin === 'native') return row.origin;
  return 'mine';
}

/** Уточнение «Проверки» — как `checkOf` в backend (rows.ts). */
function checkOf(row: ModpackRow): ModpackFilter | null {
  if (row.state === 'failed') return 'check-failed';
  const issues =
    row.state === 'stale'
      ? (row.native?.issues ?? [])
      : row.state === 'translated'
        ? row.issues
        : [];
  if (issues.includes('markup')) return 'check-markup';
  if (issues.includes('untranslated') || issues.includes('script')) return 'check-copy';
  if (issues.includes('outdated')) return 'check-outdated';
  if (issues.includes('style')) return 'check-style';
  return row.state === 'stale' ? 'check-outdated' : null;
}

/** Строка «Исправить с ИИ» — как `isRepairable` в backend (rows.ts). */
export const mockRepairable = (row: ModpackRow): boolean =>
  row.state === 'changed' || checkOf(row) !== null;

const matches = (filter: ModpackFilter, row: ModpackRow): boolean => {
  switch (filter) {
    case 'all':
      return true;
    case 'queued':
      return queued(row);
    case 'done':
      return doneOf(row) !== null;
    case 'machine':
    case 'fixed':
    case 'mine':
    case 'official':
    case 'native':
      return doneOf(row) === filter;
    case 'checks':
      return checkOf(row) !== null;
    case 'check-failed':
    case 'check-markup':
    case 'check-copy':
    case 'check-outdated':
    case 'check-style':
      return checkOf(row) === filter;
    default:
      return row.state === filter;
  }
};

export function mockRows(
  pack: MockModpack,
  input: {
    scope: ModpackScope;
    filter: ModpackFilter;
    query: string;
    offset: number;
    limit: number;
  },
): ModpackRows {
  const query = input.query.trim().toLowerCase();
  const counts: ModpackRows['counts'] = {
    all: 0,
    queued: 0,
    todo: 0,
    changed: 0,
    stale: 0,
    failed: 0,
    done: 0,
    machine: 0,
    fixed: 0,
    mine: 0,
    official: 0,
    native: 0,
    checks: 0,
    'check-failed': 0,
    'check-markup': 0,
    'check-copy': 0,
    'check-outdated': 0,
    'check-style': 0,
    fixable: 0,
    fixDrafts: 0,
    repairable: 0,
    drafts: 0,
    noHandle: 0,
  };
  const picked: ModpackRow[] = [];
  for (const row of pack.rows) {
    if (!inMockScope(pack, row, input.scope)) continue;
    if (
      query !== '' &&
      row.key.toLowerCase() !== query &&
      !row.text.toLowerCase().includes(query) &&
      !(row.translation?.toLowerCase().includes(query) ?? false)
    ) {
      continue;
    }
    counts.all += 1;
    if (queued(row)) counts.queued += 1;
    for (const filter of ['todo', 'changed', 'stale', 'failed'] as const) {
      if (row.state === filter) counts[filter] += 1;
    }
    const done = doneOf(row);
    if (done !== null) {
      counts.done += 1;
      counts[done] += 1;
    }
    const check = checkOf(row);
    if (check !== null) {
      counts.checks += 1;
      counts[check] += 1;
    }
    if (!matches(input.filter, row)) continue;
    picked.push(row);
    if (row.fix !== null) counts.fixable += 1;
    if (row.fix === 'draft') counts.fixDrafts += 1;
    if (mockRepairable(row)) counts.repairable += 1;
    if (row.state === 'translated' && row.origin === 'ai') counts.drafts += 1;
    if (queued(row) && row.menu?.noHandle === true) counts.noHandle += 1;
  }
  return {
    total: picked.length,
    counts,
    rows: structuredClone(picked.slice(input.offset, input.offset + input.limit)),
  };
}

/** Машинный перевод строки в превью: перевод из образцов или с пометкой. */
export function translateMockRow(row: ModpackRow, failed: boolean, repaired = false): void {
  if (failed) {
    Object.assign(row, { state: 'failed', failure: 'markup', previous: null });
    return;
  }
  const sample = TEXTS.find(([en]) => en === row.text)?.[1] ?? `RU: ${row.text}`;
  Object.assign(row, {
    state: 'translated',
    translation: sample,
    origin: 'ai',
    engine: ENGINE,
    previous: null,
    failure: null,
    issues: [],
    fix: null,
    fixed: repaired ? 'ai' : null,
  });
}

export interface MockRevision extends ModpackRevision {
  changes: ModpackChange[];
}

/**
 * Новая ревизия сборки в превью: часть переведённых строк изменила английский, несколько строк
 * появилось и пропало, моды добавились, пропали и обновились.
 */
export function reviseMockModpack(
  pack: MockModpack,
  count: number,
  previous: string,
  id: string,
): MockRevision {
  const changes: ModpackChange[] = [];
  const modName = (row: ModpackRow) => pack.mods[row.mod]?.name ?? '';
  let left = count;
  for (const row of pack.rows) {
    if (left === 0) break;
    if (row.state !== 'translated' || row.translation === null || row.origin === 'official')
      continue;
    const before = row.text;
    const after = before.includes('all ')
      ? before.replace('all ', 'nearby ')
      : before.replace(/\.$/, ' for two turns.');
    Object.assign(row, {
      state: 'changed',
      previous: { text: before, translation: row.translation },
      text: after,
      translation: null,
      origin: null,
      engine: null,
      issues: [],
      fix: null,
      fixed: null,
    });
    changes.push({
      kind: 'changed',
      key: row.key,
      mod: modName(row),
      before,
      after,
      state: 'changed',
    });
    left -= 1;
  }
  for (const row of pack.rows.filter((item) => item.state === 'todo').slice(0, 12)) {
    changes.push({
      kind: 'added',
      key: row.key,
      mod: modName(row),
      before: null,
      after: row.text,
      state: 'todo',
    });
  }
  for (let n = 0; n < 6; n += 1) {
    const [en] = TEXTS[n % TEXTS.length] ?? [''];
    changes.push({
      kind: 'removed',
      key: `hremoved${id.length}${n}`,
      mod: pack.mods[n % pack.mods.length]?.name ?? '',
      before: en,
      after: null,
      state: null,
    });
  }
  const strings = { added: 0, changed: 0, removed: 0 };
  for (const change of changes) strings[change.kind] += 1;
  return {
    id,
    previous,
    mods: {
      added: ['Eladrin Race', 'Wyll Act 3 Romance Tweaks'],
      removed: ['Old Camp Events'],
      updated: ['ImpUI (ImprovedUI)', 'Features from DnD 5E Spelljammer', 'Homebrew Spells'],
    },
    strings,
    changes,
  };
}

export function mockChanges(
  pack: MockModpack,
  revision: MockRevision,
  input: {
    scope: ModpackScope;
    kind: ModpackChangeKind | 'all';
    query: string;
    offset: number;
    limit: number;
  },
): ModpackChangePage {
  const query = input.query.trim().toLowerCase();
  const scopeMod = input.scope.kind === 'mod' ? pack.mods[input.scope.mod]?.name : undefined;
  const categoryOf = (name: string) => pack.mods.find((mod) => mod.name === name)?.category ?? null;
  const counts = { all: 0, added: 0, changed: 0, removed: 0 };
  const picked: ModpackChange[] = [];
  for (const change of revision.changes) {
    if (input.scope.kind === 'mod' && change.mod !== scopeMod) continue;
    if (input.scope.kind === 'category' && categoryOf(change.mod) !== input.scope.name) continue;
    if (input.scope.kind === 'menu') {
      const row = pack.rows.find((item) => item.key === change.key);
      if (row === undefined || !inMockScope(pack, row, input.scope)) continue;
    }
    if (
      query !== '' &&
      !(change.before?.toLowerCase().includes(query) ?? false) &&
      !(change.after?.toLowerCase().includes(query) ?? false)
    ) {
      continue;
    }
    counts.all += 1;
    counts[change.kind] += 1;
    if (input.kind === 'all' || input.kind === change.kind) {
      const row = pack.rows.find((item) => item.key === change.key);
      picked.push({ ...change, state: row?.state ?? change.state });
    }
  }
  return {
    total: picked.length,
    counts,
    rows: structuredClone(picked.slice(input.offset, input.offset + input.limit)),
  };
}

/** Строки выборки экрана в превью (для решения ко всей выборке). */
export function mockSelection(
  pack: MockModpack,
  input: { scope: ModpackScope; filter: ModpackFilter; query: string },
): ModpackRow[] {
  const page = mockRows(pack, { ...input, offset: 0, limit: Number.MAX_SAFE_INTEGER });
  const keys = new Set(page.rows.map((row) => row.key));
  return pack.rows.filter((row) => keys.has(row.key));
}

/** Решение по сверке в превью: те же правила, что у backend (decisions.ts). Итог — ключи строк. */
export function decideMockRows(rows: readonly ModpackRow[], decision: ModpackDecision): string[] {
  const changed: string[] = [];
  for (const row of rows) {
    if (decision === 'keep-native') {
      if (row.native === null || row.state === 'native' || row.origin === 'native') continue;
      Object.assign(row, {
        state: 'translated',
        translation: row.native.text,
        origin: 'native',
        engine: null,
        previous: null,
        failure: null,
      });
    } else if (decision === 'retranslate') {
      if (row.state !== 'translated' && row.state !== 'native') continue;
      Object.assign(row, {
        state: 'todo',
        translation: null,
        origin: null,
        engine: null,
        fixed: null,
      });
    } else if (decision === 'unreview') {
      if (row.state !== 'translated' || row.origin !== 'reviewed') continue;
      row.origin = 'ai';
    } else if (decision === 'fix') {
      if (row.fix === null) continue;
      if (row.fix === 'draft' && row.native !== null) {
        Object.assign(row, {
          state: 'translated',
          translation: row.native.text,
          origin: 'ai',
          engine: MODPACK_FIX_ENGINE,
        });
      } else if (row.state === 'changed' && row.previous !== null) {
        Object.assign(row, {
          state: 'translated',
          translation: row.previous.translation,
          origin: 'manual',
          previous: null,
        });
      } else if (row.state === 'stale' && row.native !== null) {
        Object.assign(row, { state: 'translated', translation: row.native.text, origin: 'native' });
      } else {
        const sample = TEXTS.find(([en]) => en === row.text)?.[1];
        Object.assign(row, { translation: sample ?? row.translation, issues: [] });
      }
      row.fix = null;
      row.fixed = 'fix';
    } else {
      if (row.state !== 'translated' || row.origin !== 'ai') continue;
      row.origin = 'reviewed';
    }
    changed.push(row.key);
  }
  return changed;
}
