import { describe, expect, it } from 'vitest';
import { placeAfterOriginal, type ModuleEntry } from './modsettings';

// Формат как у игры Patch 8: 4 пробела, `/>` без пробела, LF.
const entry = (folder: string, name: string, uuid: string): string =>
  [
    '                        <node id="ModuleShortDesc">',
    `                            <attribute id="Folder" type="LSString" value="${folder}"/>`,
    '                            <attribute id="MD5" type="LSString" value=""/>',
    `                            <attribute id="Name" type="LSString" value="${name}"/>`,
    '                            <attribute id="PublishHandle" type="uint64" value="0"/>',
    `                            <attribute id="UUID" type="guid" value="${uuid}"/>`,
    '                            <attribute id="Version64" type="int64" value="36028797018963968"/>',
    '                        </node>',
  ].join('\n');

const file = (...entries: string[]): string =>
  [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<save>',
    '    <version major="4" minor="8" revision="0" build="700"/>',
    '    <region id="ModuleSettings">',
    '        <node id="root">',
    '            <children>',
    '                <node id="Mods">',
    '                    <children>',
    ...entries,
    '                    </children>',
    '                </node>',
    '            </children>',
    '        </node>',
    '    </region>',
    '</save>',
    '',
  ].join('\n');

const GUSTAV = entry('GustavX', 'GustavX', 'cb555efe-2d9e-131f-8195-a89329d218ea');
const ORIGINAL_UUID = '88fadf2c-152d-404e-b863-c12273559e1c';
const ORIGINAL = entry('Artificer', 'Artificer', ORIGINAL_UUID);
const OTHER = entry('Other', 'Other', '11111111-1111-4111-8111-111111111111');
const TRANSLATION: ModuleEntry = {
  folder: 'Artificer_RU',
  md5: '',
  name: 'Artificer_RU',
  publishHandle: '0',
  uuid: '22222222-2222-4222-8222-222222222222',
  version64: '75153818781745152',
};
const TRANSLATION_BLOCK = [
  '                        <node id="ModuleShortDesc">',
  '                            <attribute id="Folder" type="LSString" value="Artificer_RU"/>',
  '                            <attribute id="MD5" type="LSString" value=""/>',
  '                            <attribute id="Name" type="LSString" value="Artificer_RU"/>',
  '                            <attribute id="PublishHandle" type="uint64" value="0"/>',
  '                            <attribute id="UUID" type="guid" value="22222222-2222-4222-8222-222222222222"/>',
  '                            <attribute id="Version64" type="int64" value="75153818781745152"/>',
  '                        </node>',
].join('\n');

describe('modsettings.lsx: перевод после оригинала', () => {
  it('добавляет запись сразу после оригинала, остальное байт в байт', () => {
    const before = file(GUSTAV, ORIGINAL, OTHER);
    const result = placeAfterOriginal(before, TRANSLATION, ORIGINAL_UUID);
    expect(result.status).toBe('added');
    expect(result.xml).toBe(file(GUSTAV, ORIGINAL, TRANSLATION_BLOCK, OTHER));
  });

  it('повторная установка — без изменений; новая версия — обновление на месте', () => {
    const installed = file(GUSTAV, ORIGINAL, TRANSLATION_BLOCK, OTHER);
    expect(placeAfterOriginal(installed, TRANSLATION, ORIGINAL_UUID)).toEqual({
      xml: installed,
      status: 'unchanged',
    });
    const renamed = placeAfterOriginal(
      installed,
      { ...TRANSLATION, name: 'Artificer "RU" & co' },
      ORIGINAL_UUID,
    );
    expect(renamed.status).toBe('updated');
    expect(renamed.xml).toContain('value="Artificer &quot;RU&quot; &amp; co"');
    expect(renamed.xml.replace('Artificer &quot;RU&quot; &amp; co', 'Artificer_RU')).toBe(
      installed,
    );
  });

  it('запись перевода не на месте переносится к оригиналу', () => {
    const before = placeAfterOriginal(
      file(GUSTAV, TRANSLATION_BLOCK, ORIGINAL, OTHER),
      TRANSLATION,
      ORIGINAL_UUID,
    );
    expect(before).toEqual({
      xml: file(GUSTAV, ORIGINAL, TRANSLATION_BLOCK, OTHER),
      status: 'moved',
    });
    const after = placeAfterOriginal(
      file(GUSTAV, ORIGINAL, OTHER, TRANSLATION_BLOCK),
      TRANSLATION,
      ORIGINAL_UUID,
    );
    expect(after).toEqual({
      xml: file(GUSTAV, ORIGINAL, TRANSLATION_BLOCK, OTHER),
      status: 'moved',
    });
  });

  it('оригинала нет в порядке загрузки — файл не меняется', () => {
    const only = file(GUSTAV);
    expect(placeAfterOriginal(only, TRANSLATION, ORIGINAL_UUID)).toEqual({
      xml: only,
      status: 'not-listed',
    });
    const empty = file().replace(
      '                <node id="Mods">\n                    <children>\n                    </children>\n                </node>',
      '                <node id="Mods" />',
    );
    expect(placeAfterOriginal(empty, TRANSLATION, ORIGINAL_UUID).status).toBe('not-listed');
  });

  it('у оригинала нет meta.lsx — перевод в конец списка, повтор обновляет на месте', () => {
    const added = placeAfterOriginal(file(GUSTAV, OTHER), TRANSLATION, null);
    expect(added).toEqual({ xml: file(GUSTAV, OTHER, TRANSLATION_BLOCK), status: 'added' });
    expect(placeAfterOriginal(added.xml, TRANSLATION, null).status).toBe('unchanged');
    const updated = placeAfterOriginal(added.xml, { ...TRANSLATION, version64: '1' }, null);
    expect(updated.status).toBe('updated');
    expect(updated.xml).toBe(added.xml.replace('value="75153818781745152"', 'value="1"'));
  });

  it('CRLF и регистр UUID сохраняются', () => {
    const crlf = file(GUSTAV, entry('Artificer', 'Artificer', ORIGINAL_UUID.toUpperCase())).replace(
      /\n/g,
      '\r\n',
    );
    const result = placeAfterOriginal(crlf, TRANSLATION, ORIGINAL_UUID);
    expect(result.status).toBe('added');
    expect(result.xml.replace(/\r\n/g, '')).not.toContain('\n');
    expect(result.xml).toContain('value="Artificer_RU"/>\r\n');
  });

  it('чужой мод с той же папкой — конфликт; старый формат ModOrder не трогаем', () => {
    const taken = file(
      GUSTAV,
      ORIGINAL,
      entry('Artificer_RU', 'Someone else', '33333333-3333-4333-8333-333333333333'),
    );
    expect(() => placeAfterOriginal(taken, TRANSLATION, ORIGINAL_UUID)).toThrow(
      expect.objectContaining({
        code: 'CONFLICT',
        details: expect.objectContaining({ reason: 'folder-taken' }),
      }),
    );
    const old = file(GUSTAV, ORIGINAL).replace(
      '<node id="Mods">',
      '<node id="ModOrder"><children /></node><node id="Mods">',
    );
    expect(() => placeAfterOriginal(old, TRANSLATION, ORIGINAL_UUID)).toThrow(
      expect.objectContaining({ code: 'UNSUPPORTED_FORMAT' }),
    );
  });
});
