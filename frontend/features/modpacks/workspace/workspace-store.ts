// Состояние экрана сборки: моды, область (вся сборка, категория, мод), фильтр, поиск и строки
// страницами — в сборке десятки тысяч строк, main отдаёт только нужные. Смена выборки
// увеличивает `generation`: ответы на прежние запросы отбрасываются. `refresh` перезапрашивает
// уже показанные страницы, не очищая их (обновление по ходу перевода без мигания).
// Правка перевода: черновик строки — в `drafts` (поле подписано только на свою строку),
// сохранение — через паузу после ввода или сразу при уходе из поля; ответ main заменяет строку
// на странице. Строка остаётся на месте, даже если по фильтру ей уже не место: так работать
// со списком «Нужен перевод» удобнее. Опустел фильтр от правок и решений (не от поиска или
// другого мода) — `emptied`: экран вернёт «Все».
import type { GameId } from '@shared/games';
import type {
  ModpackFilter,
  ModpackMod,
  ModpackRow,
  ModpackRows,
  ModpackScope,
  ModpackSummary,
} from '@shared/modpacks';
import { call } from '../../../platform/ipc';
import { createStore, type Store } from '../../../shared/store';

export const PAGE_SIZE = 200;

/**
 * Открытый экран сборки: уроки смотрят, какой фильтр выбран и сколько в нём строк (экран
 * ставит его, пока открыт).
 */
export const activeWorkspace = createStore<Workspace | null>(null);
/** Пауза после ввода, после которой правка сохраняется. */
const SAVE_DELAY_MS = 700;
/** Числа фильтров и очередь модов — после последней правки в серии. */
const COUNTS_DELAY_MS = 400;

export interface WorkspaceState {
  mods: readonly ModpackMod[] | null;
  scope: ModpackScope;
  filter: ModpackFilter;
  query: string;
  /** `null` — первая страница выборки ещё не пришла. */
  total: number | null;
  counts: ModpackRows['counts'] | null;
  pages: ReadonlyMap<number, readonly ModpackRow[]>;
  generation: number;
  /** Выбранная строка (панель сверки). */
  selected: ModpackRow | null;
  error: unknown;
  /** Последняя несохранённая правка: экран показывает её тостом. */
  saveError: { error: unknown; at: number } | null;
  /** В выбранном фильтре были строки, а после правок и решений не осталось ни одной. */
  emptied: boolean;
}

type Counts = ModpackRows['counts'];

/** Выборка, к которой относятся числа фильтров: фильтр, область и поиск. */
const selectionOf = (state: Pick<WorkspaceState, 'filter' | 'scope' | 'query'>): string =>
  JSON.stringify([state.filter, state.scope, state.query.trim()]);

export interface Workspace {
  store: Store<WorkspaceState>;
  loadMods(): Promise<void>;
  /** Нужна страница: загрузить, если её нет и она не грузится. */
  ensurePage(page: number): void;
  setScope(scope: ModpackScope): void;
  setFilter(filter: ModpackFilter): void;
  setQuery(query: string): void;
  select(row: ModpackRow | null): void;
  /** Найти строку по ключу во всей сборке и выбрать её (из вида «Изменения»). */
  focusKey(key: string): void;
  /** Перечитать выбранную строку: после решения она могла уйти из выборки. */
  reloadSelected(): Promise<void>;
  /** Перезапросить моды и показанные страницы (идёт перевод, закончился скан). */
  refresh(): void;
  /** Несохранённые правки перевода по ключу строки. */
  drafts: Store<ReadonlyMap<string, string>>;
  /** Правка перевода строки: черновик сразу, сохранение — через паузу. */
  edit(key: string, text: string): void;
  /** Сохранить правку строки сейчас (ушли из поля). */
  flush(key: string): void;
}

export interface WorkspaceHooks {
  /** Сохранено: сводка проекта (готовность) обновилась. */
  onSaved?: (project: ModpackSummary) => void;
}

