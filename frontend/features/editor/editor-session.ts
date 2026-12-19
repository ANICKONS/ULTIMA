// Сессия редактора: загрузка проекта, сохранение и ревизия записи. Живёт вне компонентов:
// заголовок окна показывает имя проекта и «не сохранено», а страж ухода знает о правках.
import { useSyncExternalStore } from 'react';
import type { GameId } from '@shared/games';
import type { ProjectDocument } from '@shared/projects';
import { gamesStore } from '../../app/games';
import { navigationStore } from '../../app/navigation';
import { call, subscribe } from '../../platform/ipc';
import { createStore, useStore } from '../../shared/store';
import { refreshProjects } from '../projects/projects-store';
import { createEditorStore, type EditorStore } from './editor-store';

export interface EditorSession {
  gameId: GameId;
  projectId: string;
  phase: 'loading' | 'ready' | 'failed';
  /** Чтение мода при открытии: этап и прогресс по opId. */
  progress: { opId: string; phase: string | null; done: number; total: number };
  doc: ProjectDocument | null;
  store: EditorStore | null;
  error: unknown;
  /** Ревизия записи на диске, с которой редактор сохраняет (REVISION_CONFLICT при расхождении). */
  baseRevision: number;
  saving: boolean;
  savedAt: string | null;
}

export const sessionStore = createStore<EditorSession | null>(null);

function patch(opId: string, update: Partial<EditorSession>): void {
  sessionStore.set((session) =>
    session?.progress.opId === opId ? { ...session, ...update } : session,
  );
}

export async function openSession(gameId: GameId, projectId: string): Promise<void> {
  const current = sessionStore.get();
  if (current?.projectId === projectId && current.phase !== 'failed') return;
  const opId = crypto.randomUUID();
  sessionStore.set({
    gameId,
    projectId,
    phase: 'loading',
    progress: { opId, phase: null, done: 0, total: 0 },
    doc: null,
    store: null,
    error: null,
    baseRevision: 0,
    saving: false,
    savedAt: null,
  });
  const stop = subscribe('op:progress', (event) => {
    if (event.opId !== opId) return;
    patch(opId, {
      progress: { opId, phase: event.phase, done: event.done, total: event.total },
    });
  });
  try {
    const doc = await call('projects:load', { gameId, projectId, opId });
    const game = gamesStore.get().find((item) => item.descriptor.id === gameId);
    const store = createEditorStore({
      strings: doc.strings,
      project: doc.project,
      classifier: game?.descriptor.features.classifier === true,
    });
    patch(opId, {
      phase: 'ready',
      doc,
      store,
      baseRevision: doc.project.revision,
      savedAt: doc.project.updatedAt,
    });
  } catch (error) {
    patch(opId, { phase: 'failed', error });
  } finally {
    stop();
  }
}

export async function cancelSessionLoad(): Promise<void> {
  const session = sessionStore.get();
  if (session?.phase !== 'loading') return;
  await call('op:cancel', { opId: session.progress.opId });
}

/** Закрыть сессию, если редактор этого проекта больше не открыт (StrictMode монтирует дважды). */
export function releaseSession(projectId: string): void {
  queueMicrotask(() => {
    const { route } = navigationStore.get();
    if (route.name === 'editor' && route.projectId === projectId) return;
    if (sessionStore.get()?.projectId === projectId) sessionStore.set(null);
  });
}

let inFlight: Promise<void> | null = null;

/**
 * Сохранить правки. Повторный вызов во время сохранения ждёт текущее. Сохраняется ревизия
 * стора на момент сериализации: правки во время сохранения остаются «не сохранено».
 */
export function saveSession(): Promise<void> {
  if (inFlight !== null) return inFlight;
  const session = sessionStore.get();
  const store = session?.store;
  if (session === null || store === null || store === undefined) return Promise.resolve();
  const opId = session.progress.opId;
  const revision = store.getRevision();
  const changes = store.serialize();
  patch(opId, { saving: true });
  inFlight = call('projects:save', {
    gameId: session.gameId,
    projectId: session.projectId,
    revision: session.baseRevision,
    changes,
  })
    .then(async (result) => {
      store.markSaved(revision);
      patch(opId, { baseRevision: result.revision, savedAt: result.updatedAt });
      await refreshProjects(session.gameId).catch(() => undefined);
    })
    .finally(() => {
      inFlight = null;
      patch(opId, { saving: false });
    });
  return inFlight;
}

/** Сборка могла обновить запись (новая версия мода): дальше сохраняем с её ревизией. */
export function setBaseRevision(revision: number): void {
  const session = sessionStore.get();
  if (session !== null) patch(session.progress.opId, { baseRevision: revision });
}

export function useSession(): EditorSession | null {
  return useStore(sessionStore);
}

const noSubscribe = () => () => undefined;

/** Имя проекта и «не сохранено» для заголовка окна. */
export function useEditorTitle(): { name: string; dirty: boolean } | null {
  const session = useStore(sessionStore);
  const store = session?.store ?? null;
  const dirty = useSyncExternalStore(store?.subscribe ?? noSubscribe, () =>
    store === null ? false : store.getSummary().dirty,
  );
  const name = useSyncExternalStore(store?.subscribeMeta ?? noSubscribe, () =>
    store === null ? '' : store.getMeta().name,
  );
  if (session === null) return null;
  return { name: name.trim() || (session.doc?.project.meta.name ?? '…'), dirty };
}
