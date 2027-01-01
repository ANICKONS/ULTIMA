// Строки сборки для экрана сверки: моды с готовностью и выборка строк по области (вся сборка,
// категория, мод, меню настроек модов), фильтру состояния и поиску — страницами: в сборке
// десятки тысяч строк. Строки мода идут в порядке локализации, строки его меню — после них, в
// порядке самого меню.
import type { MenuPlace } from '@shared/mod-menu';
import {
  MODPACK_FIX_ENGINE,
  type ModpackFilter,
  type ModpackMod,
  type ModpackRow,
  type ModpackRows,
  type ModpackScope,
  type ModpackTarget,
  type TranslationIssue,
  type UnitState,
} from '@shared/modpacks';
import type { ModpackUnit } from '../../games/contract';
import { isQueued } from './analyzer';
import type { Fix, FixInput } from './fixes';
import type { JournalRecord } from './journal';
import type { ScanFile } from './modpack-store';
import type { Analysis } from './progress';

/** Что уже посчитано о строке при этом состоянии и этой записи журнала. */
interface RowFacts {
  stamp: string;
  issues?: TranslationIssue[];
  fix?: Fix | null;
}

export interface Workspace {
  scan: ScanFile;
  analysis: Analysis;
  records: ReadonlyMap<string, JournalRecord>;
  nativeIssues: readonly (readonly TranslationIssue[])[];
  /** Индексы строк по модам в порядке загрузки: так таблица идёт мод за модом. */
  order: readonly number[];
  /** Индекс строки по contentuid: считается при первом запросе изменений ревизии. */
  indexByKey?: Map<string, number>;
  /**
   * Строки с именами элементов меню: по ключу элемента и (вкладки, разделы) по имени в оригинале
   * внутри меню своего мода — для подписей в переводе (`menuNamesOf`).
   */
  menuNames?: { byItem: Map<string, number>; byText: Map<string, number> };
  /** Замечания к нашему переводу строки (разметка, без перевода, без букв языка). */
  check?: (source: string, target: string) => TranslationIssue[];
  /** Исправление строки без движка (fixes.ts); нет — «Исправить» ничего не делает. */
  fix?: (input: FixInput) => Fix | null;
  /**
   * Замечания и исправления по строкам скана: проверка разметки всех строк сборки — секунды,
   * поэтому считается один раз на состояние строки и запись журнала. Общий для пересборок
   * рабочего места на тот же скан.
   */
  facts?: WeakMap<ModpackUnit, RowFacts>;
}

function factsOf(workspace: Workspace, index: number): RowFacts | null {
  const unit = workspace.scan.units[index];
  const state = workspace.analysis.states[index];
  if (unit === undefined || state === undefined) return null;
  const stamp = `${state}\u0000${workspace.records.get(unit.key)?.ts ?? -1}`;
  workspace.facts ??= new WeakMap();
  const known = workspace.facts.get(unit);
  if (known?.stamp === stamp) return known;
  const fresh: RowFacts = { stamp };
  workspace.facts.set(unit, fresh);
  return fresh;
}

/**
 * Замечания к нашему действующему переводу. Перевод мода, который человек оставил сам
 * (`o: native`), — его решение: замечаний нет (что не так с переводом мода, видно в его блоке).
 * Перевод самой игры (`o: official`) — тоже: игра так и показывает, даже если оставила текст
 * по-английски.
 */
export function issuesAt(workspace: Workspace, index: number): readonly TranslationIssue[] {
  const unit = workspace.scan.units[index];
  if (unit === undefined || workspace.check === undefined) return [];
  if (workspace.analysis.states[index] !== 'translated') return [];
  const record = workspace.records.get(unit.key);
  if (record?.t == null || record.o === 'native' || record.o === 'official') return [];
  const facts = factsOf(workspace, index);
  if (facts === null) return [];
  // Черновик «Исправить» уже знает, что оформление другое: об этом его черновик и есть.
  const known = record.e === MODPACK_FIX_ENGINE;
  facts.issues ??= workspace
    .check(unit.text, record.t)
    .filter((issue) => !(known && issue === 'style'));
  return facts.issues;
}