export function createWorkspace(
  gameId: GameId,
  modpackId: string,
  hooks: WorkspaceHooks = {},
): Workspace {
  const store = createStore<WorkspaceState>({
    mods: null,
    scope: { kind: 'all' },
    filter: 'all',
    query: '',
    total: null,
    counts: null,
    pages: new Map(),
    generation: 0,
    selected: null,
    error: null,
    saveError: null,
    emptied: false,
  });
  let loading = new Set<number>();
  /** Выборка, для которой пришли нынешние числа фильтров. */
  let countsFor: string | null = null;
  /** Новые числа той же выборки: опустел ли выбранный фильтр. */
  function emptiedBy(state: WorkspaceState, request: string, counts: Counts): boolean {
    const same = countsFor === request;
    countsFor = request;
    if (state.filter === 'all' || state.counts === null || !same) return state.emptied;
    return state.emptied || (state.counts[state.filter] > 0 && counts[state.filter] === 0);
  }
  const drafts = createStore<ReadonlyMap<string, string>>(new Map());
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  /** Сохранения по ключу идут по очереди: ответ на старую правку не затирает новую. */
  const saving = new Map<string, Promise<void>>();

  function replaceRow(row: ModpackRow): void {
    store.set((state) => {
      let touched = false;
      const pages = new Map(state.pages);
      for (const [page, rows] of pages) {
        const at = rows.findIndex((item) => item.key === row.key);
        if (at === -1) continue;
        const next = [...rows];
        next[at] = row;
        pages.set(page, next);
        touched = true;
      }
      const selected = state.selected?.key === row.key ? row : state.selected;
      return touched || selected !== state.selected ? { ...state, pages, selected } : state;
    });
  }

  function save(key: string): Promise<void> {
    const previous = saving.get(key) ?? Promise.resolve();
    const next = previous.then(async () => {
      const text = drafts.get().get(key);
      if (text === undefined) return;
      try {
        const result = await call('modpacks:edit', { gameId, modpackId, key, text });
        replaceRow(result.row);
        hooks.onSaved?.(result.project);
        scheduleCounts();
        // Пока сохраняли, могли дописать: такой черновик остаётся до следующего сохранения.
        if (drafts.get().get(key) === text) {
          drafts.set((map) => {
            const copy = new Map(map);
            copy.delete(key);
            return copy;
          });
        }
      } catch (error) {
        store.set((state) => ({ ...state, saveError: { error, at: Date.now() } }));
      }
    });
    saving.set(key, next);
    void next.finally(() => {
      if (saving.get(key) === next) saving.delete(key);
    });
    return next;
  }
  /**
   * После правки — числа фильтров и модов (очередь авто-перевода) заново, а строки на экране
   * остаются: очищенная или переведённая строка не уезжает из-под курсора.
   */
  let countsTimer: ReturnType<typeof setTimeout> | undefined;
  function scheduleCounts(): void {
    clearTimeout(countsTimer);
    countsTimer = setTimeout(() => {
      void loadMods();
      void refreshCounts();
    }, COUNTS_DELAY_MS);
  }
  async function refreshCounts(): Promise<void> {
    const state = store.get();
    const { generation } = state;
    const request = selectionOf(state);
    try {
      const result = await call('modpacks:rows', {
        gameId,
        modpackId,
        scope: state.scope,
        filter: state.filter,
        query: state.query.trim(),
        offset: 0,
        limit: 1,
      });
      if (store.get().generation === generation) {
        store.set((current) => ({
          ...current,
          counts: result.counts,
          emptied: emptiedBy(current, request, result.counts),
        }));
      }
    } catch {
      // Числа обновятся со следующей выборкой.
    }
  }
  /** Ключ строки, которую выбрать, когда придёт первая страница выборки. */
  let pendingKey: string | null = null;

  async function fetchPage(page: number): Promise<void> {
    const state = store.get();
    const { generation } = state;
    const request = selectionOf(state);
    const requests = loading;
    requests.add(page);
    try {
      const result = await call('modpacks:rows', {
        gameId,
        modpackId,
        scope: state.scope,
        filter: state.filter,
        query: state.query.trim(),
        offset: page * PAGE_SIZE,
        limit: PAGE_SIZE,
      });
      if (store.get().generation !== generation) return;
      store.set((current) => {
        const pages = new Map(current.pages);
        pages.set(page, result.rows);
        // Выбранная строка обновляется вместе со страницей (переведена, сменила состояние).
        const wanted = pendingKey ?? current.selected?.key;
        const fresh = wanted === undefined ? null : result.rows.find((row) => row.key === wanted);
        if (fresh !== undefined && fresh !== null) pendingKey = null;
        return {
          ...current,
          pages,
          total: result.total,
          counts: result.counts,
          emptied: emptiedBy(current, request, result.counts),
          error: null,
          ...(fresh == null ? {} : { selected: fresh }),
        };
      });
    } catch (error) {
      if (store.get().generation === generation) store.set((current) => ({ ...current, error }));
    } finally {
      requests.delete(page);
    }
  }

  function reset(patch: Partial<WorkspaceState>): void {
    loading = new Set();
    store.set((state) => ({
      ...state,
      ...patch,
      generation: state.generation + 1,
      pages: new Map(),
      total: null,
      emptied: false,
    }));
    void fetchPage(0);
  }

  async function loadMods(): Promise<void> {
    try {
      const mods = await call('modpacks:mods', { gameId, modpackId });
      store.set((state) => ({ ...state, mods }));
    } catch (error) {
      store.set((state) => ({ ...state, error }));
    }
  }

  return {
    store,
    loadMods,
    ensurePage(page) {
      const state = store.get();
      if (state.pages.has(page) || loading.has(page)) return;
      void fetchPage(page);
    },
    setScope: (scope) => reset({ scope }),
    setFilter: (filter) => reset({ filter }),
    setQuery: (query) => reset({ query }),
    select: (row) => store.set((state) => ({ ...state, selected: row })),
    async reloadSelected() {
      const key = store.get().selected?.key;
      if (key === undefined) return;
      const result = await call('modpacks:rows', {
        gameId,
        modpackId,
        scope: { kind: 'all' },
        filter: 'all',
        query: key,
        offset: 0,
        limit: 5,
      });
      const row = result.rows.find((item) => item.key === key);
      if (row !== undefined && store.get().selected?.key === key) {
        store.set((state) => ({ ...state, selected: row }));
      }
    },
    drafts,
    edit(key, text) {
      drafts.set((map) => new Map(map).set(key, text));
      clearTimeout(timers.get(key));
      timers.set(
        key,
        setTimeout(() => {
          timers.delete(key);
          void save(key);
        }, SAVE_DELAY_MS),
      );
    },
    flush(key) {
      const timer = timers.get(key);
      if (timer === undefined) return;
      clearTimeout(timer);
      timers.delete(key);
      void save(key);
    },
    focusKey(key) {
      pendingKey = key;
      reset({ scope: { kind: 'all' }, filter: 'all', query: key });
    },
    refresh() {
      void loadMods();
      loading = new Set();
      const shown = [...store.get().pages.keys()];
      store.set((state) => ({ ...state, generation: state.generation + 1 }));
      for (const page of shown.length === 0 ? [0] : shown) void fetchPage(page);
    },
  };
}
