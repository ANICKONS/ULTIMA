// Синтетическая сборка для браузерного превью: моды по категориям и строки во всех
// состояниях анализатора. Генератор детерминирован: одна и та же сборка от запуска к запуску.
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
      };
      if (roll < 0.22)
        rows.push({ ...base, state: 'translated', translation: ru, origin: 'official' });
      else if (roll < 0.4) {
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
        rows.push({
          ...base,
          state: 'changed',
          previous: { text: en.replace('all ', '').replace('one ', ''), translation: ru },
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
            issues: ['outdated', 'markup'],
          },
        });
      } else if (roll < 0.565) rows.push({ ...base, state: 'failed', failure: 'markup' });
      else rows.push(base);
    }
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
    return {
      index,
      ...mod,
      strings: rows.length,
      done: rows.filter((row) => row.state === 'translated' || row.state === 'native').length,
      queued: rows.filter(queued).length,
    };
  });
}

const matches = (filter: ModpackFilter, row: ModpackRow): boolean =>
  filter === 'all'
    ? true
    : filter === 'queued'
      ? queued(row)
      : filter === 'machine'
        ? row.state === 'translated' && row.origin === 'ai'
        : row.state === filter;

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
  const counts = { all: 0, queued: 0, changed: 0, stale: 0, failed: 0, machine: 0, native: 0 };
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
    for (const filter of ['changed', 'stale', 'failed', 'machine', 'native'] as const) {
      if (matches(filter, row)) counts[filter] += 1;
    }
    if (matches(input.filter, row)) picked.push(row);
  }
  return {
    total: picked.length,
    counts,
    rows: structuredClone(picked.slice(input.offset, input.offset + input.limit)),
  };
}

/** Машинный перевод строки в превью: перевод из образцов или с пометкой. */
export function translateMockRow(row: ModpackRow, failed: boolean): void {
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

/** Решение по сверке в превью: те же правила, что у backend (decisions.ts). */
export function decideMockRows(rows: readonly ModpackRow[], decision: ModpackDecision): number {
  let changed = 0;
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
      Object.assign(row, { state: 'todo', translation: null, origin: null, engine: null });
    } else {
      if (row.state !== 'translated' || row.origin !== 'ai') continue;
      row.origin = 'reviewed';
    }
    changed += 1;
  }
  return changed;
}
