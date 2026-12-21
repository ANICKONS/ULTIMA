import { describe, expect, it } from 'vitest';
import { createMemoryLogger } from '../../../tests/helpers/temp';
import {
  createOllamaClient,
  OLLAMA_SLOTS,
  ollamaSlots,
  OllamaError,
  type OllamaClient,
} from '../../services/ai/ollama-client';
import { tagGrammar } from '../markup';
import { createPauseGate, runTranslationJob, type JobUnitsEvent } from '../service';
import { createOllamaEngine } from './ollama';

type Call = { kind: 'generate' | 'chat'; request: Record<string, unknown> };

/** Клиент-заглушка: отвечает `answer`, запросы складывает в `calls`. */
function fakeClient(answer: (call: Call) => string | Error): OllamaClient & { calls: Call[] } {
  const calls: Call[] = [];
  const run = (kind: Call['kind'], request: Record<string, unknown>) => {
    const call = { kind, request };
    calls.push(call);
    const result = answer(call);
    return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
  };
  return {
    calls,
    version: () => Promise.resolve('0.40.22'),
    tags: () => Promise.resolve([]),
    pull: () => Promise.resolve(),
    remove: () => Promise.resolve(),
    generate: (request) => run('generate', request),
    chat: (request) => run('chat', request),
  };
}

const request = (text: string, attempt = 0) => ({
  items: [{ id: 'a', text }],
  source: 'en',
  target: 'ru',
  signal: new AbortController().signal,
  attempt,
});

