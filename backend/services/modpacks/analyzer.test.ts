import { describe, expect, it } from 'vitest';
import { tagGrammar } from '../../translation/markup';
import type { ModpackUnit } from '../../games/contract';
import { checkNative, checkTranslation, unitState } from './analyzer';
import { decisionRecords } from './decisions';
import { analyze, memoryOf, nativeIssuesOf, prefill, queueOf } from './progress';
import type { Workspace } from './rows';
import type { JournalRecord } from './journal';

const unit = (key: string, text: string, extra: Partial<ModpackUnit> = {}): ModpackUnit => ({
  key,
  text,
  hash: `#${text}`,
  version: '1',
  mods: [0],
  vanilla: false,
  native: null,
  official: null,
  ...extra,
});
const rec = (
  k: string,
  h: string,
  t: string | null,
  o: JournalRecord['o'] = 'ai',
): JournalRecord => ({
  k,
  h,
  s: '',
  t,
  o,
  ts: 1,
});

describe('анализатор сверки', () => {
  it('разметка, перевод без перевода и без букв языка', () => {
    const source = 'Deals <LSTag Tooltip="Damage">damage</LSTag> to [1] enemies.';
    expect(
      checkTranslation(
        tagGrammar,
        'ru',
        source,
        'Наносит <LSTag Tooltip="Damage">урон</LSTag> [1] врагам.',
      ),
    ).toEqual([]);
    expect(checkTranslation(tagGrammar, 'ru', source, 'Наносит урон [1] врагам.')).toEqual([
      'markup',
    ]);
    expect(checkTranslation(null, 'ru', 'Open the door', 'Open the door')).toEqual([
      'untranslated',
    ]);
    expect(checkTranslation(null, 'ru', 'Open the door', 'Otkroy dver')).toEqual(['script']);
    // Одно слово (имя) может остаться как есть; у языков без проверки букв — тоже.
    expect(checkTranslation(null, 'ru', 'Karlach', 'Karlach')).toEqual([]);
    expect(checkTranslation(null, 'de', 'Open the door', 'Tür öffnen')).toEqual([]);
  });

  it('перевод из мода под старую версию английского — устарел', () => {
    const native = { text: 'Привет', version: '1', mod: 0 };
    expect(checkNative(null, 'ru', { text: 'Hello there', version: '3', native })).toEqual([
      'outdated',
    ]);
    expect(checkNative(null, 'ru', { text: 'Hello there', version: '1', native })).toEqual([]);
    expect(checkNative(null, 'ru', { text: 'Hello', version: '1', native: null })).toEqual([]);
  });

  it('состояние строки', () => {
    const plain = unit('a', 'Hello');
    expect(unitState(plain, undefined, [])).toBe('todo');
    expect(unitState(plain, rec('a', '#Hello', 'Привет'), [])).toBe('translated');
    expect(unitState(plain, { ...rec('a', '#Hello', null), f: 'markup' }, [])).toBe('failed');
    // Без причины — человек вернул строку в очередь: перевод мода тоже не берётся.
    const native2 = unit('a', 'Hello', { native: { text: 'Привет', version: '1', mod: 0 } });
    expect(unitState(native2, rec('a', '#Hello', null, 'manual'), [])).toBe('todo');
    expect(unitState(plain, rec('a', '#Old', 'Старое'), [])).toBe('changed');
    const native = unit('a', 'Hello', { native: { text: 'Привет', version: '1', mod: 0 } });
    expect(unitState(native, undefined, [])).toBe('native');
    expect(unitState(native, undefined, ['outdated'])).toBe('stale');
  });
});

