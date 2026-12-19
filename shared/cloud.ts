// Облачные модели (этап 7, шаг 2): сервисы с API в формате OpenAI (`/chat/completions`) по
// ключу пользователя. Ключ хранится только в main-процессе, зашифрованным (safeStorage);
// frontend видит лишь, есть ли он, и последние 4 знака.
//
// Модели у сервисов меняются каждые месяц-два, поэтому каталога нет: список приходит от самого
// сервиса (`GET /models`), а здесь — только модель, которую советуем по умолчанию (проверено
// по документации сервисов, декабрь 2026).
//
// «Свой сервис» (`custom`) — любой сервис с API OpenAI по адресу и ключу, которые он выдал
// (посредники, OpenRouter, свой сервер). Отдельные OpenRouter и LM Studio убраны (декабрь 2026).
import { z } from 'zod';

export const CloudProviderIdSchema = z.enum(['openai', 'gemini', 'deepseek', 'custom']);
export type CloudProviderId = z.infer<typeof CloudProviderIdSchema>;

export interface CloudProvider {
  readonly id: CloudProviderId;
  readonly name: string;
  /** Адрес API без `/chat/completions`. У своего сервиса — из настроек. */
  readonly baseUrl: string;
  /** Без ключа не работает (у своего сервиса ключ необязателен: сервер на этом компьютере). */
  readonly keyRequired: boolean;
  /** Где взять ключ (открывается в браузере; хост — в списке разрешённых). */
  readonly keyUrl: string | null;
  /** Модель по умолчанию; пусто — выбрать из списка сервиса. */
  readonly defaultModel: string;
}

export const CLOUD_PROVIDERS: readonly CloudProvider[] = [
  {
    id: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    keyRequired: true,
    keyUrl: 'https://platform.openai.com/api-keys',
    // Самая экономная модель GPT-6 для больших объёмов ($0.10 / $0.50 за 1 млн токенов).
    defaultModel: 'gpt-6-luna',
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    keyRequired: true,
    keyUrl: 'https://aistudio.google.com/app/apikey',
    defaultModel: 'gemini-4-hydrogen',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com',
    keyRequired: true,
    keyUrl: 'https://platform.deepseek.com/api_keys',
    defaultModel: 'deepseek-flash',
  },
  {
    id: 'custom',
    // Подпись в интерфейсе — из локали («Свой сервис»).
    name: 'Custom',
    baseUrl: '',
    keyRequired: false,
    keyUrl: null,
    defaultModel: '',
  },
];

export function cloudProvider(id: CloudProviderId): CloudProvider {
  return (
    CLOUD_PROVIDERS.find((provider) => provider.id === id) ?? (CLOUD_PROVIDERS[0] as CloudProvider)
  );
}

/** Модель сервиса для перевода: выбранная в настройках или по умолчанию; пусто — не выбрана. */
export function cloudModel(
  models: Readonly<Record<CloudProviderId, string>>,
  provider: CloudProviderId,
): string {
  const chosen = models[provider].trim();
  return chosen === '' ? cloudProvider(provider).defaultModel : chosen;
}

/**
 * Адрес своего сервиса, как его вставили: без пробелов, `/` в конце и лишнего хвоста
 * (`…/v1/chat/completions` или `…/v1/models` → `…/v1`).
 */
export function normalizeCustomUrl(value: string): string {
  return value
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/(?:chat\/completions|completions|models)$/i, '')
    .replace(/\/+$/, '');
}

/**
 * Адрес своего сервиса: https куда угодно, http — только на этот компьютер (LM Studio, Ollama):
 * ключ не уйдёт по сети открытым текстом. Без логина в адресе, без query и фрагмента.
 */
export function isAllowedCustomUrl(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  if (url.username !== '' || url.password !== '' || url.search !== '' || url.hash !== '') {
    return false;
  }
  if (url.protocol === 'https:') return true;
  const host = url.hostname.toLowerCase();
  return (
    url.protocol === 'http:' && (host === 'localhost' || host === '127.0.0.1' || host === '[::1]')
  );
}

/** Ключ API: без пробелов и переносов, разумной длины. */
export const CloudKeySchema = z
  .string()
  .trim()
  .min(8)
  .max(512)
  .regex(/^[\x21-\x7e]+$/, 'No spaces or control characters');

export const CloudProviderStatusSchema = z.strictObject({
  id: CloudProviderIdSchema,
  hasKey: z.boolean(),
  /** Последние 4 знака сохранённого ключа (подсказка, какой ключ сохранён). */
  hint: z.string().max(4).nullable(),
});
export type CloudProviderStatus = z.infer<typeof CloudProviderStatusSchema>;

export const CloudStatusSchema = z.strictObject({
  /** Шифрование ключей доступно (на Windows — всегда, DPAPI). Нет — ключ не сохраняется. */
  encryption: z.boolean(),
  providers: z.array(CloudProviderStatusSchema),
});
export type CloudStatus = z.infer<typeof CloudStatusSchema>;
