// Авто-перевод в редакторе: задача живёт в backend, редактор отправляет пустые строки и
// применяет готовые как обычные правки (правка человека побеждает, см. `applyMachine`).
// В конце задачи проект сохраняется сам. Состояние вне компонентов: страж ухода знает, что
// перевод идёт, а пилюля прогресса не теряет задачу при перерисовке.
import type { CloudProviderId } from '@shared/cloud';
import type { GameId } from '@shared/games';
import type { TranslationEngineId, TranslationResult } from '@shared/translation';
import { call, subscribe } from '../../platform/ipc';
import { createStore, useStore } from '../../shared/store';
import { saveSession } from './editor-session';
import type { EditorStore } from './editor-store';

export interface AutoTranslateState {
  jobId: string;
  projectId: string;
  engine: TranslationEngineId;
  done: number;
  total: number;
  failed: number;
  paused: boolean;
  /** Нажата «Остановить»: ждём, пока backend закончит начатые пачки. */
  stopping: boolean;
}

export interface AutoTranslateOutcome extends TranslationResult {
  /** Строк, которые попали в редактор (без тех, что человек успел заполнить сам). */
  applied: number;
  /** Сохранение в конце не удалось: правки остались несохранёнными. */
  saveError: unknown;
}

export const autoTranslateStore = createStore<AutoTranslateState | null>(null);

let running: Promise<AutoTranslateOutcome> | null = null;

function patch(jobId: string, update: Partial<AutoTranslateState>): void {
  autoTranslateStore.set((state) => (state?.jobId === jobId ? { ...state, ...update } : state));
}

/**
 * Перевести пустые строки редактора, а с `redo` — заново эти строки с непроверенным
 * машинным переводом (другим движком или моделью). `null` — переводить нечего. Ошибка вызова (нет
 * поддержки, неверные данные) пробрасывается; остановка из-за сервиса — итог `stopped`.
 */
export async function startAutoTranslate(params: {
  gameId: GameId;
  projectId: string;
  store: EditorStore;
  engine: TranslationEngineId;
  /** Модель: Ollama у локального ИИ, модель сервиса у облачной. */
  model?: string;
  /** Сервис облачной модели. */
  provider?: CloudProviderId;
  target: string;
  /** «Перевести заново»: ключи строк, чей машинный перевод заменить. */
  redo?: readonly string[];
  /**
   * Строки меню без кода перевода (`MenuPlace.noHandle`) тоже; нет — пропускаются: с их переводом
   * пак не виден в списке модов игры.
   */
  noHandle?: boolean;
}): Promise<AutoTranslateOutcome | null> {
  if (running !== null) return running;
  const redo = params.redo;
  const units =
    redo === undefined
      ? params.store
          .getUntranslated()
          .filter(
            (unit) =>
              params.noHandle === true || params.store.getRow(unit.key)?.menu?.noHandle !== true,
          )
      : params.store.getMachineUnits(redo);
  if (units.length === 0) return null;
  const jobId = crypto.randomUUID();
  params.store.clearFailed();
  autoTranslateStore.set({
    jobId,
    projectId: params.projectId,
    engine: params.engine,
    done: 0,
    total: units.length,
    failed: 0,
    paused: false,
    stopping: false,
  });
  let applied = 0;
  const stopUnits = subscribe('translation:units', (event) => {
    if (event.jobId !== jobId) return;
    applied += params.store.applyMachine(event.translated, { replace: redo !== undefined });
    params.store.setFailed(event.failed);
  });
  const stopProgress = subscribe('translation:progress', (event) => {
    if (event.jobId !== jobId) return;
    patch(jobId, {
      done: event.done,
      total: event.total,
      failed: event.failed,
      paused: event.paused,
    });
  });
  const task = (async (): Promise<AutoTranslateOutcome> => {
    try {
      const result = await call('translation:start', {
        jobId,
        gameId: params.gameId,
        engine: params.engine,
        ...(params.model === undefined ? {} : { model: params.model }),
        ...(params.provider === undefined ? {} : { provider: params.provider }),
        target: params.target,
        projectId: params.projectId,
        units,
        // Уже переведённое в проекте: похожие предложения переводятся так же. Заново —
        // без прежних машинных переводов этих строк, иначе память вернёт их же.
        memory: memoryFor(params.store, units, redo !== undefined),
      });
      let saveError: unknown = null;
      if (params.store.isDirty()) {
        try {
          await saveSession();
        } catch (error) {
          saveError = error;
        }
      }
      return { ...result, applied, saveError };
    } finally {
      stopUnits();
      stopProgress();
      autoTranslateStore.set((state) => (state?.jobId === jobId ? null : state));
      running = null;
    }
  })();
  running = task;
  return task;
}

function memoryFor(
  store: EditorStore,
  units: readonly { text: string }[],
  redo: boolean,
): ReturnType<EditorStore['getTranslated']> {
  const memory = store.getTranslated();
  if (!redo) return memory;
  const again = new Set(units.map((unit) => unit.text));
  return memory.filter((unit) => !(unit.machine && again.has(unit.text)));
}

export function pauseAutoTranslate(): Promise<unknown> {
  const state = autoTranslateStore.get();
  if (state === null || state.paused) return Promise.resolve();
  patch(state.jobId, { paused: true });
  return call('translation:pause', { jobId: state.jobId });
}

export function resumeAutoTranslate(): Promise<unknown> {
  const state = autoTranslateStore.get();
  if (state === null || !state.paused) return Promise.resolve();
  patch(state.jobId, { paused: false });
  return call('translation:resume', { jobId: state.jobId });
}

/** Остановить и дождаться конца задачи (и сохранения). */
export async function stopAutoTranslate(): Promise<void> {
  const state = autoTranslateStore.get();
  const task = running;
  if (state === null || task === null) return;
  patch(state.jobId, { stopping: true });
  await call('op:cancel', { opId: state.jobId }).catch(() => undefined);
  await task.catch(() => undefined);
}

/** «Перевести заново» у строки-черновика: панель авто-перевода открывается для этих строк. */
export const redoRequests = createStore<{ keys: readonly string[]; at: number } | null>(null);

export function requestRedo(keys: readonly string[]): void {
  redoRequests.set({ keys, at: Date.now() });
}

export function isAutoTranslating(): boolean {
  return autoTranslateStore.get() !== null;
}

export function useAutoTranslate(projectId: string): AutoTranslateState | null {
  return useStore(autoTranslateStore, (state) => (state?.projectId === projectId ? state : null));
}