describe('предзаполнение и очередь', () => {
  const units = [
    unit('a', 'Fireball', { official: 'Огненный шар' }),
    unit('b', 'Same text'),
    unit('c', 'Same text'),
    unit('d', 'Override', { vanilla: true, mods: [3] }),
    unit('e', 'Hello', { native: { text: 'Привет', version: '1', mod: 0 } }),
    unit('f', 'Old one', { version: '2', native: { text: 'Старое', version: '1', mod: 0 } }),
    unit('g', 'Broken <LSTag Tooltip="X">x</LSTag>', { official: 'Сломано' }),
  ];
  const records = new Map([['b', rec('b', '#Same text', 'Тот же текст', 'manual')]]);

  it('перевод игры с той же разметкой и тот же текст под другим ключом', () => {
    const analysis = analyze(units, records, tagGrammar, 'ru');
    expect(analysis.progress).toEqual({
      strings: 7,
      translated: 1,
      machine: 0,
      native: 1,
      changed: 0,
      stale: 1,
      failed: 0,
      todo: 4,
    });
    expect(
      prefill(units, analysis, records, tagGrammar, 'ru').records.map((item) => [
        item.k,
        item.t,
        item.o,
      ]),
    ).toEqual([
      ['a', 'Огненный шар', 'official'],
      ['c', 'Тот же текст', 'memory'],
    ]);
  });

  it('очередь: перекрытия игры первыми; память — правки и переводы модов', () => {
    const analysis = analyze(units, records, tagGrammar, 'ru');
    expect(queueOf(units, analysis).map((item) => item.key)).toEqual(['d', 'a', 'c', 'f', 'g']);
    expect(memoryOf(units, analysis, records)).toEqual([
      { text: 'Same text', translation: 'Тот же текст' },
      { text: 'Hello', translation: 'Привет' },
    ]);
  });

  it('слова те же, разметка новая — прежний перевод получает её: наш и перевод мода', () => {
    const tag = (tooltip: string, text: string) => `<LSTag Tooltip="${tooltip}">${text}</LSTag>`;
    const fresh = [
      unit('ours', `Deals ${tag('DamageNew', 'damage')}.`),
      unit('words', 'Deals much more damage.'),
      unit('mod', tag('Blind', 'Blinded'), { native: { text: 'Ослеплён', version: '1', mod: 0 } }),
      unit('old', `Hello ${tag('X', 'there')}`, {
        version: '2',
        native: { text: 'Привет', version: '1', mod: 0 },
      }),
    ];
    const journal = new Map<string, JournalRecord>([
      [
        'ours',
        {
          ...rec('ours', '#old', `Наносит ${tag('Damage', 'урон')}.`, 'manual'),
          s: `Deals ${tag('Damage', 'damage')}.`,
        },
      ],
      [
        'words',
        { ...rec('words', '#old', 'Наносит урон.', 'ai'), s: 'Deals damage.', e: 'google' },
      ],
    ]);
    const analysis = analyze(fresh, journal, tagGrammar, 'ru');
    expect(analysis.states).toEqual(['changed', 'changed', 'stale', 'stale']);
    const filled = prefill(fresh, analysis, journal, tagGrammar, 'ru');
    expect(filled.transferred).toBe(2);
    expect(filled.records.map((item) => [item.k, item.t, item.o, item.h])).toEqual([
      [
        'ours',
        `Наносит ${tag('DamageNew', 'урон')}.`,
        'manual',
        `#Deals ${tag('DamageNew', 'damage')}.`,
      ],
      ['mod', tag('Blind', 'Ослеплён'), 'native', `#${tag('Blind', 'Blinded')}`],
    ]);
  });

  it('«Оставить перевод мода» с замечанием о разметке — с новой разметкой, если её можно перенести', () => {
    const units = [
      unit('fix', '<b>Bold</b> move', { native: { text: 'Смелый ход', version: '2', mod: 0 } }),
      unit('keep', 'Alpha <b>beta</b> gamma', {
        native: { text: 'Альфа бета гамма', version: '1', mod: 0 },
      }),
    ];
    const records = new Map<string, JournalRecord>();
    const nativeIssues = nativeIssuesOf(units, tagGrammar, 'ru');
    const workspace = {
      scan: { units },
      analysis: analyze(units, records, tagGrammar, 'ru', nativeIssues),
      records,
      nativeIssues,
      order: [0, 1],
    } as unknown as Workspace;
    // «Смелый» не найти дословно: разметка не переносится — перевод мода как есть.
    expect(
      decisionRecords(workspace, 'keep-native', [0, 1], tagGrammar).map((item) => item.t),
    ).toEqual(['Смелый ход', 'Альфа бета гамма']);
    const wrapped = [
      unit('all', '<b>Bold move</b>', { native: { text: 'Смелый ход', version: '1', mod: 0 } }),
    ];
    const issues = nativeIssuesOf(wrapped, tagGrammar, 'ru');
    const whole = {
      scan: { units: wrapped },
      analysis: analyze(wrapped, records, tagGrammar, 'ru', issues),
      records,
      nativeIssues: issues,
      order: [0],
    } as unknown as Workspace;
    expect(decisionRecords(whole, 'keep-native', [0], tagGrammar)[0]?.t).toBe('<b>Смелый ход</b>');
  });
});
