import { describe, expect, it } from 'vitest';
import type { CloudProviderId } from '@shared/cloud';
import { createMemoryLogger } from '../../../tests/helpers/temp';
import { tagGrammar } from '../markup';
import { createPauseGate, runTranslationJob, type JobUnitsEvent } from '../service';
import { EngineError, type EngineItem } from '../types';
import { createOpenAiCompatEngine, parseTranslations, type Fetch } from './openai-compat';

interface Sent {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

/** Сервис, который отвечает `answer` на каждый запрос и запоминает запросы. */
function service(answer: (body: Record<string, unknown>, call: number) => Response) {
  const sent: Sent[] = [];
  const fetch: Fetch = (url, init) => {
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    sent.push({ url, headers: init.headers as Record<string, string>, body });
    return Promise.resolve(answer(body, sent.length));
  };
  return { fetch, sent };
}

const json = (status: number, value: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });

/** Ответ как у OpenAI: перевод каждой строки — «[ru] текст». */
function echo(body: Record<string, unknown>): Response {
  const messages = body.messages as { role: string; content: string }[];
  const input = JSON.parse(messages[1]?.content ?? '{}') as {
    items: { id: string; text: string }[];
  };
  return json(200, {
    choices: [
      {
        message: {
          content: JSON.stringify({
            items: input.items.map((item) => ({ id: item.id, text: `[ru] ${item.text}` })),
          }),
        },
      },
    ],
  });
}

const items: EngineItem[] = [
  {
    id: '0',
    text: 'Gain <g1>Advantage</g1>.',
    terms: [{ source: 'Advantage', target: 'преимущество' }],
  },
  { id: '1', text: 'Reckless Attack' },
];

function engine(
  fetch: Fetch,
  provider: CloudProviderId = 'openai',
  key: string | null = 'sk-test-key',
) {
  return createOpenAiCompatEngine({
    fetch,
    provider,
    baseUrl: 'https://api.example.com/v1/',
    key,
    model: 'model-x',
  });
}

const translate = (fetch: Fetch, provider?: CloudProviderId, attempt = 0) =>
  engine(fetch, provider).translate({
    items,
    source: 'en',
    target: 'ru',
    signal: new AbortController().signal,
    attempt,
  });

