import { describe, expect, it } from 'vitest';
import { createMemoryLogger } from '../../tests/helpers/temp';
import { bg3Style } from '../games/bg3/style';
import { tagGrammar } from '../translation/markup';
import type { TranslationEngine } from '../translation/types';
import { parseEngineSpecs } from './eval-mode';
import { buildEvalSet, categoryOf } from './eval-set';
import { chrfPlusPlus, hasLatinResidue, plainOf, tagAgreement } from './metrics';
import { formatReport, runEval } from './run-eval';

const TEXTS: [string, string][] = [
  ['Rage', 'Ярость'],
  ['Longsword', 'Длинный меч'],
  ['Deal [1] to the target.', 'Наносит цели [1].'],
  ['Line one.<br>Line two.', 'Строка один.<br>Строка два.'],
  [
    'Gain <LSTag Tooltip="Advantage">Advantage</LSTag> on <LSTag Tooltip="AttackRoll">Attack Rolls</LSTag>.',
    'Вы совершаете <LSTag Tooltip="AttackRoll">броски атаки</LSTag> с <LSTag Tooltip="Advantage">преимуществом</LSTag>.',
  ],
  ['You can see in the dark.', 'Вы видите в темноте.'],
  ['%%% EMPTY', '%%% EMPTY'],
  ['Untranslated', 'Untranslated'],
];

