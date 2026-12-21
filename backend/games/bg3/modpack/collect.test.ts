import { describe, expect, it } from 'vitest';
import { mcmHandle } from '../mcm';
import { collectModpack, textHash, type Bg3ModpackData, type ScannedPak } from './collect';
import type { PakFile, PakScan } from './pak-scan';
import type { VanillaTexts } from './vanilla';

function pak(
  mod: string,
  priority: number,
  files: PakFile[],
  meta: Partial<NonNullable<PakScan['meta']>> | null = null,
  errors: string[] = [],
  passport: PakScan['passport'] = null,
  blueprints: PakScan['blueprints'] = [],
): ScannedPak {
  return {
    mod,
    category: null,
    priority,
    scan: {
      version: 2,
      pak: `D:/mods/${mod}/PAK_FILES/${mod}.pak`,
      size: 1,
      mtimeMs: 1,
      meta:
        meta === null
          ? null
          : { uuid: '', folder: mod, name: mod, author: '', description: '', ...meta },
      files,
      folders: meta === null ? [] : [meta.folder ?? mod],
      blueprints,
      passport,
      errors,
    },
  };
}

const file = (path: string, entries: [string, string, string?][]): PakFile => ({
  path,
  language: /Localization\/([^/]+)\//.exec(path)?.[1]?.toLowerCase() ?? '',
  entries: entries.map(([uid, text, version]) => [uid, text, version ?? '1']),
});

const vanilla: VanillaTexts = {
  english: new Map([
    ['hSame', 'Fireball'],
    ['hOver', 'Original text'],
  ]),
  target: new Map([['hSame', 'Огненный шар']]),
  paths: ['Localization/English/english.loca'],
};
const own = { uuid: '11111111-1111-1111-1111-111111111111', folder: 'Pack_RU' };