describe('облачная модель (API OpenAI)', () => {
  it('пачка уходит JSON со схемой по id, ключ — в Authorization, перевод — по id', async () => {
    const { fetch, sent } = service(echo);
    const result = await translate(fetch);
    expect(result.get('0')).toBe('[ru] Gain <g1>Advantage</g1>.');
    expect(result.get('1')).toBe('[ru] Reckless Attack');
    const [request] = sent;
    expect(request?.url).toBe('https://api.example.com/v1/chat/completions');
    expect(request?.headers.Authorization).toBe('Bearer sk-test-key');
    expect(request?.body).toMatchObject({
      model: 'model-x',
      reasoning_effort: 'none',
      response_format: {
        type: 'json_schema',
        json_schema: {
          strict: true,
          schema: {
            properties: { items: { items: { properties: { id: { enum: ['0', '1'] } } } } },
          },
        },
      },
    });
    expect(request?.body).not.toHaveProperty('temperature');
    const user = JSON.parse((request?.body.messages as { content: string }[])[1]?.content ?? '');
    expect(user.items[0]).toEqual({
      id: '0',
      text: 'Gain <g1>Advantage</g1>.',
      terms: [{ source: 'Advantage', translation: 'преимущество' }],
    });
  });

  it('прежний перевод строки — полем reference и правилом в подсказке, только если он есть', async () => {
    const { fetch, sent } = service(echo);
    await engine(fetch).translate({
      items: [
        {
          id: '0',
          text: 'Your <g1>hit point</g1> maximum increases by 1.',
          reference: {
            source: 'Your hit point maximum increases by 1.',
            target: 'Ваш максимум очков здоровья увеличивается на 1.',
          },
        },
      ],
      source: 'en',
      target: 'ru',
      signal: new AbortController().signal,
    });
    const messages = sent[0]?.body.messages as { content: string }[];
    expect(messages[0]?.content).toContain(',"reference"?');
    expect(messages[0]?.content).toContain('- "reference" is an earlier Russian translation');
    const user = JSON.parse(messages[1]?.content ?? '');
    expect(user.items[0].reference).toEqual({
      source: 'Your hit point maximum increases by 1.',
      translation: 'Ваш максимум очков здоровья увеличивается на 1.',
    });
    // Без прежнего перевода — ни поля, ни правила.
    await translate(fetch);
    expect((sent[1]?.body.messages as { content: string }[])[0]?.content).not.toContain(
      'reference',
    );
  });

  it('у сервисов свой формат: DeepSeek — json_object без размышлений, свой сервис — температура', async () => {
    const deepseek = service(echo);
    await translate(deepseek.fetch, 'deepseek');
    expect(deepseek.sent[0]?.body).toMatchObject({
      response_format: { type: 'json_object' },
      thinking: { type: 'disabled' },
    });
    const gemini = service(echo);
    await translate(gemini.fetch, 'gemini');
    expect(gemini.sent[0]?.body).toMatchObject({ reasoning_effort: 'low' });
    const custom = service(echo);
    await translate(custom.fetch, 'custom', 1);
    expect(custom.sent[0]?.body).toMatchObject({ temperature: 0.5 });
  });

  it('свой сервер без ключа — без Authorization', async () => {
    const { fetch, sent } = service(echo);
    await engine(fetch, 'custom', null).translate({
      items,
      source: 'en',
      target: 'ru',
      signal: new AbortController().signal,
    });
    expect(sent[0]?.headers).not.toHaveProperty('Authorization');
  });

  it('сервис не принял схему — тот же запрос с json_object, дальше задача так и идёт', async () => {
    const { fetch, sent } = service((body, call) =>
      call === 1
        ? json(400, {
            error: {
              message:
                "Invalid parameter: 'response_format' of type 'json_schema' is not supported with this model.",
            },
          })
        : echo(body),
    );
    const cloud = engine(fetch);
    const signal = new AbortController().signal;
    const first = await cloud.translate({ items, source: 'en', target: 'ru', signal });
    expect(first.get('1')).toBe('[ru] Reckless Attack');
    await cloud.translate({ items, source: 'en', target: 'ru', signal });
    expect(
      sent.map((request) => (request.body.response_format as { type?: string } | undefined)?.type),
    ).toEqual(['json_schema', 'json_object', 'json_object']);
  });

  it('модель за своим сервисом не приняла температуру — тот же запрос без неё, схема остаётся', async () => {
    const { fetch, sent } = service((body, call) =>
      call === 1
        ? json(400, {
            error: {
              message:
                "Unsupported value: 'temperature' does not support 0.2 with this model. Only the default (1) value is supported.",
            },
          })
        : echo(body),
    );
    const result = await translate(fetch, 'custom');
    expect(result.get('1')).toBe('[ru] Reckless Attack');
    expect(sent).toHaveLength(2);
    expect(sent[0]?.body).toMatchObject({ temperature: 0.2 });
    expect(sent[1]?.body).not.toHaveProperty('temperature');
    expect(sent[1]?.body).toMatchObject({
      response_format: { type: 'json_schema' },
      reasoning_effort: 'none',
    });
  });

  it('модель не приняла уровень размышлений — тот же запрос без него (Gemini 4 Hydrogen)', async () => {
    const { fetch, sent } = service((body, call) =>
      call === 1
        ? json(400, [
            {
              error: {
                code: 400,
                message:
                  'Thinking level MINIMAL is not supported for this model. Please retry with other thinking level.',
                status: 'INVALID_ARGUMENT',
              },
            },
          ])
        : echo(body),
    );
    const result = await translate(fetch, 'gemini');
    expect(result.get('1')).toBe('[ru] Reckless Attack');
    expect(sent).toHaveLength(2);
    expect(sent[0]?.body).toHaveProperty('reasoning_effort');
    expect(sent[1]?.body).not.toHaveProperty('reasoning_effort');
    // Схема ответа осталась: упростился только уровень размышлений.
    expect(sent[1]?.body).toMatchObject({ response_format: { type: 'json_schema' } });
  });

  it.each([
    [401, { error: { message: 'Incorrect API key provided' } }, 'auth', false],
    [402, { error: { message: 'Insufficient Balance' } }, 'quota', false],
    [
      429,
      { error: { message: 'You exceeded your current quota', code: 'insufficient_quota' } },
      'quota',
      false,
    ],
    [429, { error: { message: 'Rate limit reached' } }, 'rate-limit', true],
    [
      429,
      [
        {
          error: {
            message:
              'You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://aistudio.google.com/docs/rate-limits.\n* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 5, model: gemini-3.6-flash, description: Generate content requests per minute limit exceeded on Free Tier.\nPlease retry in 22.819920332s.',
          },
        },
      ],
      'rate-limit',
      true,
    ],
    [
      429,
      [
        {
          error: {
            message: 'Quota exceeded for metric: generate_content_free_tier_requests per day.',
          },
        },
      ],
      'quota',
      false,
    ],
    [503, { error: { message: 'Overloaded' } }, 'network', true],
    [
      400,
      [{ error: { message: 'API key not valid. Please pass a valid API key.' } }],
      'auth',
      false,
    ],
    [404, { error: { message: 'The model `model-x` does not exist' } }, 'rejected', false],
  ])('ответ %i — %s', async (status, body, reason, retryable) => {
    const { fetch } = service(() => json(status, body, { 'retry-after': '3' }));
    const error = await translate(fetch).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(EngineError);
    expect(error).toMatchObject({ reason, retryable });
    if (reason === 'rate-limit') expect(error).toMatchObject({ retryAfterMs: 3000 });
  });

  it('предел запросов в минуту без retry-after — пауза из текста ошибки («Please retry in 22.8s»)', async () => {
    const { fetch } = service(() =>
      json(429, [
        { error: { message: 'You exceeded your current quota.\nPlease retry in 22.819920332s.' } },
      ]),
    );
    const error = await translate(fetch, 'gemini').catch((caught: unknown) => caught);
    expect(error).toMatchObject({ reason: 'rate-limit', retryable: true, retryAfterMs: 22_820 });
    const minutes = service(() =>
      json(429, [
        { error: { message: 'Requests per minute limit exceeded. Please retry in 1m5s.' } },
      ]),
    );
    expect(
      await translate(minutes.fetch, 'gemini').catch((caught: unknown) => caught),
    ).toMatchObject({ reason: 'rate-limit', retryAfterMs: 65_000 });
  });

  it('дневной предел бесплатного уровня Gemini — quota: ждать часы перевод не будет', async () => {
    const { fetch } = service(() =>
      json(429, [
        {
          error: {
            message:
              'You exceeded your current quota.\n* Quota exceeded for metric: generate_content_free_tier_requests, limit: 20, model: gemini-3.6-flash, description: Generate content requests per day limit exceeded on Free Tier.\nPlease retry in 8h32m28.200596282s.',
          },
        },
      ]),
    );
    expect(await translate(fetch, 'gemini').catch((caught: unknown) => caught)).toMatchObject({
      reason: 'quota',
      retryable: false,
    });
  });

  it('нет связи — network, можно повторить', async () => {
    const error = await translate(() => Promise.reject(new TypeError('fetch failed'))).catch(
      (caught: unknown) => caught,
    );
    expect(error).toMatchObject({ reason: 'network', retryable: true });
  });

  it('разбор ответа: блок кода, размышления, другие имена полей; мусор — пусто', () => {
    expect(parseTranslations('```json\n{"items":[{"id":"1","text":"Да"}]}\n```')).toEqual(
      new Map([['1', 'Да']]),
    );
    expect(parseTranslations('<think>hmm</think>{"items":[{"id":2,"t":"Нет"}]}')).toEqual(
      new Map([['2', 'Нет']]),
    );
    expect(parseTranslations('[{"id":"3","translation":"Может"}]')).toEqual(
      new Map([['3', 'Может']]),
    );
    expect(parseTranslations('Sorry, I cannot help with that.').size).toBe(0);
    expect(parseTranslations('{"items":[{"id":"1","text":"обре').size).toBe(0);
  });

  it('строку, которую модель не вернула, сервис перевода переспрашивает отдельно', async () => {
    const { fetch, sent } = service((body, call) => {
      if (call > 1) return echo(body);
      return json(200, {
        choices: [
          {
            message: { content: '{"items":[{"id":"0","text":"Получите <g1>преимущество</g1>."}]}' },
          },
        ],
      });
    });
    const events: JobUnitsEvent[] = [];
    const result = await runTranslationJob(
      {
        engine: engine(fetch),
        profile: { source: 'en', grammar: tagGrammar },
        target: 'ru',
        units: [
          { key: 'a', text: 'Gain <LSTag Tooltip="Advantage">Advantage</LSTag>.' },
          { key: 'b', text: 'Reckless Attack' },
        ],
      },
      {
        signal: new AbortController().signal,
        gate: createPauseGate(),
        onUnits: (event) => events.push(event),
        onProgress: () => undefined,
      },
      { log: createMemoryLogger() },
    );
    expect(result).toMatchObject({ status: 'done', translated: 2, failed: 0 });
    expect(sent).toHaveLength(2);
    const translated = Object.fromEntries(
      events.flatMap((event) => event.translated).map((unit) => [unit.key, unit.text]),
    );
    expect(translated).toEqual({
      a: 'Получите <LSTag Tooltip="Advantage">преимущество</LSTag>.',
      b: '[ru] Reckless Attack',
    });
  });
});

