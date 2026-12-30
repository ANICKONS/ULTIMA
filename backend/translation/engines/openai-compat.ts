// Облачные модели и свой сервис: API в формате OpenAI, `POST {base}/chat/completions`.
// Строки идут пачками по 10 в JSON, ответ — JSON по схеме пачки (`response_format`), поэтому
// каждый перевод возвращается к своей строке по id, а не по порядку (docs/research/
// translation-audit.md §3).
//
// У сервисов свои особенности (документация, декабрь 2026):
// - OpenAI: `json_schema` строго; GPT-6 «размышляет» по умолчанию — `reasoning_effort: none`;
// - Gemini (совместимый API): `json_schema`; размышления у Gemini 3 и 4 не отключаются —
//   `reasoning_effort: low`;
// - DeepSeek: только `json_object`; размышления включены по умолчанию — `thinking: disabled`;
// - свой сервис (посредник, OpenRouter, LM Studio, Ollama `/v1`): `json_schema`, без
//   размышлений, температура по заходам — что модель за ним не примет, отпадёт по ответу.
// Сервис не принял формат ответа (400, 404, 422) — тот же запрос проще: схема → JSON → текст;
// не принял уровень размышлений или температуру — тот же запрос без них.
import type { CloudProviderId } from '@shared/cloud';
import type { Logger } from '../../core/log-types';
import { EngineError, type EngineItem, type TranslationEngine } from '../types';
import { languageName, localizerIntro, markupRules } from './prompt';

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

type JsonMode = 'schema' | 'object' | 'text';

interface Preset {
  json: JsonMode;
  /**
   * Как отключить или ослабить «размышления». Модель не приняла этот уровень — запрос
   * повторяется без него (Gemini 4 Hydrogen отказал в `minimal`, хотя по таблице документации
   * Google он равен `low`).
   */
  reasoning: Readonly<Record<string, unknown>>;
  /** Другие поля запроса сверх стандартных. */
  extra: Readonly<Record<string, unknown>>;
  /** Температура по заходам; `null` — не передавать (модели с размышлениями её не принимают). */
  temperatures: readonly (number | null)[];
  /** Запросов одновременно. */
  concurrency: number;
}

const PRESETS: Readonly<Record<CloudProviderId, Preset>> = {
  openai: {
    json: 'schema',
    reasoning: { reasoning_effort: 'none' },
    extra: {},
    temperatures: [null],
    concurrency: 4,
  },
  gemini: {
    json: 'schema',
    // `low` принимают все модели Gemini из таблицы документации (2.5, 3 Flash, 3.1 Flash-Lite, 4).
    reasoning: { reasoning_effort: 'low' },
    extra: {},
    temperatures: [null],
    concurrency: 2,
  },
  deepseek: {
    json: 'object',
    reasoning: { thinking: { type: 'disabled' } },
    extra: {},
    temperatures: [null],
    concurrency: 4,
  },
  // Свой сервис: чаще посредник с моделями разных компаний, реже сервер на этом компьютере.
  custom: {
    json: 'schema',
    reasoning: { reasoning_effort: 'none' },
    extra: {},
    temperatures: [0.2, 0.5, 0.8],
    concurrency: 2,
  },
};
/** Строк в пачке и символов: столько модель переводит за один ответ, не теряя строк. */
const MAX_ITEMS = 10;
const MAX_CHARS = 6000;
/** Повторов строки, не прошедшей проверку. */
const CONTENT_RETRIES = 2;
/** Модели с размышлениями отвечают долго: пачка — до 3 минут. */
const TIMEOUT_MS = 180_000;

const DOWNGRADE: Readonly<Record<JsonMode, JsonMode | null>> = {
  schema: 'object',
  object: 'text',
  text: null,
};