/** Исправление строки, если «Исправить» может её починить или предложить; иначе `null`. */
export function fixAt(workspace: Workspace, index: number): Fix | null {
  const unit = workspace.scan.units[index];
  const state = workspace.analysis.states[index];
  if (unit === undefined || state === undefined || workspace.fix === undefined) return null;
  if (state !== 'changed' && state !== 'stale' && state !== 'translated') return null;
  const issues = issuesAt(workspace, index);
  if (state === 'translated' && !issues.some((issue) => issue === 'markup' || issue === 'style')) {
    return null;
  }
  const facts = factsOf(workspace, index);
  if (facts === null) return null;
  if (facts.fix === undefined) {
    facts.fix = workspace.fix({
      unit,
      state,
      record: workspace.records.get(unit.key),
      nativeIssues: workspace.nativeIssues[index] ?? [],
      issues,
    });
  }
  return facts.fix;
}

/** Уточнение «Переведено»: откуда перевод строки; не переведена — `null`. */
type DoneFilter = 'machine' | 'fixed' | 'mine' | 'official' | 'native';
function doneOf(row: RowContext): DoneFilter | null {
  if (row.state === 'native') return 'native';
  if (row.state !== 'translated') return null;
  // Исправление — первым, в том числе неоставленный черновик: после «Исправить» его ищут здесь.
  if (row.fixed) return 'fixed';
  if (row.origin === 'ai') return 'machine';
  if (row.origin === 'official' || row.origin === 'native') return row.origin;
  return 'mine';
}

/**
 * Уточнение «Проверки» — главное, что не так со строкой (одно на строку, по тяжести: неудача,
 * теги, перевод как оригинал, перевод мода для прежнего текста, оформление); ошибки нет — `null`.
 */
type CheckFilter =
  'check-failed' | 'check-markup' | 'check-copy' | 'check-outdated' | 'check-style';
function checkOf(workspace: Workspace, row: RowContext): CheckFilter | null {
  if (row.state === 'failed') return 'check-failed';
  const issues =
    row.state === 'stale'
      ? (workspace.nativeIssues[row.index] ?? [])
      : row.state === 'translated'
        ? issuesAt(workspace, row.index)
        : [];
  if (issues.includes('markup')) return 'check-markup';
  if (issues.includes('untranslated') || issues.includes('script')) return 'check-copy';
  if (issues.includes('outdated')) return 'check-outdated';
  if (issues.includes('style')) return 'check-style';
  // Перевод мода с ошибкой без известного замечания — всё равно «Проверка».
  return row.state === 'stale' ? 'check-outdated' : null;
}

/** Индекс строки по contentuid (считается один раз на скан). */
export function indexOfKey(workspace: Workspace, key: string): number | undefined {
  workspace.indexByKey ??= new Map(workspace.scan.units.map((unit, index) => [unit.key, index]));
  return workspace.indexByKey.get(key);
}

/** Мод, чей текст строки действует в игре. */
export const modOf = (unit: ModpackUnit): number => unit.mods.at(-1) ?? 0;

/** Папка мода, чьё это меню (`item` — `<папка>/<элемент>`). */
const menuOwner = (menu: MenuPlace): string => menu.item.slice(0, menu.item.indexOf('/'));

/** Текст мода — раньше строк меню; строки меню — по меню (папка мода, порядок в нём). */
function byMenu(a: MenuPlace | undefined, b: MenuPlace | undefined): number {
  if (a === undefined || b === undefined) {
    return (a === undefined ? 0 : 1) - (b === undefined ? 0 : 1);
  }
  const owner = menuOwner(a).localeCompare(menuOwner(b));
  return owner !== 0 ? owner : a.order - b.order;
}

export function orderOf(units: readonly ModpackUnit[]): number[] {
  return units
    .map((unit, index) => ({ menu: unit.menu, mod: modOf(unit), index }))
    .sort((a, b) => a.mod - b.mod || byMenu(a.menu, b.menu) || a.index - b.index)
    .map((item) => item.index);
}

