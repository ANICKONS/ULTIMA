// Облачные модели во frontend: есть ли ключ у каждого сервиса и списки моделей. Сами ключи
// сюда не приходят: поле ввода отправляет ключ в main и сразу очищается.
import {
  cloudModel,
  cloudProvider,
  isAllowedCustomUrl,
  type CloudProviderId,
  type CloudStatus,
} from '@shared/cloud';
import type { Settings } from '@shared/settings';
import { call, IpcError } from '../../platform/ipc';
import { createStore, useStore } from '../../shared/store';

interface CloudState {
  status: CloudStatus | null;
  /** Модели сервиса, которые он вернул в этом сеансе. */
  models: Partial<Record<CloudProviderId, readonly string[]>>;
  /** Идёт загрузка списка моделей. */
  loading: Partial<Record<CloudProviderId, boolean>>;
  /**
   * Почему список не загрузился (`auth`, `no-list`, `no-url` или код ошибки): сам он больше не
   * грузится, пока не сменится ключ или адрес или его не обновят кнопкой.
   */
  failed: Partial<Record<CloudProviderId, string>>;
}

export const cloudStore = createStore<CloudState>({
  status: null,
  models: {},
  loading: {},
  failed: {},
});

const patch = (update: (state: CloudState) => Partial<CloudState>) =>
  cloudStore.set((state) => ({ ...state, ...update(state) }));

export async function refreshCloud(): Promise<CloudStatus> {
  const status = await call('cloud:status', {});
  patch(() => ({ status }));
  return status;
}

export async function saveCloudKey(provider: CloudProviderId, key: string | null): Promise<void> {
  const status = await call('cloud:setKey', { provider, key });
  // Ключ сменился — прежний список моделей мог быть для другого аккаунта.
  patch((state) => ({ status, ...forget(state, provider) }));
}

/** Адрес своего сервиса сменился: список моделей — заново. */
export function forgetCloudModels(provider: CloudProviderId): void {
  patch((state) => forget(state, provider));
}

function forget(state: CloudState, provider: CloudProviderId): Partial<CloudState> {
  return {
    models: { ...state.models, [provider]: undefined },
    failed: { ...state.failed, [provider]: undefined },
  };
}

const inflight = new Map<CloudProviderId, Promise<readonly string[]>>();

/** Список моделей сервиса — заодно проверка ключа. Ошибка пробрасывается (тост у вызывающего). */
export function loadCloudModels(provider: CloudProviderId): Promise<readonly string[]> {
  const running = inflight.get(provider);
  if (running !== undefined) return running;
  patch((state) => ({ loading: { ...state.loading, [provider]: true } }));
  const task = call('cloud:models', { provider })
    .then(({ models }) => {
      patch((state) => ({
        models: { ...state.models, [provider]: models },
        failed: { ...state.failed, [provider]: undefined },
      }));
      return models;
    })
    .catch((error: unknown) => {
      const reason = !(error instanceof IpcError)
        ? 'unknown'
        : typeof error.details?.reason === 'string'
          ? error.details.reason
          : error.code;
      patch((state) => ({
        models: { ...state.models, [provider]: undefined },
        failed: { ...state.failed, [provider]: reason },
      }));
      throw error;
    })
    .finally(() => {
      inflight.delete(provider);
      patch((state) => ({ loading: { ...state.loading, [provider]: false } }));
    });
  inflight.set(provider, task);
  return task;
}

export function useCloud<T>(select: (state: CloudState) => T): T {
  return useStore(cloudStore, select);
}

export type CloudReadiness =
  | { state: 'checking' }
  | { state: 'no-url'; provider: CloudProviderId }
  | { state: 'no-key'; provider: CloudProviderId }
  | { state: 'no-model'; provider: CloudProviderId }
  | { state: 'ready'; provider: CloudProviderId; model: string };

/** Готова ли облачная модель к переводу: выбранный сервис, адрес, ключ (если нужен) и модель. */
export function cloudReadiness(status: CloudStatus | null, settings: Settings): CloudReadiness {
  if (status === null) return { state: 'checking' };
  const { provider, models, customUrl } = settings.translation.cloud;
  if (provider === 'custom' && !isAllowedCustomUrl(customUrl)) return { state: 'no-url', provider };
  const hasKey = status.providers.find((item) => item.id === provider)?.hasKey === true;
  if (cloudProvider(provider).keyRequired && !hasKey) return { state: 'no-key', provider };
  const model = cloudModel(models, provider);
  if (model === '') return { state: 'no-model', provider };
  return { state: 'ready', provider, model };
}
