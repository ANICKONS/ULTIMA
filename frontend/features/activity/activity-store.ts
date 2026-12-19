// Фоновые скачивания и установки: Ollama, модели, инструменты и компоненты игры. Пока ход
// задачи не виден на экране (строка в «Локальном ИИ», в панели интеграции или в карточке
// подготовки), задача висит панелькой в левом нижнем углу (`ActivityDock`); нажатие ведёт
// туда, где её видно. Задачу ведёт тот, кто её запустил: `withActivity` и `progressActivity`;
// строки, которые показывают ход, отмечаются `useActivityView`.
import { useEffect } from 'react';
import type { GameId } from '@shared/games';
import type { SettingsPage } from '../../app/ui';
import { createStore, useStore } from '../../shared/store';

export type ActivitySubject =
  | { kind: 'ollama' }
  | { kind: 'model'; modelId: string }
  | { kind: 'tool'; gameId: GameId; toolId: string }
  | { kind: 'component'; gameId: GameId; componentId: string };

/** Куда ведёт панелька. */
export type ActivityPlace =
  | { kind: 'settings'; page: SettingsPage }
  | { kind: 'integration'; gameId: GameId; focus: 'tools' | null };

export interface Activity {
  /** opId операции. */
  id: string;
  subject: ActivitySubject;
  phase: string | null;
  done: number;
  total: number;
  /** `done` — закончилась успешно: панелька показывает «Готово» и скоро уходит. */
  state: 'running' | 'done';
  /** Уходит: панелька доигрывает выход и пропадает из списка. */
  closing: boolean;
}

/** Сколько держится «Готово». */
export const DONE_MS = 3200;
/** Выход панельки: совпадает с переходами в CSS (`.activity`). */
export const LEAVE_MS = 420;

/** Фазы, у которых done/total — байты: у остальных полоса бежит. */
const MEASURED = new Set(['download', 'extract']);

export const activityStore = createStore<readonly Activity[]>([]);

export function subjectKey(subject: ActivitySubject): string {
  switch (subject.kind) {
    case 'ollama':
      return 'ollama';
    case 'model':
      return `model:${subject.modelId}`;
    case 'tool':
      return `tool:${subject.gameId}:${subject.toolId}`;
    case 'component':
      return `component:${subject.gameId}:${subject.componentId}`;
  }
}

/** Сколько смонтированных строк показывают ход задачи (по `subjectKey`). */
const views = createStore<Readonly<Record<string, number>>>({});

function countView(key: string, delta: 1 | -1): void {
  views.set((current) => {
    const count = (current[key] ?? 0) + delta;
    const next = { ...current };
    if (count > 0) next[key] = count;
    else delete next[key];
    return next;
  });
}

/** Ход задачи показан на экране; вернёт «больше не показан». */
export function showActivityView(subject: ActivitySubject): () => void {
  const key = subjectKey(subject);
  countView(key, 1);
  return () => countView(key, -1);
}

/** Строка на экране показывает ход этой задачи: панелька в углу ей не нужна. */
export function useActivityView(subject: ActivitySubject): void {
  const key = subjectKey(subject);
  // Ключ вместо объекта: строка перерисовывается часто, а задача у неё та же.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- subject описан ключом
  useEffect(() => showActivityView(subject), [key]);
}

/** Ход задачи сейчас виден на экране. */
export function subjectVisible(subject: ActivitySubject): boolean {
  return (views.get()[subjectKey(subject)] ?? 0) > 0;
}

export function useSubjectVisible(subject: ActivitySubject): boolean {
  const key = subjectKey(subject);
  return useStore(views, (current) => (current[key] ?? 0) > 0);
}

const patch = (id: string, update: (item: Activity) => Activity) =>
  activityStore.set((items) => items.map((item) => (item.id === id ? update(item) : item)));

function leave(id: string): void {
  patch(id, (item) => ({ ...item, closing: true }));
  setTimeout(() => activityStore.set((items) => items.filter((item) => item.id !== id)), LEAVE_MS);
}

export function placeOf(subject: ActivitySubject): ActivityPlace {
  switch (subject.kind) {
    case 'ollama':
    case 'model':
      return { kind: 'settings', page: 'ai' };
    case 'tool':
      return { kind: 'integration', gameId: subject.gameId, focus: 'tools' };
    case 'component':
      return { kind: 'integration', gameId: subject.gameId, focus: null };
  }
}

export function beginActivity(id: string, subject: ActivitySubject): void {
  activityStore.set((items) => [
    ...items.filter((item) => item.id !== id),
    { id, subject, phase: null, done: 0, total: 0, state: 'running', closing: false },
  ]);
}

export function progressActivity(id: string, phase: string, done: number, total: number): void {
  patch(id, (item) => ({ ...item, phase, done, total }));
}

/**
 * Задача кончилась. Успех, пока её ход не на экране, — «Готово» на `DONE_MS`; иначе, как и
 * при ошибке и отмене, панелька просто уходит: итог видно на месте, ошибку — в тосте.
 */
export function endActivity(id: string, ok: boolean): void {
  const item = activityStore.get().find((entry) => entry.id === id);
  if (item === undefined) return;
  if (!ok || subjectVisible(item.subject)) {
    leave(id);
    return;
  }
  patch(id, (current) => ({ ...current, state: 'done', done: 1, total: 1 }));
  setTimeout(() => leave(id), DONE_MS);
}

/** Выполнить задачу панелькой: начало, конец и итог; прогресс — `progressActivity`. */
export async function withActivity<T>(
  id: string,
  subject: ActivitySubject,
  task: () => Promise<T>,
): Promise<T> {
  beginActivity(id, subject);
  let ok = false;
  try {
    const result = await task();
    ok = true;
    return result;
  } finally {
    endActivity(id, ok);
  }
}

/** Доля для полосы; `null` — полоса бежит (фаза без байтов или их ещё нет). */
export function activityFraction(item: Activity): number | null {
  if (item.state === 'done') return 1;
  if (item.phase === null || !MEASURED.has(item.phase) || item.total <= 0) return null;
  return Math.min(1, item.done / item.total);
}

export function useActivities(): readonly Activity[] {
  return useStore(activityStore);
}