export function inScope(scan: ScanFile, unit: ModpackUnit, scope: ModpackScope): boolean {
  if (scope.kind === 'all') return true;
  const mod = modOf(unit);
  if (scope.kind === 'mod') return mod === scope.mod;
  if (scope.kind === 'menu') {
    const menu = unit.menu;
    return (
      menu !== undefined &&
      (scope.mod === null || mod === scope.mod) &&
      (scope.item === undefined || menu.item === scope.item)
    );
  }
  return (scan.mods[mod]?.category ?? null) === scope.name;
}

export function modsOf(workspace: Workspace): ModpackMod[] {
  const mods = workspace.scan.mods.map((mod, index): ModpackMod => ({
    index,
    name: mod.name,
    category: mod.category,
    strings: 0,
    done: 0,
    queued: 0,
    menu: null,
  }));
  workspace.scan.units.forEach((unit, index) => {
    const mod = mods[modOf(unit)];
    const state = workspace.analysis.states[index];
    if (mod === undefined || state === undefined) return;
    const done = state === 'translated' || state === 'native' ? 1 : 0;
    const queued = isQueued(state) ? 1 : 0;
    mod.strings += 1;
    mod.done += done;
    mod.queued += queued;
    if (unit.menu === undefined) return;
    const menu: NonNullable<ModpackMod['menu']> = mod.menu ?? { strings: 0, done: 0, queued: 0 };
    menu.strings += 1;
    menu.done += done;
    menu.queued += queued;
    if (unit.menu.noHandle === true) menu.noHandle = (menu.noHandle ?? 0) + queued;
    mod.menu = menu;
  });
  return mods.filter((mod) => mod.strings > 0);
}

interface RowContext {
  index: number;
  state: UnitState;
  /** Источник действующей записи журнала; записи нет — `null`. */
  origin: JournalRecord['o'] | null;
  /** Действующая запись — исправление (`r`). */
  fixed: boolean;
}

function matchesFilter(workspace: Workspace, filter: ModpackFilter, row: RowContext): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'queued':
      return isQueued(row.state);
    case 'done':
      return doneOf(row) !== null;
    case 'machine':
    case 'fixed':
    case 'mine':
    case 'official':
    case 'native':
      return doneOf(row) === filter;
    case 'checks':
      return checkOf(workspace, row) !== null;
    case 'check-failed':
    case 'check-markup':
    case 'check-copy':
    case 'check-outdated':
    case 'check-style':
      return checkOf(workspace, row) === filter;
    default:
      return row.state === filter;
  }
}

/** Действующий перевод строки: наш (под нынешний английский) или перевод мода; нет — `null`. */
function translationAt(workspace: Workspace, index: number): string | null {
  const unit = workspace.scan.units[index];
  if (unit === undefined) return null;
  const state = workspace.analysis.states[index] ?? 'todo';
  const record = workspace.records.get(unit.key);
  const current = record !== undefined && record.h === unit.hash ? record : undefined;
  return state === 'translated'
    ? (current?.t ?? null)
    : state === 'native'
      ? (unit.native?.text ?? null)
      : null;
}

const textKey = (menu: MenuPlace, text: string): string => `${menuOwner(menu)}\u0000${text}`;

/** Имя элемента и вкладки над строкой меню — в переводе, где их уже перевели. */
function menuNamesOf(workspace: Workspace, menu: MenuPlace): ModpackRow['menuNames'] {
  if (workspace.menuNames === undefined) {
    const byItem = new Map<string, number>();
    const byText = new Map<string, number>();
    workspace.scan.units.forEach((unit, index) => {
      if (unit.menu?.field !== 'name') return;
      if (!byItem.has(unit.menu.item)) byItem.set(unit.menu.item, index);
      const container = unit.menu.kind === 'tab' || unit.menu.kind === 'section';
      const key = textKey(unit.menu, unit.text);
      if (container && !byText.has(key)) byText.set(key, index);
    });
    workspace.menuNames = { byItem, byText };
  }
  const { byItem, byText } = workspace.menuNames;
  const translated = (index: number | undefined): string | null => {
    const text = index === undefined ? null : translationAt(workspace, index);
    return text === null || text.trim() === '' ? null : text;
  };
  // Имя и описание вкладки (раздела) — под ней самой, как в `menuGroup` экрана.
  const group =
    (menu.kind === 'tab' || menu.kind === 'section') && menu.name !== null
      ? [...menu.path, menu.name]
      : menu.path;
  return {
    name: translated(byItem.get(menu.item)),
    group: group.map((name) => translated(byText.get(textKey(menu, name))) ?? name),
  };
}