/** Подсказка пачки: правила — только для разметки, терминов и примеров, что в ней есть. */
export function systemPrompt(
  source: string,
  target: string,
  items: readonly EngineItem[],
  retry: boolean,
): string {
  const to = languageName(target);
  const terms = items.some((item) => (item.terms?.length ?? 0) > 0);
  const examples = items.some((item) => (item.examples?.length ?? 0) > 0);
  const references = items.some((item) => item.reference !== undefined);
  return [
    localizerIntro(source, target),
    `Input: JSON {"items":[{"id","text"${terms ? ',"terms"?' : ''}${examples ? ',"examples"?' : ''}${references ? ',"reference"?' : ''}}]}. Output: JSON {"items":[{"id","text"}]} — exactly one item per input id, "text" is the translation.`,
    'Rules:',
    ...markupRules(items.map((item) => item.text)),
    ...(terms
      ? [
          `- "terms" give official ${to} translations of game terms in their base form: use them and inflect them to fit the sentence.`,
        ]
      : []),
    ...(examples
      ? [
          '- "examples" are similar sentences already translated: reuse their terms and style, but translate the meaning of "text" itself. Where it differs from an example (another creature, name, number or action), follow "text"; never copy an example translation.',
        ]
      : []),
    ...(references
      ? [
          `- "reference" is an earlier ${to} translation of this item ("translation" was made for "source", an earlier version of "text"); it may be outdated or have lost its markup. Keep its wording, terms and style where they still match "text", translate what changed, and place every mark exactly as in "text".`,
        ]
      : []),
    '- Translate every item on its own; output only the JSON: no notes, quotes or the original text.',
    ...(retry
      ? [
          'Your previous answer for this text broke a rule: a lost or empty <gN> span, a lost icon, line break or value, or a missing term. Follow the rules exactly.',
        ]
      : []),
  ].join('\n');
}

function userMessage(items: readonly EngineItem[]): string {
  return JSON.stringify({
    items: items.map((item) => ({
      id: item.id,
      text: item.text,
      ...(item.terms === undefined || item.terms.length === 0
        ? {}
        : { terms: item.terms.map((term) => ({ source: term.source, translation: term.target })) }),
      ...(item.examples === undefined || item.examples.length === 0
        ? {}
        : {
            examples: item.examples.map((example) => ({
              source: example.source,
              translation: example.target,
            })),
          }),
      ...(item.reference === undefined
        ? {}
        : {
            reference: { source: item.reference.source, translation: item.reference.target },
          }),
    })),
  });
}

function schemaFor(ids: readonly string[]) {
  return {
    type: 'object',
    properties: {
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: { id: { type: 'string', enum: ids }, text: { type: 'string' } },
          required: ['id', 'text'],
          additionalProperties: false,
        },
      },
    },
    required: ['items'],
    additionalProperties: false,
  };
}

