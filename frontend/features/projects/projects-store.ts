import { useEffect } from 'react';
import type { GameId } from '@shared/games';
import type { ProjectSummary } from '@shared/projects';
import { call } from '../../platform/ipc';
import { createStore, useStore } from '../../shared/store';

interface ProjectsEntry {
  items: readonly ProjectSummary[] | null;
  error: unknown;
}

const store = createStore<Partial<Record<GameId, ProjectsEntry>>>({});

export async function refreshProjects(gameId: GameId): Promise<void> {
  try {
    const items = await call('projects:list', { gameId });
    store.set((state) => ({ ...state, [gameId]: { items, error: null } }));
  } catch (error) {
    store.set((state) => ({ ...state, [gameId]: { items: state[gameId]?.items ?? null, error } }));
  }
}

export function useProjects(gameId: GameId): ProjectsEntry {
  const entry = useStore(store, (state) => state[gameId]);
  useEffect(() => {
    void refreshProjects(gameId);
  }, [gameId]);
  return entry ?? { items: null, error: null };
}

/** Число проектов для карточки игры в хабе (без повторной загрузки, если уже есть). */
export function useProjectCount(gameId: GameId): number | null {
  const entry = useStore(store, (state) => state[gameId]);
  useEffect(() => {
    if (store.get()[gameId] === undefined) void refreshProjects(gameId);
  }, [gameId]);
  return entry?.items?.length ?? null;
}
