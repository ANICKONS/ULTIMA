import { describe, expect, it } from 'vitest';
import { redactText, redactValue } from './redact';

describe('redactText', () => {
  it.each([
    ['Authorization: Bearer abc.def-123', 'Authorization: Bearer [redacted]'],
    ['?code=1&access_token=secret123&x=1', '?code=1&access_token=[redacted]&x=1'],
    ['{"refresh_token":"r3fr3sh","user":"a"}', '{"refresh_token":"[redacted]","user":"a"}'],
    ['token ghp_abcdefghijklmnopqrstuvwxyz0123', 'token ghp_[redacted]'],
    ['api_key=XYZ', 'api_key=[redacted]'],
    [
      'Incorrect API key provided: sk-proj-AbCdEf0123456789xyz',
      'Incorrect API key provided: sk-[redacted]',
    ],
    ['key sk-or-v1-0123456789abcdef0123 rejected', 'key sk-[redacted] rejected'],
    ['key=AIzaSyA0123456789abcdefghijklmnopqrstu', 'key=AIza[redacted]'],
  ])('маскирует %s', (input, expected) => {
    expect(redactText(input)).toBe(expected);
  });

  it('не трогает обычный текст', () => {
    expect(redactText('Перевод сохранён: 1240 строк')).toBe('Перевод сохранён: 1240 строк');
  });
});

describe('redactValue', () => {
  it('обходит вложенные объекты и массивы', () => {
    expect(redactValue({ url: 'x?access_token=1', list: ['Bearer t'] })).toEqual({
      url: 'x?access_token=[redacted]',
      list: ['Bearer [redacted]'],
    });
  });

  it('маскирует сообщение ошибки, не меняя исходный объект', () => {
    const error = new Error('failed with Bearer t0ken');
    const result = redactValue(error);

    expect(result).toBeInstanceOf(Error);
    expect((result as Error).message).toBe('failed with Bearer [redacted]');
    expect(error.message).toBe('failed with Bearer t0ken');
  });

  it('оставляет числа, null и экземпляры классов как есть', () => {
    const date = new Date(0);
    expect(redactValue(42)).toBe(42);
    expect(redactValue(null)).toBeNull();
    expect(redactValue(date)).toBe(date);
  });
});
