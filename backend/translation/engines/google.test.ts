import { describe, expect, it } from 'vitest';
import { createMemoryLogger } from '../../../tests/helpers/temp';
import { tagGrammar } from '../markup';
import { createPauseGate, runTranslationJob, type JobUnitsEvent } from '../service';
import { EngineError } from '../types';
import { createGoogleEngine, type Fetch } from './google';

/** Ответ batchexecute: префикс `)]}'`, длина чанка и JSON с элементами `wrb.fr`. */
function batchResponse(entries: (readonly string[] | null)[]): string {
  const chunk = entries.map((parts, at) => [
    'wrb.fr',
    'MkEWBc',
    parts === null
      ? null
      : JSON.stringify([
          null,
          [[[null, null, null, null, null, parts.map((part) => [part, null, null, []])]], 'ru'],
        ]),
    null,
    null,
    null,
    at.toString(36),
  ]);
  const line = JSON.stringify(chunk);
  return `)]}'\n\n${line.length}\n${line}\n25\n[["e",4,null,null,123]]\n`;
}

function stub(response: () => Response | Promise<Response>): Fetch & { bodies: string[] } {
  const bodies: string[] = [];
  const fetch = (_url: string, init: RequestInit) => {
    bodies.push(decodeURIComponent(String(init.body)));
    return Promise.resolve(response());
  };
  return Object.assign(fetch, { bodies });
}

const request = (texts: string[], target = 'ru') => ({
  items: texts.map((text, at) => ({ id: `id${at}`, text })),
  source: 'en',
  target,
  signal: new AbortController().signal,
});

describe('движок Google', () => {
  it('разбирает ответ: части предложений склеиваются, отказ по строке — null', async () => {
    const fetch = stub(
      () =>
        new Response(
          batchResponse([
            ['Первое.', 'Второе.'],
            ['Строка.', '\nНовая строка.'],
            null,
            ['Текст.', '<br>Дальше'],
          ]),
        ),
    );
    const engine = createGoogleEngine({ fetch });
    const results = await engine.translate(request(['a', 'b', 'c', 'd']));
    expect([...results]).toEqual([
      ['id0', 'Первое. Второе.'],
      ['id1', 'Строка.\nНовая строка.'],
      ['id2', null],
      ['id3', 'Текст.<br>Дальше'],
    ]);
    expect(fetch.bodies[0]).toContain('[\\"a\\",\\"en\\",\\"ru\\",false]');
  });

  it('китайский уходит как zh-CN', async () => {
    const fetch = stub(() => new Response(batchResponse([['你好']])));
    await createGoogleEngine({ fetch }).translate(request(['Hello'], 'zh'));
    expect(fetch.bodies[0]).toContain('\\"zh-CN\\"');
  });

  it('429 — повторить позже, 5xx и сеть — повторить, 403 — отказ', async () => {
    const limited = createGoogleEngine({
      fetch: stub(() => new Response('', { status: 429, headers: { 'Retry-After': '3' } })),
    });
    await expect(limited.translate(request(['x']))).rejects.toMatchObject({
      reason: 'rate-limit',
      retryable: true,
      retryAfterMs: 3000,
    });
    const down = createGoogleEngine({ fetch: stub(() => new Response('', { status: 503 })) });
    await expect(down.translate(request(['x']))).rejects.toMatchObject({
      reason: 'network',
      retryable: true,
    });
    const offline = createGoogleEngine({
      fetch: () => Promise.reject(new TypeError('fetch failed')),
    });
    await expect(offline.translate(request(['x']))).rejects.toBeInstanceOf(EngineError);
    const banned = createGoogleEngine({ fetch: stub(() => new Response('', { status: 403 })) });
    await expect(banned.translate(request(['x']))).rejects.toMatchObject({
      reason: 'rejected',
      retryable: false,
    });
  });

  it('непонятный ответ — bad-response', async () => {
    const engine = createGoogleEngine({ fetch: stub(() => new Response(")]}'\n\n5\n[oops\n")) });
    await expect(engine.translate(request(['x']))).rejects.toMatchObject({
      reason: 'bad-response',
    });
  });
});

// Настоящий Google: `ULTIMA_LIVE_GOOGLE=1 npx vitest run backend/translation/engines`.
describe.skipIf(process.env.ULTIMA_LIVE_GOOGLE !== '1')('Google вживую', () => {
  it('строка BG3 с LSTag, иконкой и переносом переводится и собирается обратно', async () => {
    const engine = createGoogleEngine({ fetch: (url, init) => fetch(url, init) });
    const events: JobUnitsEvent[] = [];
    const source =
      'Deal [1] to all creatures within [2].<br>On a failed <LSTag Tooltip="Dexterity">Dexterity</LSTag> saving throw, targets are <LSTag Type="Status" Tooltip="BLINDED">Blinded</LSTag> for 1 turn.<LSTag Type="Image" Info="SoftWarning"/>';
    const result = await runTranslationJob(
      {
        engine,
        profile: { source: 'en', grammar: tagGrammar },
        target: 'ru',
        units: [
          { key: 'name', text: 'Cinder Burst' },
          { key: 'desc', text: source },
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
    expect(result).toMatchObject({ status: 'done', translated: 2, failed: 0 });
    expect(translated.desc).toContain('<LSTag Type="Status" Tooltip="BLINDED">');
    expect(translated.desc).toContain('<LSTag Type="Image" Info="SoftWarning"/>');
    expect(translated.desc).toMatch(/[а-я]/);
  });
});