describe('строки сборки', () => {
  it('последний загруженный текст действует; совпадающие с игрой пропускаются', () => {
    const result = collectModpack({
      paks: [
        pak(
          'Patch',
          5,
          [file('Mods/A/Localization/English/patch.loca', [['h1', 'Patched', '2']])],
          {
            uuid: 'bbbb',
          },
        ),
        pak(
          'Base',
          9,
          [
            file('Mods/A/Localization/English/a.loca', [
              ['h1', 'Base text'],
              ['hSame', ' Fireball '],
              ['hOver', 'Changed text'],
              ['hEmpty', '  '],
            ]),
          ],
          { uuid: 'aaaa' },
        ),
      ],
      // Base грузится раньше Patch, хотя приоритет MO2 у него выше.
      loadOrder: [{ uuid: 'gustav' }, { uuid: 'aaaa' }, { uuid: 'bbbb' }],
      vanilla,
      targetFolder: 'Russian',
      own,
    });
    expect(result.mods.map((mod) => [mod.name, mod.category])).toEqual([
      ['Base', null],
      ['Patch', null],
    ]);
    expect(result.mods[0]?.fingerprint).toMatch(/^[0-9a-f]{16}$/);
    expect(result.mods[0]?.fingerprint).not.toBe(result.mods[1]?.fingerprint);
    expect(result.units).toEqual([
      {
        key: 'h1',
        text: 'Patched',
        hash: textHash('Patched'),
        version: '2',
        mods: [0, 1],
        vanilla: false,
        native: null,
        official: null,
      },
      {
        key: 'hOver',
        text: 'Changed text',
        hash: textHash('Changed text'),
        version: '1',
        mods: [0],
        vanilla: true,
        native: null,
        official: null,
      },
    ]);
    expect(result.summary).toMatchObject({ strings: 2, vanillaSame: 1, paks: 2, paksWithText: 2 });
  });

  it('меню модов: тексты без строки локализации, blueprint из последнего пака', () => {
    const path = 'Mods/Menu/MCM_blueprint.json';
    const blueprint = (name: string) =>
      JSON.stringify({
        Settings: [
          { Id: 'on', Name: name, Type: 'checkbox' },
          // Хэндл из локализации мода и хэндл игры — уже переведены там.
          { Id: 'loca', Name: 'From loca', Type: 'checkbox', Handles: { NameHandle: 'hLoca' } },
          { Id: 'game', Name: 'Fireball', Type: 'checkbox', Handles: { NameHandle: 'hSame' } },
          // Хэндл есть, строки нет; перевод мода с этим хэндлом — перевод из модов.
          { Id: 'tip', Name: 'Tip', Type: 'checkbox', Handles: { NameHandle: 'hTip' } },
        ],
      });
    const result = collectModpack({
      paks: [
        pak('Old', 1, [], { uuid: 'old' }, [], null, [{ path, text: blueprint('Old name') }]),
        pak(
          'Menu',
          2,
          [
            file('Mods/Menu/Localization/English/menu.loca', [['hLoca', 'From loca']]),
            file('Mods/Menu/Localization/Russian/menu.loca', [['hTip', 'Совет']]),
          ],
          { uuid: 'menu' },
          [],
          null,
          [{ path, text: blueprint('Enable') }],
        ),
        pak('Broken', 3, [], { uuid: 'broken' }, [], null, [
          { path: 'Mods/Broken/MCM_blueprint.json', text: '{ not json' },
        ]),
      ],
      loadOrder: [],
      vanilla,
      targetFolder: 'Russian',
      own,
    });
    const handle = mcmHandle('Menu', 'setting:on.name');
    expect(result.units.map((unit) => [unit.key, unit.text, unit.mods, unit.native?.text])).toEqual(
      [
        ['hLoca', 'From loca', [1], undefined],
        [handle, 'Enable', [1], undefined],
        ['hTip', 'Tip', [1], 'Совет'],
      ],
    );
    expect(result.summary).toMatchObject({ strings: 3, mcm: 2 });
    // Строка локализации, которую показывает меню, — тоже строка меню; у всех — место в меню.
    expect(result.units.map((unit) => [unit.menu?.item, unit.menu?.field])).toEqual([
      ['menu/setting:loca', 'name'],
      ['menu/setting:on', 'name'],
      ['menu/setting:tip', 'name'],
    ]);
    expect((result.data as Bg3ModpackData).mcm).toEqual([
      {
        mod: 1,
        path,
        owner: 'Menu',
        text: blueprint('Enable'),
        keys: [handle, 'hTip'],
        generated: [handle],
        mirror: 'Localization/Russian/ULTIMA_MCM_Menu.loca',
        nativeEntries: null,
        // У пака Menu описание в meta.lsx пустое — переводить нечего.
        description: '',
      },
    ]);
  });

  it('меню модов: описание мода из meta.lsx — придуманный хэндл, «хэндл»-текст — сам ключ', () => {
    const blueprint = JSON.stringify({
      Tabs: [{ TabId: 'party', TabName: 'Party checks', Handles: { NameHandle: 'Party checks' } }],
    });
    const result = collectModpack({
      paks: [
        pak(
          'Fix',
          1,
          [],
          { uuid: 'fix', folder: 'FixStragglers', description: 'Fixes jumps.' },
          [],
          null,
          [{ path: 'Mods/FixStragglers/MCM_blueprint.json', text: blueprint }],
        ),
      ],
      loadOrder: [],
      vanilla,
      targetFolder: 'Russian',
      own,
    });
    const description = mcmHandle('FixStragglers', 'mod.description');
    // MCM ищет строку по «хэндлу» как есть: blueprint ради неё не нужен.
    expect(result.units.map((unit) => [unit.key, unit.text])).toEqual([
      [description, 'Fixes jumps.'],
      ['Party checks', 'Party checks'],
    ]);
    expect((result.data as Bg3ModpackData).mcm?.[0]).toMatchObject({
      generated: [description],
      description: 'Fixes jumps.',
      mirror: 'Localization/Russian/ULTIMA_MCM_FixStragglers.loca',
    });
  });

  it('файл на одном пути в двух паках — берётся последний', () => {
    const path = 'Localization/English/shared.loca';
    const result = collectModpack({
      paks: [
        pak('Old', 1, [
          file(path, [
            ['h1', 'Old'],
            ['h2', 'Only old'],
          ]),
        ]),
        pak('New', 2, [file(path, [['h1', 'New']])]),
      ],
      loadOrder: [],
      vanilla,
      targetFolder: 'Russian',
      own,
    });
    expect(result.units.map((unit) => [unit.key, unit.text])).toEqual([['h1', 'New']]);
    const data = result.data as Bg3ModpackData;
    expect(
      data.sources.map((source) => [source.path, source.mirror, source.entries.length]),
    ).toEqual([[path, 'Localization/Russian/shared.loca', 1]]);
  });

  it('перевод из модов и файл перевода на том же пути', () => {
    const result = collectModpack({
      paks: [
        pak('Mod', 1, [
          file('Mods/M/Localization/English/m.loca', [
            ['h1', 'Hello'],
            ['h2', 'World'],
          ]),
          file('Mods/M/Localization/Russian/m.loca', [['h1', 'Привет', '3']]),
        ]),
        pak('Mod RU', 2, [file('Localization/Russian/other.xml', [['h2', 'Мир']])]),
      ],
      loadOrder: [],
      vanilla,
      targetFolder: 'Russian',
      own,
    });
    expect(result.units.map((unit) => [unit.key, unit.native])).toEqual([
      ['h1', { text: 'Привет', version: '3', mod: 0 }],
      ['h2', { text: 'Мир', version: '1', mod: 1 }],
    ]);
    const data = result.data as Bg3ModpackData;
    expect(data.sources[0]?.native).toBe('Mod / Mod.pak');
    expect(data.index.paths['localization/russian/other.xml']).toBe('Mod RU / Mod RU.pak');
    expect(result.summary).toMatchObject({ native: 2, sourceFiles: 1, nativeFiles: 1 });
  });

  it('свой перевод и перевод сборки из 1.x не читаются; ошибки паков — в итоге', () => {
    const russian = [file('Localization/Russian/x.loca', [['h1', 'Перевод']])];
    const result = collectModpack({
      paks: [
        pak('Mod', 1, [file('Localization/English/x.loca', [['h1', 'Text']])]),
        pak('DIQ_RU', 50, russian, {
          uuid: 'ccfc7905',
          author: 'ULTIMA',
          description: 'Перевод сборки «DIQ». Должен загружаться после всех модов сборки.',
        }),
        pak('Ours', 51, russian, { uuid: own.uuid }),
        pak('Broken', 2, [], null, ['Divine failed']),
      ],
      loadOrder: [],
      vanilla,
      targetFolder: 'Russian',
      own,
    });
    expect(result.summary.previous).toEqual(['DIQ_RU', 'Ours']);
    expect(result.units[0]?.native).toBeNull();
    expect(result.summary).toMatchObject({
      paks: 2,
      errorCount: 1,
      errors: [{ pak: 'Broken / Broken.pak', message: 'Divine failed' }],
    });
  });

  it('пак с паспортом на язык проекта — перевод сборки, не мод; на другой язык — мод', () => {
    const passport = (language: string): NonNullable<PakScan['passport']> => ({
      format: 'ultima-modpack-translation',
      version: 1,
      language,
      modpack: 'DIQ',
      pack: {
        name: 'DIQ_X',
        folder: 'DIQ_X',
        uuid: '0f1e2d3c-4b5a-4968-8776-655443322110',
        build: 1,
        revision: null,
      },
      author: 'Someone',
      createdAt: '2026-12-15T10:00:00.000Z',
      engines: [],
      entries: [],
    });
    const result = collectModpack({
      paks: [
        pak('Mod', 1, [file('Localization/English/x.loca', [['h1', 'Text']])]),
        pak(
          'DIQ_RU',
          2,
          [file('Localization/Russian/x.loca', [['h1', 'Текст']])],
          { uuid: 'r' },
          [],
          passport('ru'),
        ),
        pak(
          'DIQ_DE',
          3,
          [file('Localization/German/x.loca', [['h1', 'Text DE']])],
          { uuid: 'd' },
          [],
          passport('de'),
        ),
      ],
      loadOrder: [],
      vanilla,
      targetFolder: 'Russian',
      own,
    });
    expect(result.summary.previous).toEqual(['DIQ_RU']);
    expect(result.passports.map((item) => [item.mod, item.passport.language])).toEqual([
      ['DIQ_RU', 'ru'],
    ]);
    expect(result.units[0]?.native).toBeNull();
    expect(result.summary.paks).toBe(2);
  });

  it('файлы локализации в нескольких паках считаются; есть ли порядок загрузки', () => {
    const path = 'Localization/English/shared.loca';
    const result = collectModpack({
      paks: [
        pak('A', 1, [
          file(path, [['h1', 'A']]),
          file('Localization/English/a.loca', [['h2', 'x']]),
        ]),
        pak('B', 2, [file(path, [['h1', 'B']])]),
      ],
      loadOrder: [],
      vanilla,
      targetFolder: 'Russian',
      own,
    });
    expect(result.summary).toMatchObject({ loadOrder: false, conflicts: 1 });
  });
});
