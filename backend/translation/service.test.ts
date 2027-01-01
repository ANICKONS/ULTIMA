import { describe, expect, it, vi } from 'vitest';
import type { TranslationMemoryUnit, TranslationUnit } from '@shared/translation';
import { createMemoryLogger } from '../../tests/helpers/temp';
import { tagGrammar } from './markup';
import {
  createPauseGate,
  runTranslationJob,
  type JobProgress,
  type JobUnitsEvent,
  type PauseGate,
} from './service';
import { createGlossary } from './glossary';
import {
  EngineError,
  type EngineItem,
  type Glossary,
  type TranslationEngine,
  type TranslationProfile,
} from './types';

const profile = { source: 'en', grammar: tagGrammar };

/** Движок-заглушка: «переводит» по словарю, остальное — `[ru] текст`. */
function fakeEngine(
  options: {
    maxItems?: number;
    maxChars?: number;
    concurrency?: number;
    answer?: (item: EngineItem, call: number) => string | null;
    fail?: (call: number) => EngineError | null;
  } = {},
): TranslationEngine & { calls: EngineItem[][] } {
  const calls: EngineItem[][] = [];
  return {
    id: 'fake',
    calls,
    limits: {
      maxItems: options.maxItems ?? 10,
      maxChars: options.maxChars ?? 10_000,
      concurrency: options.concurrency ?? 1,
    },
    translate({ items }) {
      calls.push([...items]);
      const failure = options.fail?.(calls.length);
      if (failure !== null && failure !== undefined) return Promise.reject(failure);
      const results = new Map<string, string | null>();
      for (const item of items) {
        results.set(
          item.id,
          options.answer === undefined ? `[ru] ${item.text}` : options.answer(item, calls.length),
        );
      }
      return Promise.resolve(results);
    },
  };
}

function run(
  engine: TranslationEngine,
  units: TranslationUnit[],
  extra: {
    signal?: AbortSignal;
    gate?: PauseGate;
    glossary?: Glossary;
    memory?: TranslationMemoryUnit[];
    profile?: TranslationProfile;
  } = {},
) {
  const events: JobUnitsEvent[] = [];
  const progress: JobProgress[] = [];
  const sleep = vi.fn(() => Promise.resolve());
  const promise = runTranslationJob(
    {
      engine,
      profile: extra.profile ?? profile,
      target: 'ru',
      units,
      glossary: extra.glossary ?? null,
      memory: extra.memory ?? [],
    },
    {
      signal: extra.signal ?? new AbortController().signal,
      gate: extra.gate ?? createPauseGate(),
      onUnits: (event) => events.push(event),
      onProgress: (value) => progress.push(value),
    },
    { log: createMemoryLogger(), sleep, progressIntervalMs: 0 },
  );
  const translated = () =>
    Object.fromEntries(events.flatMap((e) => e.translated).map((u) => [u.key, u.text]));
  const failed = () =>
    Object.fromEntries(events.flatMap((e) => e.failed).map((u) => [u.key, u.reason]));
  return { promise, events, progress, sleep, translated, failed };
}

