import { describe, expect, it } from 'vitest';
import type { OfficialDictionary, UserTerm } from '@shared/dictionary';
import { bg3TaggedSpans } from '../games/bg3/official-dictionary';
import { createGlossary, MAX_TERMS } from './glossary';

const official: OfficialDictionary = {
  version: 3,
  texts: [],
  language: 'ru',
  builtAt: '2026-12-12T00:00:00.000Z',
  fingerprint: 'x',
  names: [
    { source: 'Rage', target: 'Ярость', kinds: ['status'], lower: true },
    { source: 'Reckless Attack', target: 'Безрассудная атака', kinds: ['spell'], lower: true },
    { source: 'Attack Roll', target: 'Бросок атаки', kinds: ['passive'], lower: true },
    { source: 'Help', target: 'Помощь', kinds: ['spell'], lower: true },
    { source: 'Battlerager', target: 'Бронеборец', kinds: ['class'], lower: true },
    { source: 'Selûne', target: 'Селунэ', kinds: ['status'], lower: false },
    { source: 'Resistance', target: 'Устойчивость', kinds: ['status'], lower: true },
  ],
  tags: { BLINDED: { blinded: 'ослеплен', blind: 'ослепить' } },
};

const userTerm = (source: string, target: string): UserTerm => ({
  id: '00000000-0000-4000-8000-000000000001',
  source,
  target,
  note: '',
  updatedAt: '2026-12-12T00:00:00.000Z',
});

const glossary = (user: UserTerm[] = []) =>
  createGlossary({ official, user, taggedSpans: bg3TaggedSpans });

describe('словарь в строке', () => {
  it('слово в LSTag — форма из того же тега в официальном тексте', () => {
    expect(
      glossary().find(
        'Make the attacker <LSTag Type="Status" Tooltip="BLINDED">Blinded</LSTag> for 1 turn.',
      ),
    ).toEqual([{ source: 'Blinded', target: 'ослеплен', origin: 'official', tagged: true }]);
  });

  it('имя из нескольких слов — в любом регистре; из одного — с заглавной не в начале фразы', () => {
    const found = glossary().find(
      'Help your allies. While in Rage, your reckless attack gives advantage on attack rolls.',
    );
    expect(found.map((term) => [term.source, term.target])).toEqual([
      ['Rage', 'ярость'],
      ['reckless attack', 'безрассудная атака'],
      ['attack rolls', 'бросок атаки'],
    ]);
  });

  it('строчная в середине фразы — как в официальном тексте; имя собственное — с заглавной', () => {
    const found = glossary().find('Gain Resistance. Selûne protects you.');
    expect(found.map((term) => term.target)).toEqual(['устойчивость']);
    expect(
      glossary()
        .find('You pray to Selûne.')
        .map((term) => term.target),
    ).toEqual(['Селунэ']);
  });

  it('термин пользователя побеждает официальный и находится в любом регистре', () => {
    const found = glossary([userTerm('battlerager', 'Боевой берсерк')]).find(
      'The Battlerager wears spiked armour.',
    );
    expect(found).toEqual([
      { source: 'Battlerager', target: 'Боевой берсерк', origin: 'user', tagged: false },
    ]);
  });

  it('слова по разные стороны тега, переноса или запятой в термин не складываются', () => {
    expect(
      glossary()
        .find('Reckless, Attack now')
        .map((term) => term.source),
    ).toEqual([]);
    expect(
      glossary()
        .find('Use <LSTag Tooltip="X">Reckless</LSTag> Attack')
        .map((term) => term.source),
    ).toEqual([]);
  });

  it('вся строка — термин: готовый перевод; строка с разметкой — нет', () => {
    const terms = glossary([userTerm('Spirit Shield', 'Духовный щит')]);
    expect(terms.exact('Reckless Attack')).toBe('Безрассудная атака');
    expect(terms.exact(' spirit shield ')).toBe('Духовный щит');
    expect(terms.exact('Reckless Attack [1]')).toBeNull();
    expect(terms.exact('Deal damage')).toBeNull();
  });

  it(`не больше ${MAX_TERMS} терминов на строку`, () => {
    const many = Array.from({ length: 20 }, (_, index) => userTerm(`term${index}`, `т${index}`));
    const text = many.map((term) => term.source).join(' ');
    expect(glossary(many).find(text)).toHaveLength(MAX_TERMS);
  });
});
