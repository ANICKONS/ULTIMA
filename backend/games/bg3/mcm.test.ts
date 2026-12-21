import { describe, expect, it } from 'vitest';
import {
  blueprintStrings,
  localizeBlueprint,
  mcmHandle,
  menuAuthorRequest,
  mcmLocaPath,
  mcmOwner,
  parseBlueprint,
} from './mcm';

/** Хэндлы вида Larian: `h` и 36 знаков. */
const EXISTING = 'h0d3c2b1a49f84e6c9b7a5d4e3f2a1b0cg001';
const SIZE = 'h0d3c2b1a49f84e6c9b7a5d4e3f2a1b0cg002';
const SMALL = 'h0d3c2b1a49f84e6c9b7a5d4e3f2a1b0cg003';

const BLUEPRINT = {
  SchemaVersion: 1,
  ModName: 'Better Camp',
  ModDescription: 'Camp tweaks',
  Tabs: [
    {
      TabId: 'general',
      TabName: 'General',
      Sections: [
        {
          SectionId: 'main',
          SectionName: 'Main options',
          SectionDescription: 'What the mod changes',
          Settings: [
            {
              Id: 'enabled',
              Name: 'Enable the mod',
              Type: 'checkbox',
              Default: true,
              Tooltip: 'Turns everything on',
            },
            {
              Id: 'mode',
              Name: 'Mode',
              Type: 'enum',
              Default: 'Fast',
              Options: { Choices: ['Fast', 'Slow'] },
            },
          ],
        },
      ],
    },
    {
      Id: 'advanced',
      Name: 'Advanced',
      Description: 'For experts',
      Handles: { NameHandle: EXISTING },
      Tabs: [
        {
          TabId: 'debug',
          TabName: 'Debug',
          Settings: [
            {
              Id: 'reset',
              Name: 'Reset',
              Type: 'event_button',
              Options: {
                Label: 'Reset now',
                ConfirmDialog: { Title: 'Sure?', Message: 'This resets all.' },
              },
            },
            {
              Id: 'dynamic',
              Name: 'Dynamic list',
              Type: 'enum',
              Options: { Choices: ['A', 'B'], Dynamic: true },
            },
            { Id: 'note', Type: 'text', Default: 'Value, not text' },
          ],
        },
      ],
    },
    { TabId: 'broken' },
  ],
};