export function rowOf(workspace: Workspace, index: number): ModpackRow {
  const unit = workspace.scan.units[index] as ModpackUnit;
  const state = workspace.analysis.states[index] ?? 'todo';
  const record = workspace.records.get(unit.key);
  const current = record !== undefined && record.h === unit.hash ? record : undefined;
  const translation = translationAt(workspace, index);
  return {
    key: unit.key,
    text: unit.text,
    version: unit.version,
    state,
    mod: modOf(unit),
    vanilla: unit.vanilla,
    translation,
    origin: state === 'translated' ? (current?.o ?? null) : state === 'native' ? 'native' : null,
    engine: state === 'translated' ? (current?.e ?? null) : null,
    previous:
      state === 'changed' && record?.t != null ? { text: record.s, translation: record.t } : null,
    native:
      unit.native === null
        ? null
        : {
            text: unit.native.text,
            version: unit.native.version,
            mod: unit.native.mod,
            issues: [...(workspace.nativeIssues[index] ?? [])],
          },
    failure: state === 'failed' ? (current?.f ?? 'engine') : null,
    issues: [...issuesAt(workspace, index)],
    fix: fixOf(fixAt(workspace, index)),
    fixed: state === 'translated' ? (current?.r ?? null) : null,
    menu: unit.menu ?? null,
    menuNames: unit.menu === undefined ? null : menuNamesOf(workspace, unit.menu),
  };
}

const fixOf = (fix: Fix | null): ModpackRow['fix'] =>
  fix === null ? null : fix.draft ? 'draft' : 'exact';

interface Selection {
  scope: ModpackScope;
  filter: ModpackFilter;
  query: string;
}

/** Строки области с поиском по порядку модов: индекс, состояние и источник перевода. */
function visit(
  workspace: Workspace,
  input: Omit<Selection, 'filter'>,
  onRow: (row: RowContext) => void,
): void {
  const query = input.query.trim().toLowerCase();
  const { scan, analysis, records } = workspace;
  for (const index of workspace.order) {
    const unit = scan.units[index];
    const state = analysis.states[index];
    if (unit === undefined || state === undefined || !inScope(scan, unit, input.scope)) continue;
    const record = records.get(unit.key);
    if (query !== '') {
      const found =
        unit.text.toLowerCase().includes(query) ||
        unit.key.toLowerCase() === query ||
        (record?.t?.toLowerCase().includes(query) ?? false) ||
        (unit.native?.text.toLowerCase().includes(query) ?? false);
      if (!found) continue;
    }
    onRow({
      index,
      state,
      origin: record?.o ?? null,
      fixed: record?.r !== undefined,
    });
  }
}

/**
 * Строка для «Исправить с ИИ»: ошибка «Проверки» (перевод мода, наш перевод, неудача) или
 * изменившийся оригинал. ИИ переводит её заново с опорой на прежний перевод (`referenceOf`).
 */
export function isRepairable(workspace: Workspace, index: number): boolean {
  const unit = workspace.scan.units[index];
  const state = workspace.analysis.states[index];
  if (unit === undefined || state === undefined) return false;
  if (state === 'changed') return true;
  const record = workspace.records.get(unit.key);
  return (
    checkOf(workspace, {
      index,
      state,
      origin: record?.o ?? null,
      fixed: record?.r !== undefined,
    }) !== null
  );
}

/** Строки «Исправить с ИИ» в цели — по порядку выборки. */
export function repairsOf(workspace: Workspace, target: ModpackTarget): ModpackUnit[] {
  return targetIndices(workspace, target)
    .filter((index) => isRepairable(workspace, index))
    .map((index) => workspace.scan.units[index] as ModpackUnit);
}

