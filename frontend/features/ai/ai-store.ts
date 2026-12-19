// Локальный ИИ во frontend: состояние Ollama и моделей, запуск, установка, удаление и скачивание.
// Одно хранилище на приложение: настройки «Локальный ИИ» и панель авто-перевода видят
// одно и то же, а скачивание модели не теряется при закрытии настроек.
import { findCatalogModel, LOCAL_MODELS, type AiStatus } from '@shared/ai';
import { call, subscribe } from '../../platform/ipc';
import { createStore, useStore } from '../../shared/store';
import { progressActivity, withActivity } from '../activity/activity-store';

export interface AiProgress {
  opId: string;
  phase: string | null;
  done: number;
  total: number;
}

interface AiState {
  status: AiStatus | null;
  /** Идёт проверка (первая загрузка или «Обновить»). */
  checking: boolean;
  starting: boolean;
  installing: AiProgress | null;
  uninstalling: boolean;
  /** Скачивание по id модели каталога. */
  pulls: Readonly<Record<string, AiProgress>>;
}

export const aiStore = createStore<AiState>({
  status: null,
  checking: false,
  starting: false,
  installing: null,
  uninstalling: false,
  pulls: {},
});

const patch = (update: Partial<AiState> | ((state: AiState) => Partial<AiState>)) =>
  aiStore.set((state) => ({
    ...state,
    ...(typeof update === 'function' ? update(state) : update),
  }));

const listeners = new Map<string, (progress: AiProgress) => void>();
let subscribed = false;
function track(opId: string, update: (progress: AiProgress) => void): () => void {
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

export async function refreshAi(): Promise<AiStatus> {
  patch({ checking: true });
  try {
    const status = await call('ai:status', {});
    patch({ status });
    return status;
  } finally {
    patch({ checking: false });
  }
}

export async function startAi(): Promise<AiStatus> {
  patch({ starting: true });
  try {
    const status = await call('ai:start', {});
    patch({ status });
    return status;
  } finally {
    patch({ starting: false });
  }
}

export async function installAi(): Promise<AiStatus> {
  const opId = crypto.randomUUID();
  patch({ installing: { opId, phase: null, done: 0, total: 0 } });
  const stop = track(opId, (progress) => {
    patch({ installing: progress });
    progressActivity(opId, progress.phase ?? '', progress.done, progress.total);
  });
  try {
    // Ушли из настроек — установку видно панелькой в углу.
    const status = await withActivity(opId, { kind: 'ollama' }, () => call('ai:install', { opId }));
    patch({ status });
    return status;
  } finally {
    stop();
    patch({ installing: null });
  }
}

/** Удалить Ollama, которую поставила ULTIMA; `models` — вместе со всеми скачанными моделями. */
export async function uninstallAi(models: boolean): Promise<AiStatus> {
  patch({ uninstalling: true });
  try {
    const status = await call('ai:uninstall', { models });
    patch({ status });
    return status;
  } finally {
    patch({ uninstalling: false });
  }
}

export async function pullModel(modelId: string): Promise<AiStatus> {
  const opId = crypto.randomUUID();
  const set = (progress: AiProgress | undefined) =>
    patch((state) => {
      const pulls = { ...state.pulls };
      if (progress === undefined) delete pulls[modelId];
      else pulls[modelId] = progress;
      return { pulls };
    });
  set({ opId, phase: null, done: 0, total: 0 });
  const stop = track(opId, (progress) => {
    set(progress);
    progressActivity(opId, progress.phase ?? '', progress.done, progress.total);
  });
  try {
    const status = await withActivity(opId, { kind: 'model', modelId }, () =>
      call('ai:pull', { opId, modelId }),
    );
    patch({ status });
    return status;
  } finally {
    stop();
    set(undefined);
  }
}

export async function cancelPull(modelId: string): Promise<void> {
  const progress = aiStore.get().pulls[modelId];
  if (progress !== undefined) await call('op:cancel', { opId: progress.opId });
}

export async function removeModel(name: string): Promise<AiStatus> {
  const status = await call('ai:remove', { name });
  patch({ status });
  return status;
}

export function useAi<T>(select: (state: AiState) => T): T {
  return useStore(aiStore, select);
}

/**
 * Модель для перевода: выбранная в настройках, если она скачана; иначе первая скачанная из
 * каталога, затем любая скачанная. `null` — моделей нет.
 */
export function chooseModel(status: AiStatus | null, preferred: string | null): string | null {
  if (status === null || status.installed.length === 0) return null;
  const names = status.installed.map((item) => item.name);
  if (preferred !== null && names.includes(preferred)) return preferred;
  const catalog = LOCAL_MODELS.find((model) => names.includes(model.ollama));
  return catalog?.ollama ?? names[0] ?? null;
}

/**
 * Готовность локального ИИ для авто-перевода. Ollama установлена, но не запущена — перевод
 * её запустит сам, если модель уже выбрана в настройках (список моделей без сервера не узнать).
 */
export function localReadiness(
  status: AiStatus | null,
  preferred: string | null,
): { state: 'checking' | 'missing' | 'stopped' | 'no-model' | 'ready'; model: string | null } {
  if (status === null) return { state: 'checking', model: null };
  if (status.server === 'missing') return { state: 'missing', model: null };
  if (status.server === 'stopped') {
    return preferred === null
      ? { state: 'stopped', model: null }
      : { state: 'ready', model: preferred };
  }
  const model = chooseModel(status, preferred);
  return { state: model === null ? 'no-model' : 'ready', model };
}

/** Имя модели для людей: из каталога или имя Ollama без префикса реестра. */
export function modelLabel(name: string): string {
  return findCatalogModel(name)?.name ?? name.replace(/^hf\.co\//, '');
}
