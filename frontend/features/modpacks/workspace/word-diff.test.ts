import { describe, expect, it } from 'vitest';
import { diffWords } from './word-diff';

const text = (parts: { text: string }[]) => parts.map((part) => part.text).join('');

describe('разница по словам', () => {
  it('изменённое слово и добавленный хвост', () => {
    const diff = diffWords(
      'Deals damage to all enemies.',
      'Deals fire damage to enemies within [1].',
    );
    expect(text(diff.before)).toBe('Deals damage to all enemies.');
    expect(text(diff.after)).toBe('Deals fire damage to enemies within [1].');
    expect(
      diff.before.filter((part) => part.op === 'removed').map((part) => part.text.trim()),
    ).toEqual(['all']);
    expect(
      diff.after.filter((part) => part.op === 'added').map((part) => part.text.trim()),
    ).toEqual(['fire', 'within [1]']);
  });

  it('тег — один токен; одинаковые тексты — без изменений', () => {
    const diff = diffWords(
      'Gain <LSTag Tooltip="Rest">Long Rest</LSTag>.',
      'Gain <LSTag Tooltip="ShortRest">Long Rest</LSTag>.',
    );
    expect(diff.before.find((part) => part.op === 'removed')?.text).toBe('<LSTag Tooltip="Rest">');
    expect(diff.after.find((part) => part.op === 'added')?.text).toBe(
      '<LSTag Tooltip="ShortRest">',
    );
    expect(diffWords('Same', 'Same')).toEqual({
      before: [{ text: 'Same', op: 'same' }],
      after: [{ text: 'Same', op: 'same' }],
    });
  });

  it('новая и удалённая строка; очень длинные тексты — без таблицы', () => {
    expect(diffWords('', 'New')).toEqual({ before: [], after: [{ text: 'New', op: 'added' }] });
    const long = (word: string) =>
      Array.from({ length: 1200 }, (_, index) => `${word}${index}`).join(' ');
    const diff = diffWords(`A ${long('x')} Z`, `A ${long('y')} Z`);
    expect(diff.before.map((part) => part.op)).toEqual(['same', 'removed', 'same']);
  });
});
