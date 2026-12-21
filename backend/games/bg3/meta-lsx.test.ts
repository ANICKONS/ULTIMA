import { describe, expect, it } from 'vitest';
import { toLarianFolder } from './folder';
import {
  buildInfoJson,
  buildTranslationMetaLsx,
  decodeVersion64,
  dependencyUuidType,
  encodeVersion64,
  parseDependencies,
  parseMetaLsx,
  type ModuleInfo,
} from './meta-lsx';

const SOURCE = `<?xml version="1.0" encoding="utf-8"?>
<save>
  <version major="4" minor="7" revision="1" build="3" />
  <region id="Config">
    <node id="root">
      <children>
        <node id="Dependencies" />
        <node id="ModuleInfo">
          <attribute id="Author" type="LSString" value="Some &amp; One" />
          <attribute id="Description" type="LSString" value="Adds &quot;stuff&quot;" />
          <attribute id="Folder" type="LSString" value="Homebrew" />
          <attribute id="MD5" type="LSString" value="abc123" />
          <attribute id="Name" type="LSString" value="Homebrew Spells" />
          <attribute id="PublishHandle" type="uint64" value="4242" />
          <attribute id="UUID" type="FixedString" value="11111111-2222-3333-4444-555555555555" />
          <attribute id="Version64" type="int64" value="36028797018963969" />
          <children>
            <node id="PublishVersion">
              <attribute id="Version64" type="int64" value="1" />
            </node>
          </children>
        </node>
      </children>
    </node>
  </region>
</save>`;

const UUID = '9b2f1c3e-5d4a-4e6b-8c7d-1e2f3a4b5c6d';

describe('meta.lsx', () => {
  it('читает атрибуты ModuleInfo, а не вложенных узлов, и заголовок save', () => {
    expect(parseMetaLsx(SOURCE)).toEqual({
      name: 'Homebrew Spells',
      author: 'Some & One',
      description: 'Adds "stuff"',
      folder: 'Homebrew',
      uuid: '11111111-2222-3333-4444-555555555555',
      version64: '36028797018963969',
      md5: 'abc123',
      publishHandle: '4242',
      saveVersion: { major: 4, minor: 7, revision: 1, build: 3 },
    });
    expect(parseMetaLsx('<save></save>')).toBeNull();
  });

  it('Version64 кодируется и раскодируется', () => {
    expect(encodeVersion64(1, 0, 0, 0)).toBe('36028797018963968');
    expect(decodeVersion64(encodeVersion64(2, 3, 4, 5))).toBe('2.3.4.5');
    expect(decodeVersion64('мусор')).toBe('0.0.0.0');
  });

  it('meta.lsx перевода: зависимость от оригинала, его save и Version64, экранирование', () => {
    const original = parseMetaLsx(SOURCE) as ModuleInfo;
    const xml = buildTranslationMetaLsx({
      name: 'Homebrew Spells <RU> & "co"',
      folder: 'Homebrew_Spells_RU',
      uuid: UUID,
      author: 'Переводчик',
      description: 'Перевод мода',
      version64: original.version64,
      saveVersion: original.saveVersion,
      dependency: original,
    });
    const meta = parseMetaLsx(xml);
    expect(meta?.name).toBe('Homebrew Spells <RU> & "co"');
    expect(meta?.folder).toBe('Homebrew_Spells_RU');
    expect(meta?.uuid).toBe(UUID);
    expect(meta?.version64).toBe('36028797018963969');
    expect(meta?.publishHandle).toBe('0');
    expect(meta?.saveVersion).toEqual({ major: 4, minor: 7, revision: 1, build: 3 });
    expect(parseDependencies(xml)).toEqual(['11111111-2222-3333-4444-555555555555']);
    // Тип UUID зависимости — по заголовку: не тот — игра не находит зависимость, и перевод
    // пропадает из меню «Моды» (проверено в игре). Новый заголовок — guid, как у самих модов.
    expect(xml).toContain(
      '<attribute id="UUID" type="guid" value="11111111-2222-3333-4444-555555555555" />',
    );
    expect(xml).toContain('<attribute id="PublishHandle" type="uint64" value="4242" />');
    expect(xml).toContain('<attribute id="MD5" type="LSString" value="abc123" />');
    // Старый заголовок (4.0.6.5): guid игра читает с переставленными байтами — FixedString.
    const old = buildTranslationMetaLsx({
      name: 'X',
      folder: 'X',
      uuid: UUID,
      author: '',
      description: '',
      version64: original.version64,
      saveVersion: { major: 4, minor: 0, revision: 6, build: 5 },
      dependency: original,
    });
    expect(old).toContain(
      '<attribute id="UUID" type="FixedString" value="11111111-2222-3333-4444-555555555555" />',
    );
    expect(parseDependencies(old)).toEqual(['11111111-2222-3333-4444-555555555555']);
    expect(dependencyUuidType({ major: 4, minor: 8, revision: 0, build: 500 })).toBe('guid');
    expect(dependencyUuidType({ major: 4, minor: 0, revision: 9, build: 331 })).toBe('FixedString');
  });

  it('без оригинала зависимостей нет; неверный UUID и папка отклоняются', () => {
    const base = {
      name: 'X',
      folder: 'X',
      uuid: UUID,
      author: '',
      description: '',
      version64: 'bad',
      saveVersion: { major: 4, minor: 8, revision: 0, build: 500 },
      dependency: null,
    };
    const xml = buildTranslationMetaLsx(base);
    expect(parseDependencies(xml)).toEqual([]);
    expect(parseMetaLsx(xml)?.version64).toBe('36028797018963968');
    expect(() => buildTranslationMetaLsx({ ...base, uuid: 'not-a-uuid' })).toThrow();
    expect(() => buildTranslationMetaLsx({ ...base, folder: 'Bad Folder' })).toThrow();
  });

  it('info.json для BG3 Mod Manager', () => {
    const original = parseMetaLsx(SOURCE) as ModuleInfo;
    const info = buildInfoJson(
      {
        name: 'N',
        folder: 'F',
        uuid: UUID,
        author: 'A',
        description: 'D',
        version64: '36028797018963968',
      },
      original,
      new Date('2026-12-01T00:00:00Z'),
    ) as { Mods: Record<string, unknown>[] };
    expect(info.Mods[0]).toMatchObject({
      Name: 'N',
      Folder: 'F',
      UUID: UUID,
      Group: UUID,
      Version: '1.0.0.0',
      Created: '2026-12-01T00:00:00.000Z',
      Dependencies: [
        {
          UUID: '11111111-2222-3333-4444-555555555555',
          Folder: 'Homebrew',
          Name: 'Homebrew Spells',
          MD5: 'abc123',
          PublishHandle: '4242',
          Version64: '36028797018963969',
        },
      ],
    });
  });
});

describe('папка мода', () => {
  it('латиница — как в 1.x, кириллица — транслитом, пустое имя — по UUID', () => {
    expect(toLarianFolder('Homebrew Spells_RU', UUID)).toBe('Homebrew_Spells_RU');
    expect(toLarianFolder('Заклинания_RU', UUID)).toBe('Zaklinaniya_RU');
    expect(toLarianFolder('Щит ёжика', UUID)).toBe('Shchit_ezhika');
    expect(toLarianFolder('★★★', UUID)).toBe('Translation_9b2f1c3e');
    expect(toLarianFolder('a'.repeat(100), UUID)).toHaveLength(64);
  });
});