// Свой сервер вживую: Ollama отвечает и в формате OpenAI (`/v1`), Gemma 4 12B.
// `ULTIMA_LIVE_OLLAMA=1 npx vitest run backend/translation/engines/openai-compat`.
describe.skipIf(process.env.ULTIMA_LIVE_OLLAMA !== '1')('свой сервер вживую (Ollama /v1)', () => {
  it('пачка строк BG3 с LSTag, иконкой и [1] переводится и собирается', async () => {
    const events: JobUnitsEvent[] = [];
    const result = await runTranslationJob(
      {
        engine: createOpenAiCompatEngine({
          fetch: (url, init) => fetch(url, init),
          provider: 'custom',
          baseUrl: 'http://127.0.0.1:11434/v1',
          key: null,
          model: 'gemma4:12b-it-qat',
        }),
        profile: { source: 'en', grammar: tagGrammar },
        target: 'ru',
        units: [
          { key: 'name', text: 'Reckless Attack' },
          {
            key: 'desc',
            text: 'Deal [1] to all creatures within [2].<br>On a failed <LSTag Tooltip="Dexterity">Dexterity</LSTag> saving throw, targets are <LSTag Type="Status" Tooltip="BLINDED">Blinded</LSTag> for 1 turn.<LSTag Type="Image" Info="SoftWarning"/>',
          },
          {
            key: 'rest',
            text: 'The elixirs that are not consumed disappear after a <LSTag Tooltip="LongRest">Long Rest</LSTag>.',
          },
        ],
      },
      {
        signal: new AbortController().signal,
        gate: createPauseGate(),
        onUnits: (event) => events.push(event),
        onProgress: () => undefined,
      },
      { log: createMemoryLogger() },
    );
    const translated = Object.fromEntries(
      events.flatMap((event) => event.translated).map((unit) => [unit.key, unit.text]),
    );
    expect(result.status).toBe('done');
    expect(result.translated).toBe(3);
    expect(translated.desc).toContain('[1]');
    expect(translated.desc).toContain('<br>');
    expect(translated.desc).toContain('<LSTag Type="Status" Tooltip="BLINDED">');
    expect(translated.desc).toContain('<LSTag Type="Image" Info="SoftWarning"/>');
    for (const text of Object.values(translated)) {
      expect(text).not.toMatch(/<LSTag[^>]*>[^\p{L}<]*<\/LSTag>/u);
      expect(text).toMatch(/[а-яё]/i);
    }
  }, 180_000);
});
