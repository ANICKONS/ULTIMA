// Словарь игры во frontend: состояние официального словаря, сборка с прогрессом и правки
// своих терминов. Счётчик `version` растёт после каждой правки: списки в хабе и панель
// редактора перечитывают термины.
import type { DictionaryStatus, UserTerm, UserTermInput } from '@shared/dictionary';
import type { GameId } from '@shared/games';
import { call, subscribe } from '../../platform/ipc';
import { createStore, useStore } from '../../shared/store';

/** Языки, для которых словарь собирается из официальных данных игры (решение владельца). */
export const DICTIONARY_LANGUAGE = 'ru';

interface BuildProgress {
  opId: string;
  done: number;
  total: number;
}

interface DictionaryState {
  status: Readonly<Record<string, DictionaryStatus>>;
  building: Readonly<Record<string, BuildProgress>>;
  version: number;
}

const store = createStore<DictionaryState>({ status: {}, building: {}, version: 0 });
const keyOf = (gameId: GameId, language: string) => `${gameId}:${language}`;

const patch = (update: (state: DictionaryState) => Partial<DictionaryState>) =>
  store.set((state) => ({ ...state, ...update(state) }));

const progressListeners = new Map<string, (event: { done: number; total: number }) => void>();
let subscribed = false;
function trackProgress(opId: string, listener: (event: { done: number; total: number }) => void) {
  if (!subscribed) {
    subscribed = true;
    subscribe('op:progress', (event) => progressListeners.get(event.opId)?.(event));
  }
  progressListeners.set(opId, listener);
  return () => progressListeners.delete(opId);
}

function setStatus(gameId: GameId, language: string, status: DictionaryStatus): DictionaryStatus {
  patch((state) => ({ status: { ...state.status, [keyOf(gameId, language)]: status } }));
  return status;
}

export async function refreshDictionary(
  gameId: GameId,
  language: string,
): Promise<DictionaryStatus> {
  return setStatus(gameId, language, await call('dictionary:status', { gameId, language }));
}

export async function buildDictionary(gameId: GameId, language: string): Promise<DictionaryStatus> {
  const key = keyOf(gameId, language);
  const opId = crypto.randomUUID();
  const set = (progress: BuildProgress | undefined) =>
    patch((state) => {
      const building = { ...state.building };
      if (progress === undefined) delete building[key];
      else building[key] = progress;
      return { building };
    });
  set({ opId, done: 0, total: 0 });
  const stop = trackProgress(opId, (event) => set({ opId, done: event.done, total: event.total }));
  try {
    const status = await call('dictionary:build', { gameId, language, opId });
    patch((state) => ({ version: state.version + 1 }));
    return setStatus(gameId, language, status);
  } finally {
    stop();
    set(undefined);
  }
}

export async function saveTerm(
  gameId: GameId,
  language: string,
  term: UserTermInput,
): Promise<UserTerm> {
  const saved = await call('dictionary:save', { gameId, language, term });
  patch((state) => ({ version: state.version + 1 }));
  void refreshDictionary(gameId, language).catch(() => undefined);
  return saved;
}

export async function removeTerm(gameId: GameId, language: string, id: string): Promise<void> {
  await call('dictionary:delete', { gameId, language, id });
  patch((state) => ({ version: state.version + 1 }));
  void refreshDictionary(gameId, language).catch(() => undefined);
}

/** Сохранить словарь в файл, чтобы поделиться им (диалог сохранения). */
export function exportDictionary(gameId: GameId, language: string) {
  return call('dictionary:export', { gameId, language });
}

/** Импорт словаря из файла (диалог открытия): списки и состояние обновляются сами. */
export async function importDictionary(gameId: GameId, language: string) {
  const result = await call('dictionary:import', { gameId, language });
  setStatus(gameId, language, result.status);
  patch((state) => ({ version: state.version + 1 }));
  return result;
}

/** Состояние словаря вне React (уроки); `null` — ещё не спрашивали. */
export function dictionaryStatusOf(gameId: GameId, language: string): DictionaryStatus | null {
  return store.get().status[keyOf(gameId, language)] ?? null;
}

export function useDictionaryStatus(gameId: GameId, language: string): DictionaryStatus | null {
  return useStore(store, (state) => state.status[keyOf(gameId, language)] ?? null);
}

export function useDictionaryBuild(gameId: GameId, language: string): BuildProgress | null {
  return useStore(store, (state) => state.building[keyOf(gameId, language)] ?? null);
}

/** Растёт после каждой правки словаря. */
export function useDictionaryVersion(): number {
  return useStore(store, (state) => state.version);
}
