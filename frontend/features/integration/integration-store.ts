// Состояние интеграции по каждой игре: папка игры, инструменты, идущие установки.
// Ответ записывается, только если он от самого нового запроса для этой игры: поздний
// ответ после переключения игры не перетрёт свежее состояние (в 1.x — UI-11).
import { useEffect } from 'react';
import type { GameId, IntegrationStatus } from '@shared/games';
import { call, subscribe } from '../../platform/ipc';
import { createStore, useStore } from '../../shared/store';
import { progressActivity, withActivity } from '../activity/activity-store';

export interface ToolProgress {
  phase: string;
  done: number;
  total: number;
}

export interface IntegrationEntry {
  status: IntegrationStatus | null;
  loading: boolean;
  error: unknown;
  /** Что сейчас выполняется: 'path', 'tool:<id>' или 'component:<id>'. */
  pending: readonly string[];
  progress: Readonly<Record<string, ToolProgress>>;
}

const EMPTY: IntegrationEntry = {
  status: null,
  loading: false,
  error: null,
  pending: [],
  progress: {},
};

const store = createStore<Partial<Record<GameId, IntegrationEntry>>>({});
const sequence = new Map<GameId, number>();
const opTools = new Map<string, { gameId: GameId; toolId: string }>();
const activeOps = new Map<string, string>();

let progressSubscribed = false;
function ensureProgress(): void {
  if (progressSubscribed) return;
  progressSubscribed = true;
  subscribe('op:progress', ({ opId, phase, done, total }) => {
    const target = opTools.get(opId);
    if (target === undefined) return;
    progressActivity(opId, phase, done, total);
    patch(target.gameId, (entry) => ({
      ...entry,
      progress: { ...entry.progress, [target.toolId]: { phase, done, total } },
    }));
  });
}

function patch(gameId: GameId, update: (entry: IntegrationEntry) => IntegrationEntry): void {
  store.set((state) => ({ ...state, [gameId]: update(state[gameId] ?? EMPTY) }));
}

async function run(
  gameId: GameId,
  key: string | null,
  request: () => Promise<IntegrationStatus>,
): Promise<IntegrationStatus> {
  const id = (sequence.get(gameId) ?? 0) + 1;
  sequence.set(gameId, id);
  patch(gameId, (entry) => ({
    ...entry,
    loading: entry.status === null,
    error: null,
    pending: key === null ? entry.pending : [...entry.pending, key],
  }));
  try {
    const status = await request();
    if (sequence.get(gameId) === id || key !== null) {
      patch(gameId, (entry) => ({ ...entry, status, loading: false }));
    }
    return status;
  } catch (error) {
    patch(gameId, (entry) => ({
      ...entry,
      loading: false,
      error: entry.status === null ? error : entry.error,
    }));
    throw error;
  } finally {
    if (key !== null) {
      patch(gameId, (entry) => {
        const progress = { ...entry.progress };
        if (key.startsWith('tool:')) delete progress[key.slice(5)];
        if (key.startsWith('component:')) delete progress[key.slice(10)];
        return { ...entry, pending: entry.pending.filter((item) => item !== key), progress };
      });
    }
  }
}

export const integration = {
  refresh: (gameId: GameId) => run(gameId, null, () => call('integration:status', { gameId })),
  detectGamePath: (gameId: GameId) =>
    run(gameId, 'path', () => call('integration:detectGamePath', { gameId })),
  pickGamePath: (gameId: GameId) =>
    run(gameId, 'path', () => call('integration:pickGamePath', { gameId })),
  clearGamePath: (gameId: GameId) =>
    run(gameId, 'path', () => call('integration:clearGamePath', { gameId })),
  installTool(gameId: GameId, toolId: string): Promise<IntegrationStatus> {
    ensureProgress();
    const opId = crypto.randomUUID();
    opTools.set(opId, { gameId, toolId });
    activeOps.set(`${gameId}/${toolId}`, opId);
    return run(gameId, `tool:${toolId}`, () =>
      withActivity(opId, { kind: 'tool', gameId, toolId }, () =>
        call('tools:install', { gameId, toolId, opId }),
      ),
    ).finally(() => {
      opTools.delete(opId);
      activeOps.delete(`${gameId}/${toolId}`);
    });
  },
  async cancelInstall(gameId: GameId, toolId: string): Promise<void> {
    const opId = activeOps.get(`${gameId}/${toolId}`);
    if (opId !== undefined) await call('op:cancel', { opId });
  },
  removeTool: (gameId: GameId, toolId: string) =>
    run(gameId, `tool:${toolId}`, () => call('tools:remove', { gameId, toolId })),
  /** Компонент в папке игры: прогресс скачивания — в `progress[componentId]`. */
  installComponent(gameId: GameId, componentId: string): Promise<IntegrationStatus> {
    ensureProgress();
    const opId = crypto.randomUUID();
    opTools.set(opId, { gameId, toolId: componentId });
    return run(gameId, `component:${componentId}`, () =>
      withActivity(opId, { kind: 'component', gameId, componentId }, () =>
        call('components:install', { gameId, componentId, opId }),
      ),
    ).finally(() => opTools.delete(opId));
  },
  removeComponent: (gameId: GameId, componentId: string) =>
    run(gameId, `component:${componentId}`, () =>
      call('components:remove', { gameId, componentId }),
    ),
};

/** Последнее известное состояние интеграции без подписки (условия шагов экскурсий). */
export function integrationStatusOf(gameId: GameId): IntegrationStatus | null {
  return store.get()[gameId]?.status ?? null;
}

/** Состояние интеграции игры; первый вызов загружает статус. */
export function useIntegration(gameId: GameId): IntegrationEntry {
  const entry = useStore(store, (state) => state[gameId] ?? EMPTY);
  useEffect(() => {
    if (store.get()[gameId]?.status == null)
      void integration.refresh(gameId).catch(() => undefined);
  }, [gameId]);
  return entry;
}
