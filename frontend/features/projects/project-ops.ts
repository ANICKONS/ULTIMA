// Долгие операции с проектами: открытие мода, сборка перевода и установка в игру. Прогресс приходит
// событием `op:progress` по opId; отмена — `op:cancel`. Состояние живёт вне компонентов:
// уход со страницы игры не теряет идущую сборку.
import type { GameId, PackMode } from '@shared/games';
import type { InstallResult, PackResult, ProjectSummary } from '@shared/projects';
import { call, subscribe } from '../../platform/ipc';
import { createStore, useStore } from '../../shared/store';
import { refreshProjects } from './projects-store';

export interface OpProgress {
  opId: string;
  phase: string | null;
  done: number;
  total: number;
}

/** Сборка по проекту: просто сборка или сборка с установкой в игру. */
export interface BuildProgress extends OpProgress {
  kind: 'pack' | 'install';
}

interface OpsState {
  /** Открытие мода по игре. */
  opening: Partial<Record<GameId, OpProgress>>;
  /** Сборка по проекту; одновременно у проекта идёт не больше одной. */
  packing: Readonly<Record<string, BuildProgress>>;
  /** Архив с несколькими модами: ждём выбора пользователя. */
  choice: { gameId: GameId; path: string; entries: string[] } | null;
  /** Новый проект ждёт быстрой настройки: язык, название, автор. */
  setup: { gameId: GameId; projectId: string } | null;
}

export const opsStore = createStore<OpsState>({
  opening: {},
  packing: {},
  choice: null,
  setup: null,
});

const listeners = new Map<string, (progress: OpProgress) => void>();
let subscribed = false;
function track(opId: string, update: (progress: OpProgress) => void): () => void {
  if (!subscribed) {
    subscribed = true;
    subscribe('op:progress', (event) => {
      listeners.get(event.opId)?.({
        opId: event.opId,
        phase: event.phase,
        done: event.done,
        total: event.total,
      });
    });
  }
  listeners.set(opId, update);
  return () => listeners.delete(opId);
}

export async function openMod(
  gameId: GameId,
  input: { path?: string; entry?: string } = {},
): Promise<{ project: ProjectSummary; created: boolean }> {
  const opId = crypto.randomUUID();
  const set = (value: OpProgress | undefined) => {
    opsStore.set((state) => ({ ...state, opening: { ...state.opening, [gameId]: value } }));
  };
  set({ opId, phase: null, done: 0, total: 0 });
  const stop = track(opId, set);
  try {
    const result = await call('projects:open', {
      gameId,
      opId,
      ...(input.path === undefined ? {} : { path: input.path }),
      ...(input.entry === undefined ? {} : { entry: input.entry }),
    });
    await refreshProjects(gameId);
    return result;
  } finally {
    stop();
    set(undefined);
  }
}

async function build<T>(
  projectId: string,
  kind: BuildProgress['kind'],
  run: (opId: string) => Promise<T>,
): Promise<T> {
  const opId = crypto.randomUUID();
  const set = (value: OpProgress | undefined) => {
    opsStore.set((state) => {
      const packing = { ...state.packing };
      if (value === undefined) delete packing[projectId];
      else packing[projectId] = { ...value, kind };
      return { ...state, packing };
    });
  };
  set({ opId, phase: null, done: 0, total: 0 });
  const stop = track(opId, set);
  try {
    return await run(opId);
  } finally {
    stop();
    set(undefined);
  }
}

/** `mode` — способ сборки, если у игры их несколько (`packModes`); `null` — основной. */
export function packProject(
  gameId: GameId,
  projectId: string,
  mode: PackMode | null = null,
): Promise<PackResult> {
  return build(projectId, 'pack', async (opId) => {
    const report = await call('projects:pack', { gameId, projectId, opId, mode });
    await refreshProjects(gameId);
    return report;
  });
}

/** Собрать перевод и установить в игру (у игры есть `features.install`). */
export function installProject(gameId: GameId, projectId: string): Promise<InstallResult> {
  return build(projectId, 'install', async (opId) => {
    const result = await call('projects:install', { gameId, projectId, opId });
    await refreshProjects(gameId);
    return result;
  });
}

export async function cancelOp(opId: string): Promise<void> {
  await call('op:cancel', { opId });
}

export async function deleteProject(gameId: GameId, projectId: string): Promise<void> {
  await call('projects:delete', { gameId, projectId });
  await refreshProjects(gameId);
}

export function revealOutput(path: string): Promise<unknown> {
  return call('projects:revealOutput', { path });
}

export function askArchiveEntry(gameId: GameId, path: string, entries: string[]): void {
  opsStore.set((state) => ({ ...state, choice: { gameId, path, entries } }));
}

export function closeArchiveChoice(): void {
  opsStore.set((state) => ({ ...state, choice: null }));
}

export function useOpening(gameId: GameId): OpProgress | undefined {
  return useStore(opsStore, (state) => state.opening[gameId]);
}

export function usePacking(projectId: string): BuildProgress | undefined {
  return useStore(opsStore, (state) => state.packing[projectId]);
}

export function askProjectSetup(gameId: GameId, projectId: string): void {
  opsStore.set((state) => ({ ...state, setup: { gameId, projectId } }));
}

export function closeProjectSetup(): void {
  opsStore.set((state) => ({ ...state, setup: null }));
}

export function useProjectSetup(): OpsState['setup'] {
  return useStore(opsStore, (state) => state.setup);
}

export function useArchiveChoice(): OpsState['choice'] {
  return useStore(opsStore, (state) => state.choice);
}