/**
 * Прежний перевод строки — опора для ИИ: перевод мода (сделан, похоже, для прежнего текста —
 * какого, неизвестно), прежний перевод изменившейся строки (для прежнего английского из журнала),
 * наш перевод с ошибкой. Нет — `undefined`.
 */
export function referenceOf(
  workspace: Workspace,
  index: number,
): { source: string; translation: string } | undefined {
  const unit = workspace.scan.units[index];
  const state = workspace.analysis.states[index];
  if (unit === undefined) return undefined;
  if (state === 'stale' && unit.native !== null) {
    return { source: unit.text, translation: unit.native.text };
  }
  const record = workspace.records.get(unit.key);
  if ((state === 'changed' || state === 'translated') && record?.t != null) {
    return { source: record.s, translation: record.t };
  }
  return undefined;
}

/** Индексы строк выборки экрана (для решений «ко всей выборке»). */
export function selectionOf(workspace: Workspace, selection: Selection): number[] {
  const picked: number[] = [];
  visit(workspace, selection, (row) => {
    if (matchesFilter(workspace, selection.filter, row)) picked.push(row.index);
  });
  return picked;
}

/**
 * Индексы строк цели решения: по ключам, выборка экрана или строки, чью действующую запись
 * журнала написало решение с меткой `batch`.
 */
export function targetIndices(workspace: Workspace, target: ModpackTarget): number[] {
  if ('keys' in target) {
    return target.keys
      .map((key) => indexOfKey(workspace, key))
      .filter((index): index is number => index !== undefined);
  }
  if ('batch' in target) {
    const picked: number[] = [];
    workspace.scan.units.forEach((unit, index) => {
      if (workspace.records.get(unit.key)?.ts === target.batch) picked.push(index);
    });
    return picked;
  }
  return selectionOf(workspace, target);
}

/** Черновик ИИ: действует машинный перевод, который человек не оставил и не поправил. */
export function isDraft(workspace: Workspace, index: number): boolean {
  const unit = workspace.scan.units[index];
  if (unit === undefined || workspace.analysis.states[index] !== 'translated') return false;
  const record = workspace.records.get(unit.key);
  return record?.o === 'ai' && record.h === unit.hash && record.t !== null;
}

/**
 * Строки «Перевести заново» — по порядку выборки: черновики ИИ и строки, которые перевести не
 * удалось (повторить одну такую строку, не дожидаясь перевода всей очереди).
 */
export function draftsOf(workspace: Workspace, redo: ModpackTarget): ModpackUnit[] {
  return targetIndices(workspace, redo)
    .filter((index) => isDraft(workspace, index) || workspace.analysis.states[index] === 'failed')
    .map((index) => workspace.scan.units[index] as ModpackUnit);
}

export function rowsOf(
  workspace: Workspace,
  input: Selection & { offset: number; limit: number },
): ModpackRows {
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
  const picked: number[] = [];
  visit(workspace, input, (row) => {
    const { index, state } = row;
    counts.all += 1;
    if (isQueued(state)) {
      counts.queued += 1;
      counts[state as 'todo' | 'changed' | 'stale' | 'failed'] += 1;
    }
    const done = doneOf(row);
    if (done !== null) {
      counts.done += 1;
      counts[done] += 1;
    }
    const check = checkOf(workspace, row);
    if (check !== null) {
      counts.checks += 1;
      counts[check] += 1;
    }
    if (!matchesFilter(workspace, input.filter, row)) return;
    picked.push(index);
    // Сколько строк этой выборки починит «Исправить» — та же выборка, что у кнопки.
    const fix = fixAt(workspace, index);
    if (fix !== null) counts.fixable += 1;
    if (fix?.draft === true) counts.fixDrafts += 1;
    if (isRepairable(workspace, index)) counts.repairable += 1;
    if (state === 'translated' && row.origin === 'ai') counts.drafts += 1;
    if (isQueued(state) && workspace.scan.units[index]?.menu?.noHandle === true) {
      counts.noHandle += 1;
    }
  });
  return {
    total: picked.length,
    counts,
    rows: picked
      .slice(input.offset, input.offset + input.limit)
      .map((index) => rowOf(workspace, index)),
  };
}
