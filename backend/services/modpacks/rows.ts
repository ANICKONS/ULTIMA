// Строки сборки для экрана сверки: моды с готовностью и выборка строк по области (вся сборка,
// категория, мод), фильтру состояния и поиску — страницами: в сборке десятки тысяч строк.
import type {
  ModpackFilter,
  ModpackMod,
  ModpackRow,
  ModpackRows,
  ModpackScope,
  TranslationIssue,
  UnitState,
} from '@shared/modpacks';
import type { ModpackUnit } from '../../games/contract';
import { isQueued } from './analyzer';
import type { JournalRecord } from './journal';
import type { ScanFile } from './modpack-store';
import type { Analysis } from './progress';

export interface Workspace {
  scan: ScanFile;
  analysis: Analysis;
  records: ReadonlyMap<string, JournalRecord>;
  nativeIssues: readonly (readonly TranslationIssue[])[];
  /** Индексы строк по модам в порядке загрузки: так таблица идёт мод за модом. */
  order: readonly number[];
  /** Индекс строки по contentuid: считается при первом запросе изменений ревизии. */
  indexByKey?: Map<string, number>;
  /** Замечания к нашему переводу строки (разметка, без перевода, без букв языка). */
  check?: (source: string, target: string) => TranslationIssue[];
}

/** Индекс строки по contentuid (считается один раз на скан). */
export function indexOfKey(workspace: Workspace, key: string): number | undefined {
  workspace.indexByKey ??= new Map(workspace.scan.units.map((unit, index) => [unit.key, index]));
  return workspace.indexByKey.get(key);
}

/** Мод, чей текст строки действует в игре. */
export const modOf = (unit: ModpackUnit): number => unit.mods.at(-1) ?? 0;

export function orderOf(units: readonly ModpackUnit[]): number[] {
  return units
    .map((unit, index) => ({ mod: modOf(unit), index }))
    .sort((a, b) => a.mod - b.mod || a.index - b.index)
    .map((item) => item.index);
}

export function inScope(scan: ScanFile, unit: ModpackUnit, scope: ModpackScope): boolean {
  if (scope.kind === 'all') return true;
  const mod = modOf(unit);
  if (scope.kind === 'mod') return mod === scope.mod;
  return (scan.mods[mod]?.category ?? null) === scope.name;
}

export function modsOf(workspace: Workspace): ModpackMod[] {
  const mods = workspace.scan.mods.map((mod, index) => ({
    index,
    name: mod.name,
    category: mod.category,
    strings: 0,
    done: 0,
    queued: 0,
  }));
  workspace.scan.units.forEach((unit, index) => {
    const mod = mods[modOf(unit)];
    const state = workspace.analysis.states[index];
    if (mod === undefined || state === undefined) return;
    mod.strings += 1;
    if (state === 'translated' || state === 'native') mod.done += 1;
    if (isQueued(state)) mod.queued += 1;
  });
  return mods.filter((mod) => mod.strings > 0);
}

function matchesFilter(
  filter: ModpackFilter,
  row: { state: UnitState; machine: boolean },
): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'queued':
      return isQueued(row.state);
    case 'machine':
      return row.machine;
    default:
      return row.state === filter;
  }
}

export function rowOf(workspace: Workspace, index: number): ModpackRow {
  const unit = workspace.scan.units[index] as ModpackUnit;
  const state = workspace.analysis.states[index] ?? 'todo';
  const record = workspace.records.get(unit.key);
  const current = record !== undefined && record.h === unit.hash ? record : undefined;
  const translation =
    state === 'translated'
      ? (current?.t ?? null)
      : state === 'native'
        ? (unit.native?.text ?? null)
        : null;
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
    issues:
      state === 'translated' && translation !== null && workspace.check !== undefined
        ? workspace.check(unit.text, translation)
        : [],
  };
}

interface Selection {
  scope: ModpackScope;
  filter: ModpackFilter;
  query: string;
}

/** Строки области с поиском по порядку модов: индекс, состояние и машинный ли перевод. */
function visit(
  workspace: Workspace,
  input: Omit<Selection, 'filter'>,
  onRow: (index: number, state: UnitState, machine: boolean) => void,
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
    onRow(index, state, state === 'translated' && record?.o === 'ai');
  }
}

/** Индексы строк выборки экрана (для решений «ко всей выборке»). */
export function selectionOf(workspace: Workspace, selection: Selection): number[] {
  const picked: number[] = [];
  visit(workspace, selection, (index, state, machine) => {
    if (matchesFilter(selection.filter, { state, machine })) picked.push(index);
  });
  return picked;
}

export function rowsOf(
  workspace: Workspace,
  input: Selection & { offset: number; limit: number },
): ModpackRows {
  const counts = { all: 0, queued: 0, changed: 0, stale: 0, failed: 0, machine: 0, native: 0 };
  const picked: number[] = [];
  visit(workspace, input, (index, state, machine) => {
    counts.all += 1;
    if (isQueued(state)) counts.queued += 1;
    if (state === 'changed' || state === 'stale' || state === 'failed' || state === 'native') {
      counts[state] += 1;
    }
    if (machine) counts.machine += 1;
    if (matchesFilter(input.filter, { state, machine })) picked.push(index);
  });
  return {
    total: picked.length,
    counts,
    rows: picked
      .slice(input.offset, input.offset + input.limit)
      .map((index) => rowOf(workspace, index)),
  };
}
