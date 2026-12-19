import { describe, expect, it } from 'vitest';
import { bg3Pipeline } from './pipeline';

describe('обмен строками BG3 (XML Larian)', () => {
  const exchange = bg3Pipeline.exchange;

  it('экспорт → импорт возвращает те же строки с разметкой и переносами', () => {
    expect(exchange).toBeDefined();
    const strings = [
      { key: 'h1aaa', text: 'Gain <LSTag Tooltip="Adv">advantage</LSTag> & [1]\nnext' },
      { key: 'h2bbb', text: 'Кавычки "и" апостроф\'' },
    ];
    const xml = exchange?.build(strings) ?? '';
    expect(xml).toContain('<content contentuid="h1aaa" version="1">');
    expect(xml).toContain('&lt;LSTag');
    expect(exchange?.parse(xml)).toEqual(strings);
  });

  it('недопустимые в XML символы не попадают в файл', () => {
    const xml = exchange?.build([{ key: 'h1', text: 'bad\u0001char' }]) ?? '';
    expect(xml).not.toContain('\u0001');
    expect(exchange?.parse(xml)[0]?.key).toBe('h1');
  });
});
