import { describe, expect, it } from 'vitest';
import { buildLocaXml, hasXmlInvalidChars, parseLocaXml, sanitizeLocaText } from './loca-xml';

describe('loca XML', () => {
  it('читает записи с версией и раскрывает разметку', () => {
    const xml = `<?xml version="1.0" encoding="utf-8"?>
<contentList>
  <content contentuid="h1" version="3">Hello &lt;LSTag Tooltip="X"&gt;world&lt;/LSTag&gt; &amp; &#x41;&#66;</content>
  <content version="1" contentuid='h2'></content>
  <content contentuid="h3" version="2"/>
</contentList>`;
    expect(parseLocaXml(xml)).toEqual([
      { uid: 'h1', version: '3', text: 'Hello <LSTag Tooltip="X">world</LSTag> & AB' },
      { uid: 'h2', version: '1', text: '' },
      { uid: 'h3', version: '2', text: '' },
    ]);
  });

  it('сохраняет повторы хэндла в исходном порядке', () => {
    const xml =
      '<contentList><content contentuid="h1" version="1">a</content><content contentuid="h1" version="2">b</content></contentList>';
    expect(parseLocaXml(xml).map((entry) => `${entry.uid}:${entry.version}:${entry.text}`)).toEqual(
      ['h1:1:a', 'h1:2:b'],
    );
  });

  it('без версии — версия 1, без contentuid запись пропускается', () => {
    expect(parseLocaXml('<content contentuid="h1">x</content><content>y</content>')).toEqual([
      { uid: 'h1', version: '1', text: 'x' },
    ]);
  });

  it('запись и чтение дают тот же текст, включая разметку, переносы и \\r', () => {
    const entries = [
      {
        uid: 'h1',
        version: '4',
        text: 'Ур. <LSTag Type="Spell" Tooltip="Fireball">Огненный шар</LSTag>',
      },
      { uid: 'h2', version: '1', text: 'Строка 1\nСтрока 2\r\nСтрока 3 & "кавычки" > <' },
      { uid: 'h3', version: '1', text: '' },
    ];
    expect(parseLocaXml(buildLocaXml(entries))).toEqual(entries);
  });

  it('недопустимые в XML символы находятся и убираются', () => {
    expect(hasXmlInvalidChars('ok\tok\n')).toBe(false);
    expect(hasXmlInvalidChars('bad\u0001')).toBe(true);
    expect(sanitizeLocaText('a\u0000b\u000bc\uFFFE')).toBe('abc');
    expect(
      parseLocaXml(buildLocaXml([{ uid: 'h', version: '1', text: 'a\u0007b' }]))[0]?.text,
    ).toBe('ab');
  });
});