describe('эталонный набор', () => {
  it('виды строк: теги, переносы, [n], названия, простые; служебные и имена словаря — вне набора', () => {
    expect(categoryOf(TEXTS[4]?.[0] ?? '')).toBe('tags');
    expect(categoryOf('Line one.<br>Line two.')).toBe('breaks');
    expect(categoryOf('Deal [1].')).toBe('values');
    expect(categoryOf('Longsword')).toBe('names');
    expect(categoryOf('You can see in the dark.')).toBe('plain');
    const items = buildEvalSet(TEXTS, { exact: (text) => (text === 'Rage' ? 'Ярость' : null) });
    expect(items.map((item) => item.source).sort()).toEqual(
      [
        'Longsword',
        'Deal [1] to the target.',
        'Line one.<br>Line two.',
        TEXTS[4]?.[0],
        'You can see in the dark.',
      ].sort(),
    );
    // Тот же набор при любом порядке текстов.
    expect(
      buildEvalSet([...TEXTS].reverse(), { exact: (text) => (text === 'Rage' ? 'Ярость' : null) }),
    ).toEqual(items);
  });

  it('квоты по видам', () => {
    const many = Array.from({ length: 30 }, (_, i): [string, string] => [
      `Item ${i}`,
      `Предмет ${i}`,
    ]);
    const items = buildEvalSet(many, {
      exact: () => null,
      quotas: { tags: 0, breaks: 0, values: 0, names: 5, plain: 0 },
    });
    expect(items).toHaveLength(5);
  });

  it('chrF++: тот же текст — 100, ничего общего — 0, пустой перевод тянет счёт вниз', () => {
    expect(chrfPlusPlus(['Вы видите в темноте.'], ['Вы видите в темноте.'])).toBeCloseTo(100);
    expect(chrfPlusPlus(['qqqq'], ['Вы видите в темноте.'])).toBe(0);
    const close = chrfPlusPlus(['Вы видите во тьме.'], ['Вы видите в темноте.']);
    expect(close).toBeGreaterThan(30);
    expect(close).toBeLessThan(100);
    expect(
      chrfPlusPlus(['Вы видите в темноте.', ''], ['Вы видите в темноте.', 'Ярость']),
    ).toBeLessThan(100);
    expect(plainOf('Получите <LSTag Tooltip="A">преимущество</LSTag>.<LSTag Type="Image"/>')).toBe(
      'Получите преимущество .',
    );
  });

  it('слова в тегах — по Tooltip против официального: те же слова и та же форма', () => {
    const official = TEXTS[4]?.[1] ?? '';
    expect(
      tagAgreement(
        'Получите <LSTag Tooltip="Advantage">преимущество</LSTag> на <LSTag Tooltip="AttackRoll">броски атаки</LSTag>.',
        official,
      ),
    ).toEqual({ pairs: 2, sameWords: 2, sameForm: 1 });
    expect(
      tagAgreement(
        '<LSTag Tooltip="Advantage">выгода</LSTag> <LSTag Tooltip="AttackRoll">x</LSTag>',
        official,
      ),
    ).toEqual({ pairs: 2, sameWords: 0, sameForm: 0 });
  });

  it('латиница, которой нет в официальном переводе', () => {
    expect(hasLatinResidue('Вы получаете Advantage.', 'Вы получаете преимущество.')).toBe(true);
    expect(hasLatinResidue('Наносит 1d6 урона [1].', 'Наносит 1d6 урона [1].')).toBe(false);
    expect(hasLatinResidue('Броня Battlerager', 'Броня Battlerager')).toBe(false);
  });

  it('прогон: тот же сервис перевода без памяти, отчёт по движкам', async () => {
    const items = buildEvalSet(TEXTS, { exact: (text) => (text === 'Rage' ? 'Ярость' : null) });
    const byText = new Map(
      TEXTS.map(([source, reference]) => [tagGrammar.mask(source).text, reference]),
    );
    // «Движок», который знает официальный перевод: все метрики должны быть наилучшими.
    const perfect: TranslationEngine = {
      id: 'perfect',
      limits: { maxItems: 10, maxChars: 10_000, concurrency: 1 },
      translate: ({ items: batch }) =>
        Promise.resolve(
          new Map(
            batch.map((item) => {
              const source =
                TEXTS.find(([text]) => tagGrammar.mask(text).text === item.text)?.[0] ?? '';
              const reference = byText.get(item.text) ?? '';
              const masked = tagGrammar.maskLike(tagGrammar.mask(source), reference);
              return [item.id, masked];
            }),
          ),
        ),
    };
    const broken: TranslationEngine = {
      id: 'broken',
      limits: { maxItems: 10, maxChars: 10_000, concurrency: 1 },
      translate: ({ items: batch }) =>
        Promise.resolve(new Map(batch.map((item) => [item.id, 'Ты что-то без разметки'] as const))),
    };
    const scores = await runEval({
      items,
      engines: [
        { name: 'Эталон', engine: perfect },
        { name: 'Сломанный', engine: broken },
      ],
      profile: { source: 'en', grammar: tagGrammar, style: bg3Style },
      glossary: null,
      target: 'ru',
      log: createMemoryLogger(),
    });
    expect(scores[0]).toMatchObject({ translated: items.length, tags: { pairs: 2, sameForm: 2 } });
    expect(scores[0]?.chrf).toBeCloseTo(100);
    expect(scores[1]?.translated).toBeLessThan(items.length);
    expect(scores[1]?.failures.markup).toBeGreaterThan(0);
    const report = formatReport({ scores, items, when: new Date(0), game: 'BG3' });
    expect(report).toContain('| Эталон | 5 из 5 | 100.0 |');
    expect(report).toContain('## Сломанный');
  });

  it('движки из командной строки', () => {
    expect(parseEngineSpecs('1')).toBeNull();
    expect(
      parseEngineSpecs(
        'google ollama:hf.co/tencent/Hy-MT3-7B-GGUF:Q8_0 cloud:gemini:gemini-4-hydrogen cloud:openai',
      ),
    ).toEqual([
      { kind: 'google' },
      { kind: 'ollama', model: 'hf.co/tencent/Hy-MT3-7B-GGUF:Q8_0' },
      { kind: 'cloud', provider: 'gemini', model: 'gemini-4-hydrogen' },
      { kind: 'cloud', provider: 'openai', model: null },
    ]);
    expect(() => parseEngineSpecs('deepl')).toThrow();
  });
});