describe('задача авто-перевода', () => {
  it('одинаковый текст уходит один раз, строки без слов переносятся без движка', async () => {
    const engine = fakeEngine();
    const job = run(engine, [
      { key: 'a', text: 'Fire Bolt' },
      { key: 'b', text: 'Fire Bolt' },
      { key: 'c', text: '[1]' },
      { key: 'd', text: 'Shield' },
    ]);
    await expect(job.promise).resolves.toEqual({
      status: 'done',
      translated: 4,
      failed: 0,
      stop: null,
      detail: null,
    });
    expect(engine.calls).toHaveLength(1);
    expect(engine.calls[0]?.map((item) => item.text)).toEqual(['Fire Bolt', 'Shield']);
    expect(job.translated()).toEqual({
      a: '[ru] Fire Bolt',
      b: '[ru] Fire Bolt',
      c: '[1]',
      d: '[ru] Shield',
    });
    expect(job.progress.at(-1)).toEqual({ done: 4, total: 4, failed: 0, paused: false });
  });

  it('кавычки, которые модель добавила вокруг термина в теге, убираются', async () => {
    const engine = fakeEngine({
      answer: () => 'После телепортации с помощью <g1>«Дальнего удара»</g1> следует атака.',
    });
    const job = run(engine, [
      {
        key: 'a',
        text: 'Teleporting with <LSTag Type="Spell" Tooltip="Target_Distant_Strike_Teleport">Distant Strike</LSTag> is followed by making an attack.',
      },
    ]);
    await job.promise;
    expect(job.translated()).toEqual({
      a: 'После телепортации с помощью <LSTag Type="Spell" Tooltip="Target_Distant_Strike_Teleport">Дальнего удара</LSTag> следует атака.',
    });
  });

  it('разметка идёт в движок метками и возвращается тегами игры', async () => {
    const engine = fakeEngine({
      answer: () => 'Вы <g1>ослеплены</g1> на [1] хода.<x1/>',
    });
    const job = run(engine, [
      {
        key: 'a',
        text: 'You are <LSTag Tooltip="BLINDED">Blinded</LSTag> for [1] turns.<LSTag Type="Image"/>',
      },
    ]);
    await job.promise;
    expect(engine.calls[0]?.[0]?.text).toBe('You are <g1>Blinded</g1> for [1] turns.<x1/>');
    expect(job.translated()).toEqual({
      a: 'Вы <LSTag Tooltip="BLINDED">ослеплены</LSTag> на [1] хода.<LSTag Type="Image"/>',
    });
  });

  it('сломанная разметка, ответ без перевода и пустой ответ — строка не переведена', async () => {
    const engine = fakeEngine({
      answer: (item) =>
        item.text.startsWith('Lost')
          ? 'Потеряна метка'
          : item.text.startsWith('Same')
            ? 'Same text here'
            : '<g1></g1> [1]',
    });
    const job = run(engine, [
      { key: 'lost', text: 'Lost <b>tag</b>' },
      { key: 'same', text: 'Same text here' },
      { key: 'empty', text: '<b>Only</b> [1]' },
    ]);
    await expect(job.promise).resolves.toMatchObject({ status: 'done', translated: 0, failed: 3 });
    expect(job.failed()).toEqual({ lost: 'markup', same: 'untranslated', empty: 'empty' });
    expect(job.translated()).toEqual({});
  });

  it('строку, которую сервис не вернул, переспрашивает отдельно', async () => {
    const engine = fakeEngine({
      answer: (item, call) => (item.text === 'Tricky' && call === 1 ? null : `ok ${item.text}`),
    });
    const job = run(engine, [
      { key: 'a', text: 'Tricky' },
      { key: 'b', text: 'Easy' },
    ]);
    await job.promise;
    expect(engine.calls.map((call) => call.map((item) => item.text))).toEqual([
      ['Tricky', 'Easy'],
      ['Tricky'],
    ]);
    expect(job.translated()).toEqual({ a: 'ok Tricky', b: 'ok Easy' });
  });

  it('ИИ переспрашивается, если перевод не прошёл проверку (attempt растёт)', async () => {
    const attempts: number[] = [];
    const engine: TranslationEngine = {
      id: 'ai',
      limits: { maxItems: 1, maxChars: 10_000, concurrency: 1, contentRetries: 2 },
      translate({ items, attempt }) {
        attempts.push(attempt ?? 0);
        const item = items[0];
        // Первые два ответа теряют метку, третий — правильный.
        const text = (attempt ?? 0) < 2 ? 'Без метки' : 'Вы <g1>ослеплены</g1>';
        return Promise.resolve(new Map([[item?.id ?? '', text]]));
      },
    };
    const job = run(engine, [{ key: 'a', text: 'You are <b>blinded</b>' }]);
    await expect(job.promise).resolves.toMatchObject({ translated: 1, failed: 0 });
    expect(attempts).toEqual([0, 1, 2]);
    expect(job.translated()).toEqual({ a: 'Вы <b>ослеплены</b>' });
  });

  it('пачки по лимитам движка', async () => {
    const engine = fakeEngine({ maxItems: 2, maxChars: 12 });
    const job = run(engine, [
      { key: 'a', text: 'One' },
      { key: 'b', text: 'Two' },
      { key: 'c', text: 'Three' },
      { key: 'd', text: 'Fourteen chars' },
      { key: 'e', text: 'Five' },
    ]);
    await job.promise;
    expect(engine.calls.map((call) => call.map((item) => item.text))).toEqual([
      ['One', 'Two'],
      ['Three'],
      ['Fourteen chars'],
      ['Five'],
    ]);
  });

  it('сбой связи — повтор с паузой; сервис ответил — задача идёт дальше', async () => {
    const engine = fakeEngine({
      fail: (call) => (call === 1 ? new EngineError('busy', 'rate-limit', true, 1500) : null),
    });
    const job = run(engine, [{ key: 'a', text: 'Hello' }]);
    await expect(job.promise).resolves.toMatchObject({ status: 'done', translated: 1 });
    expect(job.sleep).toHaveBeenCalledWith(1500, expect.anything());
  });

  it('сервис отказал — задача останавливается, переведённое остаётся, остальное не трогается', async () => {
    const engine = fakeEngine({
      maxItems: 1,
      fail: (call) => (call === 2 ? new EngineError('no', 'rejected', false) : null),
    });
    const job = run(engine, [
      { key: 'a', text: 'First' },
      { key: 'b', text: 'Second' },
      { key: 'c', text: 'Third' },
    ]);
    await expect(job.promise).resolves.toEqual({
      status: 'stopped',
      translated: 1,
      failed: 0,
      stop: 'rejected',
      detail: expect.any(String),
    });
    expect(job.translated()).toEqual({ a: '[ru] First' });
    expect(job.failed()).toEqual({});
    expect(engine.calls).toHaveLength(2);
  });

  it('связи нет совсем — после повторов задача останавливается с причиной network', async () => {
    const engine = fakeEngine({ fail: () => new EngineError('down', 'network', true) });
    const job = run(engine, [{ key: 'a', text: 'Hello' }]);
    await expect(job.promise).resolves.toMatchObject({ status: 'stopped', stop: 'network' });
    expect(engine.calls).toHaveLength(4);
    expect(job.sleep).toHaveBeenCalledTimes(3);
  });

  it('отмена: начатая пачка не записывается, задача отменена', async () => {
    const controller = new AbortController();
    const engine = fakeEngine({ maxItems: 1 });
    const original = engine.translate.bind(engine);
    engine.translate = (request) => {
      if (engine.calls.length === 1) controller.abort();
      return original(request);
    };
    const job = run(
      engine,
      [
        { key: 'a', text: 'First' },
        { key: 'b', text: 'Second' },
        { key: 'c', text: 'Third' },
      ],
      { signal: controller.signal },
    );
    await expect(job.promise).resolves.toMatchObject({ status: 'cancelled' });
    expect(engine.calls.length).toBeLessThanOrEqual(2);
    expect(Object.keys(job.translated()).length).toBeLessThan(3);
  });

  it('пауза: новые пачки не уходят до продолжения', async () => {
    const gate = createPauseGate();
    gate.pause();
    const engine = fakeEngine();
    const job = run(engine, [{ key: 'a', text: 'Hello' }], { gate });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(engine.calls).toHaveLength(0);
    expect(job.progress.at(-1)?.paused).toBe(true);
    gate.resume();
    await expect(job.promise).resolves.toMatchObject({ status: 'done', translated: 1 });
  });

  it('прежний перевод — опорой модели: без тегов игры, свой у каждого варианта строки', async () => {
    const engine = fakeEngine();
    const text = 'Your <LSTag Tooltip="HitPoints">hit point</LSTag> maximum increases.';
    const job = run(engine, [
      {
        key: 'a',
        text,
        reference: {
          source: 'Your hit point maximum increases.',
          translation:
            'Ваш максимум <LSTag Tooltip="HitPoints">очков здоровья</LSTag> растёт.<br/>',
        },
      },
      // Тот же текст без опоры — отдельный запрос: опора у каждого своя.
      { key: 'b', text },
      // Опора повторяет оригинал — это не перевод.
      {
        key: 'c',
        text: 'Same text.',
        reference: { source: 'Same text.', translation: 'Same text.' },
      },
    ]);
    await expect(job.promise).resolves.toMatchObject({ translated: 3 });
    const sent = engine.calls.flat();
    expect(sent.filter((item) => item.text.startsWith('Your'))).toHaveLength(2);
    expect(sent.find((item) => item.reference !== undefined)?.reference).toEqual({
      source: 'Your hit point maximum increases.',
      target: 'Ваш максимум очков здоровья растёт.<br>',
    });
    expect(sent.find((item) => item.text === 'Same text.')?.reference).toBeUndefined();
  });

  it('модель держится за прежний перевод и теряет метки — последний заход без него', async () => {
    const seen: boolean[] = [];
    const engine: TranslationEngine = {
      id: 'ai',
      limits: { maxItems: 1, maxChars: 10_000, concurrency: 1, contentRetries: 2 },
      translate({ items }) {
        const item = items[0] ?? { id: '', text: '' };
        seen.push(item.reference !== undefined);
        return Promise.resolve(
          new Map([
            [item.id, item.reference === undefined ? 'Ваш <g1>максимум</g1>.' : 'Ваш максимум.'],
          ]),
        );
      },
    };
    const job = run(engine, [
      {
        key: 'a',
        text: 'Your <LSTag Tooltip="X">maximum</LSTag>.',
        reference: { source: 'Your maximum.', translation: 'Ваш максимум.' },
      },
    ]);
    await expect(job.promise).resolves.toMatchObject({ translated: 1, failed: 0 });
    expect(seen).toEqual([true, true, false]);
    expect(job.translated().a).toBe('Ваш <LSTag Tooltip="X">максимум</LSTag>.');
  });

  describe('память переводов', () => {
    const SHORT =
      'When you take damage from a creature you can see within [1], you can take a <LSTag Tooltip="ReactionActionPoint">Reaction</LSTag>.';
    const LONG =
      'You gain resistance to [1] and deal more damage.<br><br>In addition, when you take damage from a creature you can see within [2], you can take a <LSTag Tooltip="ReactionActionPoint">Reaction</LSTag>.';

    /** Движок с примерами: отвечает по заготовкам и запоминает, что получил. */
    function exampleEngine(answers: Record<string, string>) {
      const calls: EngineItem[] = [];
      let inFlight = 0;
      let maxInFlight = 0;
      const engine: TranslationEngine = {
        id: 'ai',
        limits: {
          maxItems: 1,
          maxChars: 10_000,
          concurrency: 2,
          contentRetries: 1,
          examples: true,
        },
        async translate({ items }) {
          inFlight += 1;
          maxInFlight = Math.max(maxInFlight, inFlight);
          await new Promise((resolve) => setTimeout(resolve, 5));
          inFlight -= 1;
          const item = items[0];
          calls.push(item ?? { id: '', text: '' });
          const answer = Object.entries(answers).find(([start]) => item?.text.startsWith(start));
          return new Map([[item?.id ?? '', answer?.[1] ?? null]]);
        },
      };
      return { engine, calls, maxInFlight: () => maxInFlight };
    }

    it('похожая строка ждёт перевода первой и получает её формулировку примером', async () => {
      const { engine, calls } = exampleEngine({
        'You gain':
          'Вы получаете устойчивость к [1] и наносите больше урона.<br><br>Кроме того, когда вы получаете урон от существа, которое видите в пределах [2], вы можете совершить <g1>ответное действие</g1>.',
        'When you':
          'Когда вы получаете урон от существа, которое видите в пределах [1], вы можете совершить <g1>ответное действие</g1>.',
      });
      const job = run(engine, [
        { key: 'long', text: LONG },
        { key: 'short', text: SHORT },
        { key: 'other', text: 'Something entirely different happens here.' },
      ]);
      await expect(job.promise).resolves.toMatchObject({ translated: 2, failed: 1 });
      const short = calls.find((item) => item.text.startsWith('When you'));
      expect(calls.indexOf(short ?? { id: '', text: '' })).toBeGreaterThan(
        calls.findIndex((item) => item.text.startsWith('You gain')),
      );
      expect(short?.examples?.[0]).toEqual({
        source:
          'In addition, when you take damage from a creature you can see within [1], you can take a <g1>Reaction</g1>.',
        target:
          'Кроме того, когда вы получаете урон от существа, которое видите в пределах [1], вы можете совершить <g1>ответное действие</g1>.',
      });
    });

    it('правка человека — образец сильнее непроверенного перевода ИИ', async () => {
      const { engine, calls } = exampleEngine({});
      const job = run(engine, [{ key: 'a', text: 'Deal [3] damage to all foes within [4].' }], {
        memory: [
          {
            text: 'Deal [1] damage to all foes within [2].',
            translation: 'Машинно: [1] урона врагам в [2].',
            machine: true,
          },
          {
            text: 'Deal [1] damage to all foes within [2].',
            translation: 'Наносит [1] урона всем врагам в пределах [2].',
          },
        ],
      });
      await expect(job.promise).resolves.toMatchObject({ translated: 1 });
      expect(calls).toHaveLength(0);
      expect(job.translated()).toEqual({ a: 'Наносит [3] урона всем врагам в пределах [4].' });
    });

    it('порядок образцов: правка человека, затем тексты игры, затем непроверенный ИИ', async () => {
      const { engine, calls } = exampleEngine({});
      const text = 'Cannot cast or concentrate on spells.';
      const game = {
        text,
        translation: 'Не может творить заклинания или концентрироваться на них.',
      };
      const ai = { text, translation: 'Не может колдовать.', machine: true };
      const human = { text, translation: 'Не колдует и не держит концентрацию.' };
      // Как передаёт обработчик: этот проект, другие проекты, тексты игры.
      const fromGame = run(engine, [{ key: 'a', text }], { memory: [ai, game] });
      await fromGame.promise;
      expect(fromGame.translated()).toEqual({ a: game.translation });
      const fromHuman = run(engine, [{ key: 'a', text }], { memory: [ai, human, game] });
      await fromHuman.promise;
      expect(fromHuman.translated()).toEqual({ a: human.translation });
      expect(calls).toHaveLength(0);
    });

    it('модель переписала пример слово в слово — ещё заход без примеров', async () => {
      const calls: EngineItem[] = [];
      const engine: TranslationEngine = {
        id: 'ai',
        limits: {
          maxItems: 1,
          maxChars: 10_000,
          concurrency: 1,
          contentRetries: 1,
          examples: true,
        },
        translate({ items }) {
          const item = items[0];
          calls.push(item ?? { id: '', text: '' });
          // С примером модель его копирует, без примера — переводит саму строку.
          const text =
            item?.examples?.[0]?.target ??
            'Существо находится рядом с существом, страдающим <g1>аллергией на магию</g1>.';
          return Promise.resolve(new Map([[item?.id ?? '', text]]));
        },
      };
      const tag = (key: string) => `<LSTag Type="Status" Tooltip="${key}">`;
      const job = run(
        engine,
        [
          {
            key: 'a',
            text: `Close to a creature with a ${tag('GOON_ALLERGY')}Magic Allergy</LSTag>.`,
          },
        ],
        {
          memory: [
            {
              text: `Close to a gremishka with a ${tag('GREMISHKA_ALLERGY')}Magic Allergy</LSTag>.`,
              translation: `Существо находится поблизости от гремишки, страдающего ${tag('GREMISHKA_ALLERGY')}аллергией на магию</LSTag>.`,
            },
          ],
        },
      );
      await expect(job.promise).resolves.toMatchObject({ translated: 1 });
      expect(calls).toHaveLength(2);
      expect(calls[0]?.examples).toHaveLength(1);
      expect(calls[1]?.examples).toBeUndefined();
      expect(job.translated()).toEqual({
        a: `Существо находится рядом с существом, страдающим ${tag('GOON_ALLERGY')}аллергией на магию</LSTag>.`,
      });
    });

    it('уже переведённая в проекте строка с другими номерами — без движка', async () => {
      const { engine, calls } = exampleEngine({});
      const job = run(engine, [{ key: 'a', text: 'Deal [3] damage to all foes within [4].' }], {
        memory: [
          {
            text: 'Deal [1] damage to all foes within [2].',
            translation: 'Наносит [1] урона всем врагам в пределах [2].',
          },
        ],
      });
      await expect(job.promise).resolves.toMatchObject({ translated: 1 });
      expect(calls).toHaveLength(0);
      expect(job.translated()).toEqual({ a: 'Наносит [3] урона всем врагам в пределах [4].' });
    });

    it('«ты» в описании — ещё заход; не помогло — берётся первый перевод', async () => {
      const style = {
        polish: (_target: string, text: string) => text.replace(/ё/g, 'е'),
        warnings: (_target: string, _source: string, text: string) =>
          /(^|\s)ты\s/i.test(text) ? (['informal'] as const) : [],
      };
      let call = 0;
      const engine: TranslationEngine = {
        id: 'ai',
        limits: { maxItems: 1, maxChars: 10_000, concurrency: 1, contentRetries: 2 },
        translate({ items }) {
          call += 1;
          const item = items[0];
          const text = item?.text.startsWith('Fixed')
            ? call === 1
              ? 'Ты получаешь ещё [1].'
              : 'Вы получаете ещё [1].'
            : 'Ты всегда получаешь [1].';
          return Promise.resolve(new Map([[item?.id ?? '', text]]));
        },
      };
      const fixed = run(engine, [{ key: 'a', text: 'Fixed: you gain [1].' }], {
        profile: { ...profile, style },
      });
      await expect(fixed.promise).resolves.toMatchObject({ translated: 1 });
      expect(fixed.translated()).toEqual({ a: 'Вы получаете еще [1].' });

      call = 0;
      const stuck = run(engine, [{ key: 'b', text: 'Stuck: you gain [1].' }], {
        profile: { ...profile, style },
      });
      await expect(stuck.promise).resolves.toMatchObject({ translated: 1, failed: 0 });
      expect(stuck.translated()).toEqual({ b: 'Ты всегда получаешь [1].' });
      expect(call).toBe(3);
    });
  });

  it('термин из тега пропал в переводе — ещё заход; не помогло — первый перевод', async () => {
    const glossary = createGlossary({
      official: {
        version: 3,
        texts: [],
        language: 'ru',
        builtAt: '2026-12-12T00:00:00.000Z',
        fingerprint: 'x',
        names: [],
        tags: { BLINDED: { blinded: 'ослеплен' } },
      },
      user: [],
      taggedSpans: (text) =>
        [...text.matchAll(/<LSTag Tooltip="([^"]+)">([^<]*)<\/LSTag>/g)].map((match) => ({
          key: match[1] ?? '',
          text: match[2] ?? '',
        })),
    });
    const answers: string[] = [];
    const engine: TranslationEngine = {
      id: 'ai',
      limits: { maxItems: 1, maxChars: 10_000, concurrency: 1, contentRetries: 2 },
      translate({ items, attempt }) {
        const item = items[0];
        const text =
          (attempt ?? 0) === 0 ? 'Цель <g1>ничего не видит</g1>.' : 'Цель <g1>ослеплена</g1>.';
        answers.push(text);
        return Promise.resolve(new Map([[item?.id ?? '', text]]));
      },
    };
    const job = run(
      engine,
      [{ key: 'a', text: 'The target is <LSTag Tooltip="BLINDED">blinded</LSTag>.' }],
      {
        glossary,
      },
    );
    await expect(job.promise).resolves.toMatchObject({ translated: 1 });
    expect(answers).toHaveLength(2);
    expect(job.translated()).toEqual({ a: 'Цель <LSTag Tooltip="BLINDED">ослеплена</LSTag>.' });
  });

  it('термин в начальной форме: движок получает её, склонённый перевод проходит проверку', async () => {
    const glossary = createGlossary({
      official: {
        version: 3,
        texts: [],
        language: 'ru',
        builtAt: '2026-12-12T00:00:00.000Z',
        fingerprint: 'x',
        names: [],
        tags: { LongRest: { 'long rest': 'долгий отдых' } },
      },
      user: [],
      taggedSpans: (text) =>
        [...text.matchAll(/<LSTag Tooltip="([^"]+)">([^<]*)<\/LSTag>/g)].map((match) => ({
          key: match[1] ?? '',
          text: match[2] ?? '',
        })),
    });
    const sent: EngineItem[] = [];
    const engine: TranslationEngine = {
      id: 'ai',
      // С повторами: термин, не прошедший проверку, дал бы ещё заход.
      limits: { maxItems: 1, maxChars: 10_000, concurrency: 1, contentRetries: 2 },
      translate({ items }) {
        sent.push(...items);
        const text = 'Эликсиры исчезают после <g1>долгого отдыха</g1>.';
        return Promise.resolve(new Map([[items[0]?.id ?? '', text]]));
      },
    };
    const job = run(
      engine,
      [
        {
          key: 'a',
          text: 'Elixirs disappear after a <LSTag Tooltip="LongRest">Long Rest</LSTag>.',
        },
      ],
      { glossary },
    );
    await expect(job.promise).resolves.toMatchObject({ translated: 1 });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.terms).toEqual([{ source: 'Long Rest', target: 'долгий отдых' }]);
    expect(job.translated()).toEqual({
      a: 'Эликсиры исчезают после <LSTag Tooltip="LongRest">долгого отдыха</LSTag>.',
    });
  });

  // Жалобы декабря 2026: термин добавили в словарь, «Перевести заново» дал прежний перевод.
  const ownGlossary = (terms: [string, string][]) =>
    createGlossary({
      official: null,
      user: terms.map(([source, target], index) => ({
        id: `00000000-0000-4000-8000-00000000000${index}`,
        source,
        target,
        note: '',
        updatedAt: '2026-12-30T00:00:00.000Z',
      })),
      taggedSpans: () => [],
    });

  it('свой термин: перевод без него (те же основы в другом порядке, мусор) — ещё заход', async () => {
    const glossary = ownGlossary([
      ['Underwear of Rituals', 'Ритуальное нижнее бельё'],
      ['Vessnelle', 'Весснель'],
    ]);
    const answers: Record<string, string[]> = {
      'Underwear of Rituals (Elf)': [
        'Нижнее белье ритуалов (эльф)',
        'Ритуальное нижнее бельё (эльф)',
      ],
      'Vessnelle hair 21': ['Волосы ВесснелльЗМ_Ф 21', 'Волосы Весснель 21'],
    };
    const sent: EngineItem[] = [];
    const engine: TranslationEngine = {
      id: 'ai',
      limits: { maxItems: 1, maxChars: 10_000, concurrency: 1, contentRetries: 2, terms: true },
      translate({ items, attempt }) {
        const item = items[0];
        sent.push(...items);
        const text = answers[item?.text ?? '']?.[Math.min(attempt ?? 0, 1)] ?? null;
        return Promise.resolve(new Map([[item?.id ?? '', text]]));
      },
    };
    const job = run(
      engine,
      [
        { key: 'a', text: 'Underwear of Rituals (Elf)' },
        { key: 'b', text: 'Vessnelle hair 21' },
      ],
      { glossary },
    );
    await expect(job.promise).resolves.toMatchObject({ translated: 2 });
    expect(job.translated()).toEqual({
      a: 'Ритуальное нижнее бельё (эльф)',
      b: 'Волосы Весснель 21',
    });
    // Термины ушли модели в запросе, строка — как есть (движок их берёт).
    expect(sent[0]?.terms).toEqual([
      { source: 'Underwear of Rituals', target: 'Ритуальное нижнее бельё' },
    ]);
    expect(sent[0]?.text).toBe('Underwear of Rituals (Elf)');
  });

  // Просьба пользователя: ИИ называл заклинание в описании по-своему («Кровавое осуждение»),
  // хотя само имя уже переведено («Кровавая отповедь»).
  it('уже переведённое имя — термином в описании; перевод без него — ещё заход', async () => {
    const sent: EngineItem[] = [];
    const engine: TranslationEngine = {
      id: 'ai',
      limits: { maxItems: 1, maxChars: 10_000, concurrency: 1, contentRetries: 2, terms: true },
      translate({ items, attempt }) {
        const item = items[0];
        sent.push(...items);
        const text =
          (attempt ?? 0) === 0
            ? 'Пока действует сила, «Кровавое осуждение» наносит [1].'
            : 'Пока действует сила, «Кровавая отповедь» наносит [1].';
        return Promise.resolve(new Map([[item?.id ?? '', text]]));
      },
    };
    const job = run(
      engine,
      [{ key: 'desc', text: 'While power is active, Blood Rebuke deals [1].' }],
      // Имя перевели раньше (здесь — перевод мода); описание переводится сейчас.
      { memory: [{ text: 'Blood Rebuke', translation: 'Кровавая отповедь' }] },
    );
    await expect(job.promise).resolves.toMatchObject({ translated: 1 });
    expect(sent[0]?.terms).toEqual([{ source: 'Blood Rebuke', target: 'Кровавая отповедь' }]);
    expect(job.translated()).toEqual({
      desc: 'Пока действует сила, «Кровавая отповедь» наносит [1].',
    });
  });

  it('ИИ берёт свой же перевод имени: имена — первыми, описание получает перевод термином', async () => {
    const sent: EngineItem[] = [];
    const engine: TranslationEngine = {
      id: 'ai',
      limits: { maxItems: 1, maxChars: 10_000, concurrency: 1, contentRetries: 2, terms: true },
      translate({ items }) {
        const item = items[0];
        sent.push(...items);
        const text =
          item?.text === 'Blood Rebuke'
            ? 'Кровавая отповедь'
            : item?.text.startsWith('Use') === true
              ? 'Используйте «Кровавую отповедь» против [1].'
              : 'Упрекните их. Выключите свет.';
        return Promise.resolve(new Map([[item?.id ?? '', text]]));
      },
    };
    const job = run(engine, [
      // Описание стоит раньше имени, но имя переводится первым.
      { key: 'desc', text: 'Use Blood Rebuke against [1].' },
      { key: 'name', text: 'Blood Rebuke' },
      // Не имена: предложение, слово в начале предложения, строчные слова.
      { key: 'other', text: 'Rebuke them. Turn off the light.' },
    ]);
    await expect(job.promise).resolves.toMatchObject({ translated: 3 });
    expect(sent.map((item) => item.text)).toEqual([
      'Blood Rebuke',
      'Use Blood Rebuke against [1].',
      'Rebuke them. Turn off the light.',
    ]);
    expect(sent[1]?.terms).toEqual([{ source: 'Blood Rebuke', target: 'Кровавая отповедь' }]);
    expect(sent[2]?.terms).toBeUndefined();
  });

  it('свой термин в падеже проходит проверку: порядок слов тот же', async () => {
    const glossary = ownGlossary([['Underwear of Rituals', 'Ритуальное нижнее бельё']]);
    const engine: TranslationEngine = {
      id: 'ai',
      limits: { maxItems: 1, maxChars: 10_000, concurrency: 1, contentRetries: 2, terms: true },
      translate: ({ items }) =>
        Promise.resolve(new Map([[items[0]?.id ?? '', 'Без ритуального нижнего белья — никуда.']])),
    };
    const calls = vi.spyOn(engine, 'translate');
    const job = run(engine, [{ key: 'a', text: 'Never without Underwear of Rituals.' }], {
      glossary,
    });
    await expect(job.promise).resolves.toMatchObject({ translated: 1 });
    expect(calls).toHaveBeenCalledTimes(1);
  });

  it('Google терминов не берёт: свой термин уходит меткой и возвращается переводом из словаря', async () => {
    const glossary = ownGlossary([['Vessnelle', 'Весснель']]);
    const engine = fakeEngine({
      answer: (item) => item.text.replace('hair', 'Волосы').replace('of', 'из'),
    });
    const job = run(
      engine,
      [
        { key: 'a', text: 'Vessnelle hair <LSTag Tooltip="X">21</LSTag>' },
        // Кроме термина и числа переводить нечего — без движка.
        { key: 'b', text: 'Vessnelle 22' },
      ],
      { glossary },
    );
    await expect(job.promise).resolves.toMatchObject({ translated: 2 });
    const sent = engine.calls.flat();
    expect(sent.map((item) => item.text)).toEqual(['<x1/> hair <g1>21</g1>']);
    expect(job.translated()).toEqual({
      a: 'Весснель Волосы <LSTag Tooltip="X">21</LSTag>',
      b: 'Весснель 22',
    });
  });

  it('словарь: строка-термин — без движка, у остальных строк движок получает термины', async () => {
    const glossary = createGlossary({
      official: {
        version: 3,
        texts: [],
        language: 'ru',
        builtAt: '2026-12-12T00:00:00.000Z',
        fingerprint: 'x',
        names: [{ source: 'Rage', target: 'Ярость', kinds: ['status'], lower: true }],
        tags: {},
      },
      user: [],
      taggedSpans: () => [],
    });
    const engine = fakeEngine();
    const job = run(
      engine,
      [
        { key: 'name', text: 'Rage' },
        { key: 'desc', text: 'While in Rage, you deal [1] more.' },
        { key: 'plain', text: 'Nothing here.' },
      ],
      { glossary },
    );
    await expect(job.promise).resolves.toMatchObject({ status: 'done', translated: 3 });
    expect(job.translated().name).toBe('Ярость');
    const sent = engine.calls.flat();
    expect(sent.map((item) => item.text)).toEqual([
      'While in Rage, you deal [1] more.',
      'Nothing here.',
    ]);
    expect(sent[0]?.terms).toEqual([{ source: 'Rage', target: 'ярость' }]);
    expect(sent[1]?.terms).toBeUndefined();
  });
});