/** Ответ модели → перевод по id. Не JSON — пустая карта: сервис переспросит строки по одной. */
export function parseTranslations(content: string): Map<string, string> {
  const results = new Map<string, string>();
  let text = content.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  const fence = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(text);
  if (fence !== null) text = fence[1] ?? '';
  const start = text.search(/[[{]/);
  if (start === -1) return results;
  let data: unknown;
  try {
    data = JSON.parse(
      text.slice(start, Math.max(text.lastIndexOf('}'), text.lastIndexOf(']')) + 1),
    );
  } catch {
    return results;
  }
  const items: unknown = Array.isArray(data)
    ? data
    : typeof data === 'object' && data !== null
      ? ((data as { items?: unknown; translations?: unknown }).items ??
        (data as { translations?: unknown }).translations)
      : undefined;
  if (!Array.isArray(items)) return results;
  for (const item of items as unknown[]) {
    if (typeof item !== 'object' || item === null) continue;
    const { id, text: value, t, translation } = item as Record<string, unknown>;
    const translated = [value, t, translation].find((field) => typeof field === 'string');
    if ((typeof id === 'string' || typeof id === 'number') && typeof translated === 'string') {
      results.set(String(id), translated);
    }
  }
  return results;
}

/** Ошибка сервиса из тела ответа: `{"error":{"message","code"}}` (или массив у Gemini). */
async function readError(response: Response): Promise<{ message: string; code: string }> {
  let raw = '';
  try {
    raw = await response.text();
  } catch {
    // тела нет — остаётся код ответа
  }
  try {
    const body = JSON.parse(raw) as unknown;
    const first = Array.isArray(body) ? (body[0] as unknown) : body;
    const error = (first as { error?: { message?: unknown; code?: unknown } } | null)?.error;
    return {
      message: typeof error?.message === 'string' ? error.message : raw.slice(0, 300),
      code:
        typeof error?.code === 'string' || typeof error?.code === 'number'
          ? String(error.code)
          : '',
    };
  } catch {
    return { message: raw.slice(0, 300), code: '' };
  }
}

function retryAfter(response: Response): number | null {
  const header = response.headers.get('retry-after');
  if (header === null) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const at = Date.parse(header);
  return Number.isNaN(at) ? null : Math.max(0, at - Date.now());
}

/** «Please retry in 22.8s» или «in 1m5s», «in 8h32m28s» в тексте ошибки Gemini → миллисекунды. */
function retryIn(message: string): number | null {
  const match = /retry in (?:(\d+)h)?(?:(\d+)m(?!s))?(?:(\d+(?:\.\d+)?)s)?/i.exec(message);
  if (match === null || match[0].length <= 'retry in '.length) return null;
  const [, hours = '0', minutes = '0', seconds = '0'] = match;
  return Math.ceil((Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds)) * 1000);
}

const QUOTA = /quota|billing|balance|credit|insufficient|payment|exceeded your current/i;
const KEY = /api[ _-]?key|unauthori[sz]ed|authenticat|invalid.*token/i;
const REASONING = /thinking|reasoning/i;
const FORMAT = /response_format|json_schema|json_object|structured|schema|no endpoints|parameter/i;

/** Заголовки запроса к сервису: ключ — только в Authorization. */
export function authHeaders(key: string | null): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    ...(key === null || key === '' ? {} : { Authorization: `Bearer ${key}` }),
  };
}

