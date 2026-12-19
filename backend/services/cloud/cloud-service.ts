// Облачные модели (этап 7, шаг 2): ключи сервисов, список моделей и движок перевода. Ключ
// живёт только здесь, в main: из хранилища секретов — прямо в заголовок запроса к сервису.
// Адрес своего сервиса берётся из настроек (https или http на этот компьютер).
import {
  cloudProvider,
  isAllowedCustomUrl,
  type CloudProviderId,
  type CloudStatus,
  CLOUD_PROVIDERS,
} from '@shared/cloud';
import { LEGACY_OPENROUTER_URL } from '@shared/settings';
import { AppError } from '../../core/errors';
import type { Logger } from '../../core/log-types';
import {
  authHeaders,
  createOpenAiCompatEngine,
  type Fetch,
} from '../../translation/engines/openai-compat';
import type { TranslationEngine } from '../../translation/types';
import type { SecretStore } from '../secrets/secret-store';
import type { SettingsStore } from '../settings/settings-store';

export interface CloudService {
  status(): Promise<CloudStatus>;
  /** `null` — удалить ключ. */
  setKey(provider: CloudProviderId, key: string | null): Promise<CloudStatus>;
  /** Модели сервиса (`GET /models`): заодно проверка ключа и адреса. */
  models(provider: CloudProviderId): Promise<string[]>;
  /** Движок перевода. Нет ключа (`no-key`) или модели (`no-model`) — VALIDATION. */
  engine(provider: CloudProviderId, model: string): Promise<TranslationEngine>;
}

const MODELS_TIMEOUT_MS = 20_000;
const MAX_MODELS = 2000;
/** Модели не для текста: эмбеддинги, речь, картинки, видео, модерация. Можно ввести и их. */
const NOT_TEXT =
  /embed|tts|whisper|transcri|speech|audio|realtime|dall-e|image|banana|imagen|veo|sora|video|moderation|computer-use|live/i;

const secretName = (provider: CloudProviderId): string => `cloud:${provider}`;
const LEGACY_OPENROUTER_SECRET = 'cloud:openrouter';

export function createCloudService(options: {
  secrets: SecretStore;
  settings: Pick<SettingsStore, 'get'>;
  fetch: Fetch;
  log: Logger;
}): CloudService {
  const { secrets, log } = options;

  function baseUrl(provider: CloudProviderId): string {
    if (provider !== 'custom') return cloudProvider(provider).baseUrl;
    const url = options.settings.get().translation.cloud.customUrl;
    if (url === '') {
      throw new AppError('VALIDATION', 'Service address is not set', { reason: 'no-url' });
    }
    if (!isAllowedCustomUrl(url)) {
      throw new AppError('VALIDATION', 'Server address is not allowed', { reason: 'bad-url' });
    }
    return url.replace(/\/+$/, '');
  }

  // Ключ OpenRouter, пока он был отдельным сервисом (сборки 2.0 до выпуска), переходит в «Свой
  // сервис», если тот без ключа и с адресом OpenRouter (так переносит настройки upgradeSettings).
  let legacy: Promise<void> | null = null;
  function upgrade(): Promise<void> {
    legacy ??= moveOpenRouterKey().catch((error: unknown) => {
      log.warn('cloud: OpenRouter key was not moved', { error: String(error) });
    });
    return legacy;
  }
  async function moveOpenRouterKey(): Promise<void> {
    const key = await secrets.get(LEGACY_OPENROUTER_SECRET);
    if (key === null) return;
    const url = options.settings.get().translation.cloud.customUrl;
    if (!url.startsWith(LEGACY_OPENROUTER_URL)) return;
    if ((await secrets.get(secretName('custom'))) !== null) return;
    await secrets.set(secretName('custom'), key);
    await secrets.set(LEGACY_OPENROUTER_SECRET, null);
    log.info('cloud: OpenRouter key moved to the custom service');
  }

  async function keyOf(provider: CloudProviderId): Promise<string | null> {
    await upgrade();
    const key = await secrets.get(secretName(provider));
    if (key === null && cloudProvider(provider).keyRequired) {
      throw new AppError('VALIDATION', 'API key is not set', { reason: 'no-key', provider });
    }
    return key;
  }

  async function status(): Promise<CloudStatus> {
    await upgrade();
    const providers = await Promise.all(
      CLOUD_PROVIDERS.map(async (provider) => {
        const saved = await secrets.describe(secretName(provider.id));
        return { id: provider.id, hasKey: saved !== null, hint: saved?.hint ?? null };
      }),
    );
    return { encryption: await secrets.available(), providers };
  }

  return {
    status,

    async setKey(provider, key) {
      await upgrade();
      await secrets.set(secretName(provider), key);
      log.info('cloud: key', { provider, saved: key !== null });
      return status();
    },

    async models(provider) {
      const key = await keyOf(provider);
      const url = `${baseUrl(provider)}/models`;
      let response: Response;
      try {
        response = await options.fetch(url, {
          method: 'GET',
          headers: authHeaders(key),
          signal: AbortSignal.timeout(MODELS_TIMEOUT_MS),
        });
      } catch (error) {
        throw new AppError('NETWORK', 'Service is unreachable', { provider }, { cause: error });
      }
      if (response.status === 401 || response.status === 403) {
        throw new AppError('FORBIDDEN', 'API key was not accepted', { reason: 'auth', provider });
      }
      if (response.status === 429) {
        throw new AppError('RATE_LIMITED', 'Service limits requests', { provider });
      }
      if (response.status >= 500) {
        throw new AppError('NETWORK', `Service answered ${response.status}`, { provider });
      }
      if (!response.ok) {
        // Ключ Gemini, который не подошёл, — 400 с «API key not valid».
        const text = await response.text().catch(() => '');
        if (/api[ _-]?key/i.test(text)) {
          throw new AppError('FORBIDDEN', 'API key was not accepted', { reason: 'auth', provider });
        }
        throw new AppError('NOT_FOUND', `Service answered ${response.status}`, {
          reason: 'no-list',
          provider,
        });
      }
      let data: unknown;
      try {
        data = await response.json();
      } catch (error) {
        throw new AppError(
          'NOT_FOUND',
          'Service returned no model list',
          {
            reason: 'no-list',
            provider,
          },
          { cause: error },
        );
      }
      const list = (data as { data?: unknown; models?: unknown } | null)?.data;
      const ids = (Array.isArray(list) ? list : [])
        .map((item: unknown) => (item as { id?: unknown } | null)?.id)
        .filter((id): id is string => typeof id === 'string' && id !== '')
        // Gemini отдаёт `models/gemini-…`, а запросы принимает и без префикса.
        .map((id) => id.replace(/^models\//, ''))
        .filter((id) => !NOT_TEXT.test(id));
      return [...new Set(ids)].sort((a, b) => a.localeCompare(b, 'en')).slice(0, MAX_MODELS);
    },

    async engine(provider, model) {
      const name = model.trim();
      if (name === '') {
        throw new AppError('VALIDATION', 'Cloud model is not chosen', {
          reason: 'no-model',
          provider,
        });
      }
      const key = await keyOf(provider);
      return createOpenAiCompatEngine({
        fetch: options.fetch,
        provider,
        baseUrl: baseUrl(provider),
        key,
        model: name,
        log,
      });
    },
  };
}
