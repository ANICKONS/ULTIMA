// Вид «Изменения» экрана сборки: ревизии (последние сканы с изменениями) и изменения строк
// выбранной ревизии страницами. Область и поиск — те же, что у строк (их задаёт экран).
import type { GameId } from '@shared/games';
import type {
  ModpackChange,
  ModpackChangeKind,
  ModpackChangePage,
  ModpackRevision,
  ModpackScope,
} from '@shared/modpacks';
import { call } from '../../../platform/ipc';
import { createStore, type Store } from '../../../shared/store';
import { PAGE_SIZE } from './workspace-store';

export type ChangeKindFilter = ModpackChangeKind | 'all';

export interface ChangesState {
  revisions: readonly ModpackRevision[] | null;
  revision: string | null;
  kind: ChangeKindFilter;
  scope: ModpackScope;
  query: string;
  total: number | null;
  counts: ModpackChangePage['counts'] | null;
  pages: ReadonlyMap<number, readonly ModpackChange[]>;
  generation: number;
  selected: ModpackChange | null;
  error: unknown;
}

export interface Changes {
  store: Store<ChangesState>;
  /** Перечитать список ревизий; выбранная пропала — выбирается новейшая. */
  loadRevisions(): Promise<void>;
  ensurePage(page: number): void;
  setRevision(id: string): void;
  setKind(kind: ChangeKindFilter): void;
  /** Область и поиск экрана. */
  setContext(scope: ModpackScope, query: string): void;
  select(change: ModpackChange | null): void;
}

export function createChanges(gameId: GameId, modpackId: string): Changes {
  const store = createStore<ChangesState>({
    revisions: null,
    revision: null,
    kind: 'all',
    scope: { kind: 'all' },
    query: '',
    total: null,
    counts: null,
    pages: new Map(),
    generation: 0,
    selected: null,
    error: null,
  });
  let loading = new Set<number>();

  async function fetchPage(page: number): Promise<void> {
    const state = store.get();
    if (state.revision === null) return;
    const { generation } = state;
    const requests = loading;
    requests.add(page);
    try {
      const result = await call('modpacks:changes', {
        gameId,
        modpackId,
        revision: state.revision,
        scope: state.scope,
        kind: state.kind,
        query: state.query.trim(),
        offset: page * PAGE_SIZE,
        limit: PAGE_SIZE,
      });
      if (store.get().generation !== generation) return;
      store.set((current) => ({
        ...current,
        pages: new Map(current.pages).set(page, result.rows),
        total: result.total,
        counts: result.counts,
        error: null,
      }));
    } catch (error) {
      if (store.get().generation === generation) store.set((current) => ({ ...current, error }));
    } finally {
      requests.delete(page);
    }
  }

  function reset(patch: Partial<ChangesState>): void {
    loading = new Set();
    store.set((state) => ({
      ...state,
      ...patch,
      generation: state.generation + 1,
      pages: new Map(),
      total: null,
      selected: null,
    }));
    void fetchPage(0);
  }

  return {
    store,
    async loadRevisions() {
      try {
        const revisions = await call('modpacks:revisions', { gameId, modpackId });
        const current = store.get().revision;
        const keep = revisions.some((item) => item.id === current);
        store.set((state) => ({ ...state, revisions }));
        reset({ revision: keep ? current : (revisions[0]?.id ?? null) });
      } catch (error) {
        store.set((state) => ({ ...state, error }));
      }
    },
    ensurePage(page) {
      const state = store.get();
      if (state.pages.has(page) || loading.has(page)) return;
      void fetchPage(page);
    },
    setRevision: (revision) => reset({ revision }),
    setKind: (kind) => reset({ kind }),
    setContext(scope, query) {
      const state = store.get();
      if (state.scope === scope && state.query === query) return;
      reset({ scope, query });
    },
    select: (change) => store.set((state) => ({ ...state, selected: change })),
  };
}