export function createOpenAiCompatEngine(options: {
  fetch: Fetch;
  provider: CloudProviderId;
  /** Адрес API без `/chat/completions`. */
  baseUrl: string;
  key: string | null;
  model: string;
  log?: Logger;
}): TranslationEngine {
  const preset = PRESETS[options.provider];
  const url = `${options.baseUrl.replace(/\/+$/, '')}/chat/completions`;
  // Формат ответа и уровень размышлений, которые сервис принял: упрощаются один раз на задачу.
  let json: JsonMode = preset.json;
  let reasoning = Object.keys(preset.reasoning).length > 0;
  let temperatures = preset.temperatures.some((value) => value !== null);

  async function send(
    items: readonly EngineItem[],
    source: string,
    target: string,
    signal: AbortSignal,
    attempt: number,
  ): Promise<Map<string, string | null>> {
    const temperature = temperatures
      ? preset.temperatures[Math.min(attempt, preset.temperatures.length - 1)]
      : null;
    const body = {
      model: options.model,
      messages: [
        { role: 'system', content: systemPrompt(source, target, items, attempt > 0) },
        { role: 'user', content: userMessage(items) },
      ],
      ...(json === 'schema'
        ? {
            response_format: {
              type: 'json_schema',
              json_schema: {
                name: 'translations',
                strict: true,
                schema: schemaFor(items.map((item) => item.id)),
              },
            },
          }
        : json === 'object'
          ? { response_format: { type: 'json_object' } }
          : {}),
      ...(temperature === null || temperature === undefined ? {} : { temperature }),
      ...(reasoning ? preset.reasoning : {}),
      ...preset.extra,
      stream: false,
    };
    let response: Response;
    try {
      response = await options.fetch(url, {
        method: 'POST',
        headers: authHeaders(options.key),
        body: JSON.stringify(body),
        signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
      });
    } catch (error) {
      if (signal.aborted) throw error;
      throw new EngineError('Service is unreachable', 'network', true, null, { cause: error });
    }

    if (!response.ok) {
      const { message, code } = await readError(response);
      const status = response.status;
      if (status === 401 || status === 403) {
        if (/location|region|country|territor/i.test(message)) {
          throw new EngineError(message, 'rejected', false);
        }
        throw new EngineError(message, 'auth', false);
      }
      if (status === 402) throw new EngineError(message, 'quota', false);
      if (status === 429) {
        // Бесплатный уровень Gemini отвечает «You exceeded your current quota… per minute…
        // Please retry in 22.8s» — это предел запросов в минуту, а не деньги: ждём и повторяем.
        const wait = retryAfter(response) ?? retryIn(message);
        const perMinute = wait !== null || /per minute|rate limit/i.test(message);
        // Ждать часы перевод не будет: дневной предел — как кончившиеся средства.
        const hours = wait !== null && wait > 10 * 60_000;
        if (code === 'insufficient_quota' || hours || /per day|daily/i.test(message)) {
          throw new EngineError(message, 'quota', false);
        }
        if (!perMinute && QUOTA.test(message)) throw new EngineError(message, 'quota', false);
        throw new EngineError(message, 'rate-limit', true, wait);
      }
      if (status >= 500) throw new EngineError(message, 'network', true, retryAfter(response));
      if (status === 400 || status === 404 || status === 422) {
        if (KEY.test(message)) throw new EngineError(message, 'auth', false);
        // Модели с размышлениями (o-серия, GPT-5 за посредником) принимают только температуру
        // по умолчанию.
        if (temperatures && /temperature/i.test(message)) {
          options.log?.warn('cloud: temperature is not accepted, trying without it', {
            provider: options.provider,
            message,
          });
          temperatures = false;
          return send(items, source, target, signal, attempt);
        }
        if (reasoning && REASONING.test(message)) {
          options.log?.warn('cloud: reasoning level is not accepted, trying without it', {
            provider: options.provider,
            message,
          });
          reasoning = false;
          return send(items, source, target, signal, attempt);
        }
        const simpler = DOWNGRADE[json];
        if (simpler !== null && (FORMAT.test(message) || status === 422)) {
          options.log?.warn('cloud: response format is not accepted, trying simpler', {
            provider: options.provider,
            from: json,
            to: simpler,
            message,
          });
          json = simpler;
          return send(items, source, target, signal, attempt);
        }
      }
      throw new EngineError(message || `Service answered ${status}`, 'rejected', false);
    }

    let content: unknown;
    let usage: unknown;
    try {
      const data = (await response.json()) as {
        choices?: { message?: { content?: unknown }; finish_reason?: unknown }[];
        usage?: unknown;
      };
      content = data.choices?.[0]?.message?.content;
      usage = data.usage;
    } catch (error) {
      if (signal.aborted) throw error;
      throw new EngineError('Unexpected service response', 'bad-response', true, null, {
        cause: error,
      });
    }
    options.log?.debug('cloud: batch', { provider: options.provider, items: items.length, usage });
    const parsed = typeof content === 'string' ? parseTranslations(content) : new Map();
    const results = new Map<string, string | null>();
    for (const item of items) results.set(item.id, parsed.get(item.id) ?? null);
    return results;
  }

  return {
    id: 'cloud',
    limits: {
      maxItems: MAX_ITEMS,
      maxChars: MAX_CHARS,
      concurrency: preset.concurrency,
      contentRetries: CONTENT_RETRIES,
      examples: true,
      terms: true,
    },
    translate: ({ items, source, target, signal, attempt }) =>
      send(items, source, target, signal, attempt ?? 0),
  };
}