describe('движок Ollama', () => {
  it('запросов сразу — по слотам сервера; контекст запроса задаётся', async () => {
    const client = fakeClient(() => 'Атака');
    expect(createOllamaEngine({ client, model: 'hy', prompt: 'hy-mt' }).limits.concurrency).toBe(
      OLLAMA_SLOTS,
    );
    const engine = createOllamaEngine({
      client,
      model: 'hy',
      prompt: 'hy-mt',
      concurrency: 2,
      contextLength: 2048,
    });
    expect(engine.limits.concurrency).toBe(2);
    await engine.translate(request('Attack'));
    expect(client.calls[0]?.request.options).toMatchObject({ num_ctx: 2048 });
    // Слотов у своей Ollama — по видеопамяти: на маленькой карте контекст на слот дороже.
    expect(ollamaSlots(16 * 1024 ** 3)).toBe(OLLAMA_SLOTS);
    expect(ollamaSlots(6 * 1024 ** 3)).toBe(2);
    expect(ollamaSlots(null)).toBe(2);
  });

  it('Hy-MT: шаблон README; повторы — «Delimiters», по абзацам, выше температура', async () => {
    const client = fakeClient(() => 'Безрассудная атака');
    const engine = createOllamaEngine({ client, model: 'hy', prompt: 'hy-mt' });
    expect(engine.limits.contentRetries).toBe(4);
    const first = await engine.translate(request('Reckless Attack'));
    expect(first.get('a')).toBe('Безрассудная атака');
    for (const attempt of [1, 2, 3, 4, 9]) {
      await engine.translate(request('Reckless Attack', attempt));
    }
    const readme =
      '<|startoftext|>Translate the following text into Russian in the style of an official video game localization. Note that you must ONLY output the translated result without any additional explanation:\n\nReckless Attack<|extra_0|>';
    const delimiters =
      '<|startoftext|>Please accurately translate the following text into Russian in the style of an official video game localization.You must retain the exact same number of delimiters in the translation. Strictly do not omit, escape, or translate these symbols, and pay close attention to their placement.Reckless Attack<|extra_0|>';
    expect(client.calls[0]?.kind).toBe('generate');
    expect(
      client.calls.map((call) => [
        call.request.prompt,
        (call.request.options as { temperature: number }).temperature,
      ]),
    ).toEqual([
      [readme, 0.2],
      [delimiters, 0.2],
      [readme, 0.2],
      [delimiters, 0.7],
      [readme, 0.7],
      // Заход сверх расписания — последний способ.
      [readme, 0.7],
    ]);
  });

  it('термины словаря: Hy-MT — шаблон README «Terminology», instruct — список в system', async () => {
    const terms = [
      { source: 'Rage', target: 'ярость' },
      { source: 'Blinded', target: 'ослеплен' },
    ];
    const hy = fakeClient(() => 'Перевод');
    const engine = createOllamaEngine({ client: hy, model: 'hy', prompt: 'hy-mt' });
    await engine.translate({
      ...request('In Rage. <br>Foes are <g1>Blinded</g1>.'),
      items: [{ id: 'a', text: 'In Rage. <br>Foes are <g1>Blinded</g1>.', terms }],
    });
    expect(hy.calls[0]?.request.prompt).toBe(
      '<|startoftext|>Reference the following translations:\nRage translates to ярость\nBlinded translates to ослеплен\nTranslate the following text into Russian in the style of an official video game localization. Note that you must ONLY output the translated result without any additional explanation:\n\nIn Rage. <br>Foes are <g1>Blinded</g1>.<|extra_0|>',
    );
    // По абзацам: у каждого абзаца — только его термины.
    await engine.translate({
      ...request('x', 2),
      items: [{ id: 'a', text: 'In Rage.<br>Foes are <g1>Blinded</g1>.', terms }],
    });
    expect(String(hy.calls[1]?.request.prompt)).toContain('Rage translates to ярость\nTranslate');
    expect(String(hy.calls[1]?.request.prompt)).not.toContain('Blinded translates');
    expect(String(hy.calls[2]?.request.prompt)).toContain(
      'Blinded translates to ослеплен\nTranslate',
    );
    // «Delimiters» — без терминов.
    await engine.translate({ ...request('x', 1), items: [{ id: 'a', text: 'In Rage.', terms }] });
    expect(String(hy.calls[3]?.request.prompt)).not.toContain('Reference');

    const chat = fakeClient(() => 'Перевод');
    await createOllamaEngine({ client: chat, model: 'g', prompt: 'instruct' }).translate({
      ...request('x'),
      items: [{ id: 'a', text: 'In Rage.', terms }],
    });
    const messages = chat.calls[0]?.request.messages as { content: string }[];
    expect(messages[0]?.content).toContain('- Rage → ярость\n- Blinded → ослеплен');
  });

  it('прежний перевод строки: Hy-MT — последней парой «Reference», instruct — в system', async () => {
    const reference = { source: 'In Rage you hit hard.', target: 'В ярости вы бьёте сильно.' };
    const hy = fakeClient(() => 'Перевод');
    await createOllamaEngine({ client: hy, model: 'hy', prompt: 'hy-mt' }).translate({
      ...request('x'),
      items: [{ id: 'a', text: 'In <g1>Rage</g1> you hit harder.', reference }],
    });
    expect(String(hy.calls[0]?.request.prompt)).toContain(
      'Reference the following translations:\nIn Rage you hit hard. translates to В ярости вы бьёте сильно.\nTranslate',
    );
    const chat = fakeClient(() => 'Перевод');
    await createOllamaEngine({ client: chat, model: 'g', prompt: 'instruct' }).translate({
      ...request('x'),
      items: [{ id: 'a', text: 'In <g1>Rage</g1> you hit harder.', reference }],
    });
    const messages = chat.calls[0]?.request.messages as { content: string }[];
    expect(messages[0]?.content).toContain('An earlier Russian translation of an earlier version');
    expect(messages[0]?.content).toContain('- In Rage you hit hard. → В ярости вы бьёте сильно.');
  });

  it('Hy-MT по абзацам: каждый абзац отдельно, переносы между ними как в исходнике', async () => {
    const client = fakeClient((call) =>
      String(call.request.prompt).includes('First <g1>part</g1>.')
        ? 'Первая <g1>часть</g1>.'
        : 'Вторая часть.',
    );
    const engine = createOllamaEngine({ client, model: 'hy', prompt: 'hy-mt' });
    const result = await engine.translate(request('First <g1>part</g1>. <br><br>Second part.', 2));
    expect(result.get('a')).toBe('Первая <g1>часть</g1>. <br><br>Вторая часть.');
    expect(client.calls).toHaveLength(2);
    expect(String(client.calls[1]?.request.prompt)).toContain('\n\nSecond part.<|extra_0|>');
  });

  it('слово выпало из тега — строка переспрашивается и приходит целой', async () => {
    // Первый заход повторяет ошибку из 1.x, повтор («Delimiters») держит слово в теге.
    const client = fakeClient((call) =>
      String(call.request.prompt).includes('delimiters')
        ? 'Совершите <g1>реакцию</g1>, чтобы на 1 ход <g2>ослепить</g2> нападающего.'
        : 'Совершите <g1>реакцию</g1>, чтобы на 1 ход ослепить нападающего <g2>.</g2>',
    );
    const events: JobUnitsEvent[] = [];
    const result = await runTranslationJob(
      {
        engine: createOllamaEngine({ client, model: 'hy', prompt: 'hy-mt' }),
        profile: { source: 'en', grammar: tagGrammar },
        target: 'ru',
        units: [
          {
            key: 'k',
            text: 'Take a <LSTag Tooltip="ReactionActionPoint">Reaction</LSTag> to make the attacker <LSTag Type="Status" Tooltip="BLINDED">Blinded</LSTag> for 1 turn.',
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
    expect(result).toMatchObject({ status: 'done', translated: 1, failed: 0 });
    expect(client.calls).toHaveLength(2);
    expect(events.flatMap((event) => event.translated)).toEqual([
      {
        key: 'k',
        text: 'Совершите <LSTag Tooltip="ReactionActionPoint">реакцию</LSTag>, чтобы на 1 ход <LSTag Type="Status" Tooltip="BLINDED">ослепить</LSTag> нападающего.',
      },
    ]);
  });

  it('instruct: чат с правилами разметки в system, строка — отдельной репликой', async () => {
    const client = fakeClient(() => 'Перевод');
    await createOllamaEngine({ client, model: 'g', prompt: 'instruct' }).translate(
      request('Deal <g1>damage</g1>.'),
    );
    const messages = client.calls[0]?.request.messages as { role: string; content: string }[];
    expect(client.calls[0]?.kind).toBe('chat');
    expect(messages[0]?.role).toBe('system');
    expect(messages[0]?.content).toContain('<gN>');
    expect(messages[1]).toEqual({ role: 'user', content: 'Deal <g1>damage</g1>.' });
  });

  it('кавычки вокруг всего ответа снимаются, если их не было в оригинале', async () => {
    const quoted = fakeClient(() => '«Клинок лунного света»');
    const engine = createOllamaEngine({ client: quoted, model: 'm', prompt: 'hy-mt' });
    expect((await engine.translate(request('Moonlight Blade'))).get('a')).toBe(
      'Клинок лунного света',
    );
    const kept = fakeClient(() => '"Вперёд!"');
    const own = createOllamaEngine({ client: kept, model: 'm', prompt: 'hy-mt' });
    expect((await own.translate(request('"Onward!"'))).get('a')).toBe('"Вперёд!"');
  });

  it('нет модели — отказ без повтора; сбой сервера и обрыв связи — повторить', async () => {
    const engine = (error: Error) =>
      createOllamaEngine({ client: fakeClient(() => error), model: 'm', prompt: 'hy-mt' });
    await expect(
      engine(new OllamaError(404, 'model not found')).translate(request('x')),
    ).rejects.toMatchObject({ reason: 'rejected', retryable: false });
    await expect(
      engine(new OllamaError(500, 'runner crashed')).translate(request('x')),
    ).rejects.toMatchObject({ reason: 'network', retryable: true });
    await expect(
      engine(new TypeError('fetch failed')).translate(request('x')),
    ).rejects.toMatchObject({ reason: 'network', retryable: true });
  });
});

// Настоящая Ollama с Hy-MT3 7B:
// `ULTIMA_LIVE_OLLAMA=1 npx vitest run backend/translation/engines/ollama`.
describe.skipIf(process.env.ULTIMA_LIVE_OLLAMA !== '1')('Ollama вживую', () => {
  it('строки BG3 с LSTag, иконкой, [1] и переносом переводятся и собираются', async () => {
    const client = createOllamaClient({ fetch: (url, init) => fetch(url, init) });
    const engine = createOllamaEngine({
      client,
      model: 'hf.co/tencent/Hy-MT3-7B-GGUF:Q8_0',
      prompt: 'hy-mt',
    });
    const events: JobUnitsEvent[] = [];
    const result = await runTranslationJob(
      {
        engine,
        profile: { source: 'en', grammar: tagGrammar },
        target: 'ru',
        units: [
          { key: 'name', text: 'Reckless Attack' },
          {
            key: 'desc',
            text: 'Deal [1] to all creatures within [2].<br>On a failed <LSTag Tooltip="Dexterity">Dexterity</LSTag> saving throw, targets are <LSTag Type="Status" Tooltip="BLINDED">Blinded</LSTag> for 1 turn.<LSTag Type="Image" Info="SoftWarning"/>',
          },
          {
            // 5R Fount of Moonlight: тут 1.x и первый заход оставляли `<LSTag …>.</LSTag>`.
            key: 'fount',
            text: 'You gain Resistance to[1], and your melee attacks deal an additional [2] on a hit.<br><br>In addition, when you take damage from a creature you can see within [3], you can take a <LSTag Type="ActionResource" Tooltip="ReactionActionPoint">Reaction</LSTag> to make the attacker <LSTag Type="Status" Tooltip="BLINDED">Blinded</LSTag> for 1 turn.',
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
    expect(translated.name).toBeDefined();
    expect(translated.desc).toBeDefined();
    // Трудная строка либо переведена целой, либо осталась пустой — но не с пустым тегом.
    expect(result.translated + result.failed).toBe(3);
    for (const text of Object.values(translated)) {
      expect(text).not.toMatch(/<LSTag[^>]*>[^\p{L}<]*<\/LSTag>/u);
    }
    expect(translated.desc).toContain('[1]');
    expect(translated.desc).toContain('<br>');
    expect(translated.desc).toContain('<LSTag Type="Status" Tooltip="BLINDED">');
    expect(translated.desc).toContain('<LSTag Type="Image" Info="SoftWarning"/>');
    expect(translated.desc).toMatch(/[а-я]/);
  }, 120_000);
});
