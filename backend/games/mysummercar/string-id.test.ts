import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { stringId } from './string-id';

// Алгоритм 1.x (dll_utils/stringId.js) — эталон, с которым сверяется порт.
const reference = (text: string): string =>
  `u${createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 16)}`;

// Значения посчитаны кодом 1.x: они же у MscLocTool, менять нельзя.
const GOLDEN: readonly (readonly [string, string])[] = [
  ['', 'ue3b0c44298fc1c14'],
  ['Hello', 'u185f8db32271fe25'],
  ['Привет, мир', 'u2a2e76364df5ab8f'],
  ['car jack(itemx)', 'ua64f26589d4a9d02'],
  ['MSCQualityTweaks_ITEMS', 'ub077c140ffe23b85'],
];

describe('MSC: id строки', () => {
  it('известные значения не меняются', () => {
    for (const [text, id] of GOLDEN) expect(stringId(text)).toBe(id);
  });

  it('совпадает с алгоритмом 1.x и всегда имеет вид u + 16 hex', () => {
    for (const [text] of GOLDEN) {
      expect(stringId(text)).toMatch(/^u[0-9a-f]{16}$/);
      expect(stringId(text)).toBe(reference(text));
    }
  });

  it('детерминирован на 2000 разных строк, включая не-ASCII', () => {
    for (let i = 0; i < 2000; i++) {
      const text = `${(i * 2654435761).toString(36)}—${i}${i % 3 === 0 ? 'ё' : ''}`;
      expect(stringId(text)).toBe(stringId(text));
      expect(stringId(text)).toBe(reference(text));
    }
  });

  it('регистр и пробелы меняют id', () => {
    expect(stringId('Car jack')).not.toBe(stringId('CAR JACK'));
    expect(stringId('Car jack')).not.toBe(stringId('Car jack '));
  });
});
