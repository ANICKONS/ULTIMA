// Виды таблицы сборки: вкладка сверху и уточнения под ней. «Нужен перевод», «Переведено» и
// «Проверка» — группы фильтров: у вкладки свой фильтр (вся группа), уточнение сужает его.
// «Авто-перевод» — черновики ИИ своей вкладкой, как фильтр в редакторе (до 2.1.3 — уточнение
// «Переведено», его не находили); в число «Переведено» они тоже входят. «Изменения» — изменения
// ревизий (другой список).
//
// Цвет фильтра — тот же, что у точки его строк в таблице: по нему фильтры и строки различаются
// с одного взгляда.
import type { ModpackFilter, ModpackRow } from '@shared/modpacks';
export type ModpackView = 'all' | 'queued' | 'done' | 'machine' | 'checks' | 'changes';
type Group = 'queued' | 'done' | 'checks';
/** Уточнения вкладки; у «Всех» их нет. */
export const VIEW_FILTERS: Readonly<Record<Group, readonly ModpackFilter[]>> = {
  queued: ['todo', 'changed', 'stale', 'failed'],
  done: ['fixed', 'mine', 'official', 'native'],
  checks: ['check-failed', 'check-markup', 'check-copy', 'check-outdated', 'check-style'],
};
/** Вкладка, к которой относится фильтр строк. */
export function viewOf(filter: ModpackFilter): Exclude<ModpackView, 'changes'> {
  if (filter === 'machine') return 'machine';
  for (const group of ['queued', 'done', 'checks'] as const) {
    if (filter === group || VIEW_FILTERS[group].includes(filter)) return group;
  }
  return 'all';
}
/** Куда уйти, когда в фильтре не осталось строк: уточнение — к своей вкладке, вкладка — к «Всем». */
export function fallbackOf(filter: ModpackFilter): ModpackFilter {
  const view = viewOf(filter);
  return view === filter || view === 'all' ? 'all' : view;
}

/** Цвет вкладки и фильтра (`data-hue`, modpack.css); `menu` — меню настроек мода. */
export type Hue =
  | 'neutral'
  | 'warning'
  | 'orange'
  | 'danger'
  | 'pink'
  | 'ai'
  | 'success'
  | 'teal'
  | 'info'
  | 'menu';
export const VIEW_HUE: Readonly<Record<ModpackView, Hue>> = {
  all: 'neutral',
  queued: 'warning',
  done: 'success',
  machine: 'ai',
  checks: 'danger',
  changes: 'info',
};
/** Цвет строки — как у её точки в таблице и у её уточнения. */
export function rowHue(row: Pick<ModpackRow, 'state' | 'origin' | 'fixed'>): Hue {
  switch (row.state) {
    case 'translated':
      return row.fixed !== null
        ? 'pink'
        : row.origin === 'ai'
          ? 'ai'
          : row.origin === 'official'
            ? 'info'
            : row.origin === 'native'
              ? 'teal'
              : 'success';
    case 'native':
      return 'teal';
    case 'changed':
      return 'warning';
    case 'stale':
      return 'orange';
    case 'failed':
      return 'danger';
    case 'todo':
      return 'neutral';
  }
}
export const FILTER_HUE: Readonly<Partial<Record<ModpackFilter, Hue>>> = {
  todo: 'neutral',
  changed: 'warning',
  stale: 'orange',
  failed: 'danger',
  machine: 'ai',
  fixed: 'pink',
  mine: 'success',
  official: 'info',
  native: 'teal',
  'check-failed': 'danger',
  'check-markup': 'pink',
  'check-copy': 'neutral',
  'check-outdated': 'orange',
  'check-style': 'info',
};