describe('MCM: тексты blueprint', () => {
  it('папка мода, путь локализации, хэндл в виде Larian и одинаковый от раза к разу', () => {
    expect(mcmOwner('Mods/BetterCamp/MCM_blueprint.json')).toBe('BetterCamp');
    expect(mcmOwner('Mods/BetterCamp/ScriptExtender/MCM_blueprint.json')).toBeNull();
    expect(mcmLocaPath('BetterCamp', 'Russian')).toBe(
      'Localization/Russian/ULTIMA_MCM_BetterCamp.loca',
    );
    const handle = mcmHandle('BetterCamp', 'setting:enabled.name');
    expect(handle).toMatch(/^h[0-9a-f]{8}g[0-9a-f]{4}g[0-9a-f]{4}g[0-9a-f]{4}g[0-9a-f]{12}$/);
    expect(mcmHandle('bettercamp', 'setting:enabled.name')).toBe(handle);
    expect(mcmHandle('BetterCamp', 'setting:enabled.tooltip')).not.toBe(handle);
  });

  it('вкладки, разделы, настройки, варианты списка и кнопка; значения не трогаются', () => {
    const strings = blueprintStrings(BLUEPRINT, 'BetterCamp');
    expect(strings.map((item) => [item.text, item.generated])).toEqual([
      ['Camp tweaks', true],
      ['General', true],
      ['Main options', true],
      ['What the mod changes', true],
      ['Enable the mod', true],
      ['Turns everything on', true],
      ['Mode', true],
      ['Fast', true],
      ['Slow', true],
      ['Advanced', false],
      ['For experts', true],
      ['Debug', true],
      ['Reset', true],
      ['Reset now', true],
      ['Sure?', true],
      ['This resets all.', true],
      ['Dynamic list', true],
    ]);
    expect(strings.find((item) => item.text === 'Advanced')?.key).toBe(EXISTING);
    expect(strings.find((item) => item.text === 'Fast')?.key).toBe(
      mcmHandle('BetterCamp', 'setting:mode.choice:Fast'),
    );
    // Имя мода, значения и элемент без имени — не тексты меню.
    const texts = strings.map((item) => item.text);
    expect(texts).not.toContain('Better Camp');
    expect(texts).not.toContain('Value, not text');
    expect(texts).not.toContain('A');
  });

  it('у каждой строки — место в меню: элемент, вкладки и разделы над ним, поле и порядок', () => {
    const strings = blueprintStrings(BLUEPRINT, 'BetterCamp');
    const place = (text: string) => strings.find((item) => item.text === text)?.menu;
    expect(place('Camp tweaks')).toEqual({
      kind: 'mod',
      item: 'bettercamp/mod',
      name: null,
      path: [],
      pathKinds: [],
      field: 'description',
      order: 0,
      // В blueprint у описания нет хэндла: перевести его можно только своим blueprint.
      noHandle: true,
    });
    expect(place('General')).toMatchObject({
      kind: 'tab',
      name: 'General',
      path: [],
      field: 'name',
    });
    expect(place('What the mod changes')).toMatchObject({
      kind: 'section',
      item: 'bettercamp/section:main',
      name: 'Main options',
      path: ['General'],
      field: 'description',
    });
    expect(place('Turns everything on')).toMatchObject({
      kind: 'setting',
      item: 'bettercamp/setting:enabled',
      name: 'Enable the mod',
      path: ['General', 'Main options'],
      field: 'tooltip',
    });
    expect(place('Slow')).toMatchObject({
      item: 'bettercamp/setting:mode',
      name: 'Mode',
      field: 'choice',
      choice: { index: 2, count: 2 },
    });
    expect(place('Reset now')).toMatchObject({ path: ['Advanced', 'Debug'], field: 'label' });
    // Что над строкой — вкладка или раздел: вкладка во вкладке, раздел во вкладке.
    expect(place('Reset now')?.pathKinds).toEqual(['tab', 'tab']);
    expect(place('Turns everything on')?.pathKinds).toEqual(['tab', 'section']);
    expect(place('Sure?')?.field).toBe('confirm-title');
    expect(place('This resets all.')?.field).toBe('confirm-message');
    // Порядок — как в меню; у полей одной настройки один элемент.
    expect(strings.map((item) => item.menu.order)).toEqual(strings.map((_, index) => index));
    expect(
      new Set(strings.filter((item) => item.menu.name === 'Mode').map((item) => item.menu.item)),
    ).toEqual(new Set(['bettercamp/setting:mode']));
  });

  it('blueprint с хэндлами: только недостающие, значения и прежние хэндлы на месте', () => {
    const text = localizeBlueprint(BLUEPRINT, 'BetterCamp');
    expect(text).not.toBeNull();
    const localized = parseBlueprint(text ?? '') as typeof BLUEPRINT & Record<string, unknown>;
    const handle = (place: string) => mcmHandle('BetterCamp', place);
    expect(localized.Handles).toEqual({ DescriptionHandle: handle('mod.description') });
    const general = localized.Tabs[0] as unknown as {
      Handles: unknown;
      Sections: { Settings: Record<string, unknown>[] }[];
    };
    expect(general.Handles).toEqual({ NameHandle: handle('tab:general.name') });
    const [enabled, mode] = general.Sections[0]?.Settings ?? [];
    expect(enabled).toMatchObject({
      Default: true,
      Handles: {
        NameHandle: handle('setting:enabled.name'),
        TooltipHandle: handle('setting:enabled.tooltip'),
      },
    });
    expect(mode).toMatchObject({
      Default: 'Fast',
      Options: { Choices: ['Fast', 'Slow'] },
      Handles: {
        ChoicesHandles: [handle('setting:mode.choice:Fast'), handle('setting:mode.choice:Slow')],
      },
    });
    const advanced = localized.Tabs[1] as unknown as {
      Handles: unknown;
      Tabs: { Settings: Record<string, unknown>[] }[];
    };
    expect(advanced.Handles).toEqual({
      NameHandle: EXISTING,
      DescriptionHandle: handle('tab:advanced.description'),
    });
    expect(advanced.Tabs[0]?.Settings[0]).toMatchObject({
      Handles: {
        NameHandle: handle('setting:reset.name'),
        EventButtonHandles: {
          LabelHandle: handle('setting:reset.label'),
          ConfirmDialogHandles: {
            TitleHandle: handle('setting:reset.confirm.Title'),
            MessageHandle: handle('setting:reset.confirm.Message'),
          },
        },
      },
    });
    // Хэндлы, которые придумал blueprint, — те же, что у строк.
    const keys = new Set(blueprintStrings(BLUEPRINT, 'BetterCamp').map((item) => item.key));
    expect(blueprintStrings(localized, 'BetterCamp').every((item) => keys.has(item.key))).toBe(
      true,
    );
    expect(blueprintStrings(localized, 'BetterCamp').some((item) => item.generated)).toBe(false);
    // Добавлять нечего — свой blueprint не нужен; оригинал не меняется.
    expect(localizeBlueprint(localized, 'BetterCamp')).toBeNull();
    expect(BLUEPRINT.Tabs[0]).not.toHaveProperty('Handles');
  });

  it('ChoicesHandles не той длины MCM не берёт: строим заново', () => {
    const blueprint = {
      Settings: [
        {
          Id: 'size',
          Name: 'Size',
          Type: 'radio',
          Options: { Choices: ['Small', 'Big'] },
          Handles: { NameHandle: SIZE, ChoicesHandles: [SMALL] },
        },
      ],
    };
    const strings = blueprintStrings(blueprint, 'Mod');
    expect(strings.map((item) => item.generated)).toEqual([false, true, true]);
    const localized = parseBlueprint(localizeBlueprint(blueprint, 'Mod') ?? '');
    expect(localized?.Settings).toMatchObject([
      {
        Handles: {
          NameHandle: SIZE,
          ChoicesHandles: [
            mcmHandle('Mod', 'setting:size.choice:Small'),
            mcmHandle('Mod', 'setting:size.choice:Big'),
          ],
        },
      },
    ]);
  });

  it('«хэндл»-текст — сам ключ строки, описанию из meta.lsx хэндл придумывается', () => {
    const blueprint = {
      Tabs: [
        // Так у Fix Stragglers: вместо хэндла — сам текст. MCM ищет строку по нему как есть.
        { TabId: 'party', TabName: 'Party checks', Handles: { NameHandle: 'Party checks' } },
        // Ключ не влезает в .loca — хэндл придумывается.
        { TabId: 'long', TabName: 'Long', Handles: { NameHandle: 'x'.repeat(64) } },
      ],
    };
    const context = { description: 'Fixes stragglers.' };
    const strings = blueprintStrings(blueprint, 'Mod', context);
    expect(strings.map((item) => [item.text, item.key, item.generated])).toEqual([
      ['Fixes stragglers.', mcmHandle('Mod', 'mod.description'), true],
      ['Party checks', 'Party checks', false],
      ['Long', mcmHandle('Mod', 'tab:long.name'), true],
    ]);
    expect(strings[0]?.menu).toMatchObject({ kind: 'mod', field: 'description' });
    const generated = new Set(strings.filter((item) => item.generated).map((item) => item.key));
    const localized = parseBlueprint(
      localizeBlueprint(blueprint, 'Mod', { description: context.description, generated }) ?? '',
    );
    // Описание MCM берёт из meta.lsx: в blueprint — только хэндл, без своего ModDescription.
    expect(localized?.Handles).toEqual({ DescriptionHandle: mcmHandle('Mod', 'mod.description') });
    expect(localized).not.toHaveProperty('ModDescription');
    expect(localized?.Tabs).toEqual([
      { TabId: 'party', TabName: 'Party checks', Handles: { NameHandle: 'Party checks' } },
      {
        TabId: 'long',
        TabName: 'Long',
        Handles: { NameHandle: mcmHandle('Mod', 'tab:long.name') },
      },
    ]);
    // Только «хэндлы»-тексты и описания нет — свой blueprint не нужен.
    expect(localizeBlueprint({ Tabs: blueprint.Tabs.slice(0, 1) }, 'Mod')).toBeNull();
    // Своё описание в blueprint главнее; пустое прячет описание — переводить нечего.
    const texts = (value: Record<string, unknown>) =>
      blueprintStrings(value, 'Mod', { description: 'Meta' }).map((item) => item.text);
    expect(texts({ ModDescription: 'Own' })).toEqual(['Own']);
    expect(texts({ ModDescription: '' })).toEqual([]);
    expect(texts({ ModDescription: null })).toEqual(['Meta']);
  });

  it('просьба к автору: исправленный файл и письмо — Handles каждого элемента и английские строки', () => {
    const blueprint = {
      Tabs: [
        // «Хэндл»-текст MCM находит сам: о нём не просим.
        { TabId: 'party', TabName: 'Party checks', Handles: { NameHandle: 'Party checks' } },
        {
          TabId: 'main',
          TabName: 'Main',
          Settings: [
            {
              Id: 'on',
              Name: 'Enable',
              Tooltip: 'Tip',
              Type: 'checkbox',
              Handles: { TooltipHandle: 'hTip' },
            },
          ],
        },
      ],
    };
    const description = 'Fixes <b>stragglers</b>.';
    const request = menuAuthorRequest(blueprint, 'Mod', {
      description,
      mod: 'Fix Stragglers',
      language: 'ru',
    });
    expect(request?.strings).toBe(3);
    // Файл — тот же, что ложится в пак перевода.
    expect(parseBlueprint(request?.file ?? '')).toEqual(
      parseBlueprint(localizeBlueprint(blueprint, 'Mod', { description }) ?? ''),
    );
    const letter = request?.letter ?? '';
    const handle = (place: string) => mcmHandle('Mod', place);
    expect(letter).toContain("I'm translating Fix Stragglers into Russian. 3 texts");
    expect(letter).toContain(
      `Top level of the file (mod description):\n"Handles": {\n  "DescriptionHandle": "${handle('mod.description')}"\n}`,
    );
    expect(letter).toContain(
      `Tab "Main" (id "main"):\n"Handles": {\n  "NameHandle": "${handle('tab:main.name')}"\n}`,
    );
    // Handles элемента целиком: прежний хэндл подсказки остаётся рядом с новым.
    expect(letter).toContain(
      `Setting "Enable" (id "on"):\n"Handles": {\n  "TooltipHandle": "hTip",\n  "NameHandle": "${handle('setting:on.name')}"\n}`,
    );
    // Английские строки — по желанию; разметка экранирована, как в файле локализации.
    expect(letter).toContain(
      `<content contentuid="${handle('mod.description')}" version="1">Fixes &lt;b&gt;stragglers&lt;/b&gt;.</content>`,
    );
    expect(letter).not.toContain('Party checks');
    // Одна строка — в единственном числе; язык — по-английски.
    const one = menuAuthorRequest({ Settings: [{ Id: 'a', Name: 'A', Type: 'checkbox' }] }, 'M', {
      mod: 'M',
      language: 'de',
    });
    expect(one?.letter).toContain('into German. One text in MCM_blueprint.json has no');
    // Хэндлы везде — просить не о чем.
    expect(
      menuAuthorRequest({ Tabs: blueprint.Tabs.slice(0, 1) }, 'Mod', { mod: 'X', language: 'ru' }),
    ).toBeNull();
  });

  it('не JSON и не объект — null; BOM не мешает', () => {
    expect(parseBlueprint('{ "Tabs": [ }')).toBeNull();
    expect(parseBlueprint('[1, 2]')).toBeNull();
    expect(parseBlueprint('\uFEFF{"SchemaVersion": 1}')).toEqual({ SchemaVersion: 1 });
  });
});
