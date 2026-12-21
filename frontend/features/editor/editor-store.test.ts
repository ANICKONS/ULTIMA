import { describe, expect, it } from 'vitest';
import type { MenuPlace } from '@shared/mod-menu';
import type { Project } from '@shared/projects';
import { createEditorStore, FLASH_MS } from './editor-store';
import { findIssues, issueDetails, splitSearch, tokenize } from './markup';

const PROJECT: Project = {
  schemaVersion: 4,
  id: '0c1d2e3f-4a5b-4c6d-8e7f-001122334455',
  gameId: 'bg3',
  revision: 3,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  source: { path: 'D:\\Mods\\Mod.pak', format: 'pak', sha256: null, size: null, entry: null },
  target: { language: 'ru' },
  meta: { name: 'Mod_RU', author: 'A', description: '', uuid: 'u' },
  translations: { h1: 'Один', gone: 'Старый', h3: '' },
  rows: { bookmarked: ['h2', 'old'], hidden: [], technical: {}, machine: [] },
  custom: [],
  stats: { total: 3, translated: 1 },
};

const STRINGS = [
  { key: 'h1', text: 'One' },
  { key: 'h2', text: 'Two [1]' },
  { key: 'h3', text: 'Three' },
];

function setup() {
  const queue: (() => void)[] = [];
  const store = createEditorStore({
    strings: STRINGS,
    project: PROJECT,
    schedule: (run) => queue.push(run),
  });
  const flush = () => {
    while (queue.length > 0) queue.shift()?.();
  };
  return { store, flush };
}

describe('editor store', () => {
  it('раскладывает запись: переводы, пометки, счётчики', () => {
    const { store } = setup();
    expect(store.getRow('h1')).toMatchObject({ number: 1, text: 'Один', translated: true });
    expect(store.getRow('h2')).toMatchObject({ bookmarked: true, translated: false });
    expect(store.getSummary()).toMatchObject({
      dirty: false,
      total: 3,
      translated: 1,
      counts: { all: 3, untranslated: 2, bookmarked: 1, hidden: 0, issues: 0 },
    });
  });

  it('ввод: строка узнаёт сразу, сводка — после кадра, счётчики ±1, замечания', () => {
    const { store, flush } = setup();
    let rowCalls = 0;
    let summaryCalls = 0;
    store.subscribeRow('h2', () => (rowCalls += 1));
    store.subscribe(() => (summaryCalls += 1));
    store.setText('h2', 'Д');
    store.setText('h2', 'Два');
    expect(rowCalls).toBe(2);
    expect(store.getRow('h2')).toMatchObject({ text: 'Два', issues: ['placeholders'] });
    expect(summaryCalls).toBe(0);
    flush();
    expect(summaryCalls).toBe(1);
    expect(store.getSummary()).toMatchObject({
      dirty: true,
      translated: 2,
      counts: { untranslated: 1, issues: 1 },
    });
    store.setText('h2', 'Два [1]');
    store.setText('h1', '   ');
    flush();
    expect(store.getSummary()).toMatchObject({
      translated: 1,
      counts: { untranslated: 2, issues: 0 },
    });
  });

  it('«Без перевода» — снимок: переведённая строка остаётся в списке до смены фильтра', () => {
    const { store } = setup();
    store.setFilter('untranslated');
    expect(store.getScope()).toEqual(['h2', 'h3']);
    store.setText('h2', 'Два [1]');
    expect(store.getScope()).toEqual(['h2', 'h3']);
    store.setFilter('untranslated');
    expect(store.getScope()).toEqual(['h3']);
  });

  it('скрытие убирает строку из «Все» и из счёта без перевода', () => {
    const { store, flush } = setup();
    const before = store.getScope();
    store.toggleHidden('h2');
    expect(store.getScope()).toEqual(['h1', 'h3']);
    expect(store.getScope()).not.toBe(before);
    flush();
    expect(store.getSummary().counts).toMatchObject({
      all: 2,
      hidden: 1,
      untranslated: 1,
      bookmarked: 0,
    });
    store.setFilter('hidden');
    expect(store.getScope()).toEqual(['h2']);
  });

  it('ввод текста не пересобирает список строк', () => {
    const { store } = setup();
    const scope = store.getScope();
    store.setText('h3', 'Три');
    expect(store.getScope()).toBe(scope);
  });

  it('сериализация — полная замена; чужие ключи и пометки сохраняются', () => {
    const { store } = setup();
    store.setText('h1', '');
    store.setText('h3', 'Три');
    const changes = store.serialize();
    expect(changes.translations).toEqual({ gone: 'Старый', h3: 'Три' });
    expect(changes.rows.bookmarked).toEqual(['h2', 'old']);
  });

  it('обмен строками: экспорт — перевод или оригинал; импорт берёт только новые переводы', () => {
    const { store } = setup();
    expect(store.exportStrings()).toEqual([
      { key: 'h1', text: 'Один' },
      { key: 'h2', text: 'Two [1]' },
      { key: 'h3', text: 'Three' },
    ]);
    const result = store.applyImported([
      { key: 'h1', text: 'Один' },
      { key: 'h2', text: 'Два [1]' },
      { key: 'h3', text: 'Three' },
      { key: 'h9', text: 'Чужая' },
      { key: 'h3', text: '  ' },
    ]);
    expect(result).toEqual({ applied: 1, unchanged: 3, unknown: 1 });
    expect(store.getRow('h2')?.text).toBe('Два [1]');
    expect(store.getRow('h3')?.text).toBe('');
    expect(store.clearMany(['h1', 'h2', 'h3'])).toBe(2);
    expect(store.serialize().translations).toEqual({ gone: 'Старый' });
  });

  it('смена языка меняет суффикс имени по умолчанию, а своё имя — нет', () => {
    const { store } = setup();
    store.setLanguage('uk');
    expect(store.getMeta().name).toBe('Mod_UK');
    store.setMeta({ name: 'Мой перевод' });
    store.setLanguage('ru');
    expect(store.getMeta().name).toBe('Мой перевод');
    expect(store.serialize().target.language).toBe('ru');
  });

  it('правки во время сохранения остаются несохранёнными', () => {
    const { store, flush } = setup();
    store.setText('h3', 'Три');
    const saving = store.getRevision();
    store.serialize();
    store.setText('h3', 'Три!');
    store.markSaved(saving);
    flush();
    expect(store.getSummary().dirty).toBe(true);
    // Стёрли «!» — состояние снова как на диске.
    store.setText('h3', 'Три');
    flush();
    expect(store.getSummary().dirty).toBe(false);
  });

  it('вернули как было — «не сохранено» снимается (1.x)', () => {
    const { store, flush } = setup();
    store.setText('h3', 'Т');
    expect(store.isDirty()).toBe(true);
    store.setText('h3', '');
    expect(store.isDirty()).toBe(false);
    store.toggleBookmark('h1');
    store.toggleHidden('h3');
    expect(store.isDirty()).toBe(true);
    store.toggleBookmark('h1');
    store.toggleHidden('h3');
    expect(store.isDirty()).toBe(false);
    store.setMeta({ author: 'Б' });
    store.setMeta({ author: 'A' });
    store.setLanguage('uk');
    expect(store.isDirty()).toBe(true);
    store.setLanguage('ru');
    flush();
    expect(store.getMeta().name).toBe('Mod_RU');
    expect(store.getSummary().dirty).toBe(false);
  });
});

describe('editor store: меню настроек мода (MCM)', () => {
  const place = (item: string, field: MenuPlace['field'], order: number): MenuPlace => ({
    kind: 'setting',
    item: `mod/setting:${item}`,
    name: item,
    path: ['General'],
    field,
    order,
  });
  // Строка локализации, которую показывает меню, стоит в исходнике раньше строк blueprint.
  const MENU_STRINGS = [
    { key: 'm2', text: 'Turns it on', menu: place('on', 'tooltip', 1) },
    { key: 't1', text: 'Fireball' },
    { key: 'm1', text: 'Enable', menu: place('on', 'name', 0) },
    { key: 't2', text: 'Ice' },
  ];
  const setupMenu = () => {
    const queue: (() => void)[] = [];
    const store = createEditorStore({
      strings: MENU_STRINGS,
      project: {
        ...PROJECT,
        translations: { m1: 'Включить' },
        rows: { ...PROJECT.rows, bookmarked: ['t2'] },
      },
      schedule: (run) => queue.push(run),
    });
    const flush = () => {
      while (queue.length > 0) queue.shift()?.();
    };
    return { store, flush };
  };

  it('две части: тексты мода по исходнику, меню — по порядку меню; числа фильтров — в части', () => {
    const { store, flush } = setupMenu();
    expect(store.getScope()).toEqual(['t1', 't2']);
    expect(store.getSummary()).toMatchObject({
      part: 'mod',
      parts: { mod: 2, menu: 2 },
      view: { all: 2, untranslated: 2, bookmarked: 1 },
      // Прогресс и счёт для авто-перевода — по всему моду.
      total: 4,
      translated: 1,
      counts: { all: 4, untranslated: 3 },
    });
    store.setPart('menu');
    flush();
    expect(store.getScope()).toEqual(['m1', 'm2']);
    expect(store.getSummary().view).toMatchObject({ all: 2, untranslated: 1, bookmarked: 0 });
    expect(store.getRow('m2')?.menu).toEqual(place('on', 'tooltip', 1));
    expect(store.getRow('t1')?.menu).toBeNull();
    // Перевод строки меню двигает числа меню, а не текстов мода.
    store.setText('m2', 'Включает');
    flush();
    expect(store.getSummary().view.untranslated).toBe(0);
    store.setPart('mod');
    flush();
    expect(store.getSummary().view.untranslated).toBe(2);
  });

  it('строки меню без кода перевода: сколько их и сколько переведено (из-за них пак не виден)', () => {
    const { store: plain } = setupMenu();
    expect(plain.getSummary().noHandle).toBeNull();
    const queue: (() => void)[] = [];
    const store = createEditorStore({
      strings: [
        ...MENU_STRINGS,
        {
          key: 'm3',
          text: 'Mod description',
          menu: { ...place('on', 'description', 2), noHandle: true },
        },
        { key: 'm4', text: 'Reset', menu: { ...place('reset', 'name', 3), noHandle: true } },
      ],
      project: { ...PROJECT, translations: {} },
      schedule: (run) => queue.push(run),
    });
    const flush = () => {
      while (queue.length > 0) queue.shift()?.();
    };
    expect(store.getSummary().noHandle).toEqual({ total: 2, translated: 0, untranslated: 2 });
    store.setText('m3', 'Описание мода');
    flush();
    expect(store.getSummary().noHandle).toEqual({ total: 2, translated: 1, untranslated: 1 });
    store.setText('m3', '');
    flush();
    expect(store.getSummary().noHandle).toEqual({ total: 2, translated: 0, untranslated: 2 });
    // Скрытая строка авто-перевод не берёт — и в его счёт не входит.
    store.toggleHidden('m4');
    flush();
    expect(store.getSummary().noHandle).toEqual({ total: 2, translated: 0, untranslated: 1 });
  });

  it('подписи меню: имя настройки и вкладки — в переводе, когда его перевели', () => {
    const tab: MenuPlace = {
      kind: 'tab',
      item: 'mod/tab:general',
      name: 'General',
      path: [],
      field: 'name',
      order: 0,
    };
    const { store, flush } = (() => {
      const queue: (() => void)[] = [];
      const created = createEditorStore({
        strings: [{ key: 'tab', text: 'General', menu: tab }, ...MENU_STRINGS],
        project: { ...PROJECT, translations: {} },
        schedule: (run) => queue.push(run),
      });
      return {
        store: created,
        flush: () => {
          while (queue.length > 0) queue.shift()?.();
        },
      };
    })();
    const tooltip = place('on', 'tooltip', 1);
    const before = store.getMenuNames();
    expect(before.name(tooltip)).toBeNull();
    expect(before.group(tooltip)).toEqual(['General']);
    expect(before.group(tab)).toEqual(['General']);
    store.setText('m1', 'Включить');
    store.setText('tab', 'Общее');
    flush();
    const after = store.getMenuNames();
    // Новый объект — подписи перерисуются.
    expect(after).not.toBe(before);
    expect(after.name(tooltip)).toBe('Включить');
    expect(after.group(tooltip)).toEqual(['Общее']);
    expect(after.group(tab)).toEqual(['Общее']);
    // Тот же текст вкладки в меню другого мода — не её перевод.
    expect(after.group({ ...tooltip, item: 'other/setting:on' })).toEqual(['General']);
    // Правка не имени — подписи те же.
    store.setText('t1', 'Огненный шар');
    flush();
    expect(store.getMenuNames()).toBe(after);
  });

  it('без меню — одна часть: переключиться некуда', () => {
    const { store, flush } = setup();
    store.setPart('menu');
    flush();
    expect(store.getSummary()).toMatchObject({ part: 'mod', parts: null });
    expect(store.getScope()).toEqual(['h1', 'h2', 'h3']);
  });
});

describe('editor store: технические и свои строки (MSC)', () => {
  const MSC_STRINGS = [
    { key: 'u1', text: 'Open the hood' },
    { key: 'u2', text: 'SATSUMA_FUEL_LEVEL', kind: 'technical' as const },
    { key: 'u3', text: 'Open', kind: 'uncertain' as const },
    { key: 'u4', text: 'GameObject_Door', kind: 'technical' as const },
  ];
  const MSC_PROJECT: Project = {
    ...PROJECT,
    gameId: 'mysummercar',
    translations: { u1: 'Открыть капот', u2: 'Уровень' },
    rows: { bookmarked: ['u2'], hidden: [], technical: {}, machine: [] },
    custom: [],
  };
  const CUSTOM = {
    id: '7d0a3c1e-9b2f-4e6a-8c5d-112233445566',
    source: 'Fuel: {0} L',
    target: 'Топливо: {0} л',
  };

  function setupMsc(patch: Partial<Project> = {}, classifier = true) {
    const queue: (() => void)[] = [];
    const store = createEditorStore({
      strings: MSC_STRINGS,
      project: { ...MSC_PROJECT, ...patch },
      classifier,
      schedule: (run) => queue.push(run),
    });
    const flush = () => {
      while (queue.length > 0) queue.shift()?.();
    };
    return { store, flush };
  }

  it('технические — как скрытые: не во «Все», в счёте «Скрытых», не в прогрессе и авто-переводе', () => {
    const { store } = setupMsc();
    expect(store.getScope()).toEqual(['u1', 'u3']);
    expect(store.getSummary()).toMatchObject({
      total: 2,
      translated: 1,
      counts: { all: 2, hidden: 2, untranslated: 1, bookmarked: 0 },
    });
    expect(store.getUntranslated()).toEqual([{ key: 'u3', text: 'Open' }]);
    expect(store.getRow('u2')).toMatchObject({ hidden: true, technical: true, uncertain: false });
    store.setFilter('hidden');
    expect(store.getScope()).toEqual(['u2', 'u4']);
    store.setFilter('untranslated');
    expect(store.getScope()).toEqual(['u3']);
  });

  it('неуверенная строка видна и помечена, пока человек не решил', () => {
    expect(setupMsc().store.getRow('u3')).toMatchObject({
      hidden: false,
      technical: false,
      uncertain: true,
    });
    const text = setupMsc({ rows: { ...MSC_PROJECT.rows, technical: { u3: false } } }).store;
    expect(text.getRow('u3')).toMatchObject({ hidden: false, uncertain: false });
    const hidden = setupMsc({ rows: { ...MSC_PROJECT.rows, technical: { u3: true } } }).store;
    expect(hidden.getRow('u3')).toMatchObject({ hidden: true, technical: true, uncertain: false });
  });

  it('«вернуть» ставит технической строке пометку «текст», «скрыть» строку с оценкой — «техническая»', () => {
    const { store, flush } = setupMsc();
    store.toggleHidden('u2');
    expect(store.getRow('u2')).toMatchObject({ hidden: false, technical: false });
    expect(store.getScope()).toEqual(['u1', 'u2', 'u3']);
    flush();
    expect(store.getSummary()).toMatchObject({
      dirty: true,
      total: 3,
      translated: 2,
      counts: { all: 3, hidden: 1, bookmarked: 1 },
    });
    expect(store.serialize().rows).toMatchObject({ hidden: [], technical: { u2: false } });

    // Скрыли снова — состояние как на диске: пометка снята, правок нет.
    store.toggleHidden('u2');
    expect(store.serialize().rows.technical).toEqual({});
    expect(store.isDirty()).toBe(false);

    store.toggleHidden('u3');
    expect(store.getRow('u3')).toMatchObject({ hidden: true, technical: true, uncertain: false });
    expect(store.getUntranslated()).toEqual([]);
    // Строка без оценки классификатора скрывается списком скрытых, как раньше.
    store.toggleHidden('u1');
    expect(store.serialize().rows).toMatchObject({ hidden: ['u1'], technical: { u3: true } });
  });

  it('пометки сохраняются вместе с чужими ключами; «не сохранено» — от последнего сохранения', () => {
    const { store } = setupMsc({ rows: { ...MSC_PROJECT.rows, technical: { gone: true } } });
    store.toggleHidden('u4');
    expect(store.serialize().rows.technical).toEqual({ gone: true, u4: false });
    store.markSaved(store.getRevision());
    expect(store.isDirty()).toBe(false);
    store.toggleHidden('u4');
    expect(store.serialize().rows.technical).toEqual({ gone: true, u4: true });
    expect(store.isDirty()).toBe(true);
    store.toggleHidden('u4');
    expect(store.serialize().rows.technical).toEqual({ gone: true, u4: false });
    expect(store.isDirty()).toBe(false);
  });

  it('свои строки: добавить, править, удалить; входят в «не сохранено» и в сохранение', () => {
    const { store } = setupMsc({ custom: [CUSTOM] });
    let calls = 0;
    store.subscribeCustom(() => (calls += 1));
    const id = store.addCustom();
    expect(calls).toBe(1);
    expect(store.getCustom()).toEqual([CUSTOM, { id, source: '', target: '' }]);
    expect(store.isDirty()).toBe(true);
    // Пустой оригинал допустим: сборка такую строку пропускает.
    expect(store.serialize().custom).toEqual([CUSTOM, { id, source: '', target: '' }]);

    store.updateCustom(id, { source: 'Speed' });
    store.updateCustom(id, { target: 'Скорость' });
    const list = store.getCustom();
    store.updateCustom(id, { target: 'Скорость' });
    expect(store.getCustom()).toBe(list);
    expect(store.serialize().custom).toEqual([CUSTOM, { id, source: 'Speed', target: 'Скорость' }]);

    store.removeCustom(id);
    expect(store.isDirty()).toBe(false);
    store.updateCustom(CUSTOM.id, { target: 'Бензин: {0} л' });
    expect(store.isDirty()).toBe(true);
    store.markSaved(store.getRevision());
    expect(store.isDirty()).toBe(false);
    expect(store.serialize().custom).toEqual([{ ...CUSTOM, target: 'Бензин: {0} л' }]);
  });

  it('без классификатора (BG3) оценка и пометки на видимость не влияют', () => {
    const { store } = setupMsc({ rows: { ...MSC_PROJECT.rows, technical: { u3: true } } }, false);
    expect(store.getScope()).toEqual(['u1', 'u2', 'u3', 'u4']);
    expect(store.getSummary()).toMatchObject({
      total: 4,
      translated: 2,
      counts: { all: 4, hidden: 0, untranslated: 2, bookmarked: 1 },
    });
    expect(store.getRow('u2')).toMatchObject({ technical: false, uncertain: false });
    expect(store.getRow('u3')).toMatchObject({ hidden: false, uncertain: false });
    // Как раньше: пометка «техническая» только не даёт авто-переводу взять строку.
    expect(store.getUntranslated()).toEqual([{ key: 'u4', text: 'GameObject_Door' }]);
    store.toggleHidden('u2');
    expect(store.serialize().rows).toMatchObject({ hidden: ['u2'], technical: { u3: true } });
  });
});

describe('markup', () => {
  it('разбирает теги, переносы и плейсхолдеры', () => {
    expect(
      tokenize('Gain <LSTag Tooltip="Adv">advantage</LSTag>.<br>[1] {0}').map((t) => t.kind),
    ).toEqual([
      'text',
      'lstag',
      'text',
      'lstag',
      'text',
      'break',
      'placeholder',
      'text',
      'placeholder',
    ]);
    // Незакрытый «<» не съедает следующий тег.
    expect(tokenize('a < b <br>').map((t) => t.kind)).toEqual(['text', 'break']);
  });

  it('находит потерянные плейсхолдеры, изменённые LSTag и переносы', () => {
    const original = 'Deal [1] <LSTag Tooltip="Fire">fire</LSTag> damage.<br>Next';
    expect(
      findIssues(original, 'Наносит [1] <LSTag Tooltip="Fire">огнём</LSTag> урон.<br>Далее'),
    ).toEqual([]);
    expect(findIssues(original, 'Наносит урон огнём')).toEqual(['placeholders', 'lstag', 'breaks']);
    expect(
      findIssues(original, 'Наносит [1] <LSTag Tooltip="Огонь">огнём</LSTag> урон.<br>Далее'),
    ).toEqual(['lstag']);
    expect(findIssues(original, '')).toEqual([]);
  });

  it('подробности замечаний: что потеряно и что лишнее', () => {
    const original = 'Deal [1] <LSTag Tooltip="Fire">fire</LSTag> to [2].<br>Next';
    expect(issueDetails(original, 'Урон [1] <LSTag Tooltip="Огонь">огнём</LSTag> [3].')).toEqual([
      { code: 'placeholders', missing: ['[2]'], extra: ['[3]'] },
      { code: 'lstag', missing: ['Fire'], extra: ['Огонь'], closing: null, empty: [] },
      { code: 'breaks', expected: 1, actual: 0 },
    ]);
    expect(issueDetails(original, 'Урон [1] <LSTag Tooltip="Fire">огнём [2].<br>Далее')).toEqual([
      { code: 'lstag', missing: [], extra: [], closing: { expected: 1, actual: 0 }, empty: [] },
    ]);
  });

  it('пустой LSTag в переводе: слово выпало из тега — замечание', () => {
    const original =
      'Take a <LSTag Tooltip="ReactionActionPoint">Reaction</LSTag> to make the attacker <LSTag Type="Status" Tooltip="BLINDED">Blinded</LSTag> for 1 turn.';
    const emptied =
      'Совершите <LSTag Tooltip="ReactionActionPoint">реакцию</LSTag>, чтобы на 1 ход ослепить нападающего <LSTag Type="Status" Tooltip="BLINDED">.</LSTag>';
    expect(findIssues(original, emptied)).toEqual(['lstag']);
    expect(issueDetails(original, emptied)).toEqual([
      { code: 'lstag', missing: [], extra: [], closing: null, empty: ['BLINDED'] },
    ]);
    const fixed =
      'Совершите <LSTag Tooltip="ReactionActionPoint">реакцию</LSTag>, чтобы на 1 ход <LSTag Type="Status" Tooltip="BLINDED">ослепить</LSTag> нападающего.';
    expect(findIssues(original, fixed)).toEqual([]);
  });

  it('поиск без учёта регистра и без RegExp', () => {
    expect(splitSearch('Fire (fire)', 'FIRE')).toEqual([
      { value: 'Fire', match: true },
      { value: ' (', match: false },
      { value: 'fire', match: true },
      { value: ')', match: false },
    ]);
    expect(splitSearch('a.b', '.')).toEqual([
      { value: 'a', match: false },
      { value: '.', match: true },
      { value: 'b', match: false },
    ]);
  });
});

describe('editor store: авто-перевод', () => {
  it('строки для перевода: только пустые, не скрытые и не технические', () => {
    const store = createEditorStore({
      strings: [...STRINGS, { key: 'h4', text: 'Four' }, { key: 'h5', text: '   ' }],
      project: { ...PROJECT, rows: { ...PROJECT.rows, hidden: ['h3'], technical: { h4: true } } },
      schedule: () => undefined,
    });
    expect(store.getUntranslated()).toEqual([{ key: 'h2', text: 'Two [1]' }]);
  });

  it('перевод заполняет только пустые строки: правка человека побеждает', () => {
    const { store, flush } = setup();
    store.setText('h3', 'Моё');
    const applied = store.applyMachine([
      { key: 'h1', text: 'Машина 1' },
      { key: 'h2', text: 'Два [1]' },
      { key: 'h3', text: 'Машина 3' },
      { key: 'nope', text: 'Нет такой строки' },
    ]);
    flush();
    expect(applied).toBe(1);
    expect(store.getRow('h1')?.text).toBe('Один');
    expect(store.getRow('h2')?.text).toBe('Два [1]');
    expect(store.getRow('h3')?.text).toBe('Моё');
    expect(store.getSummary()).toMatchObject({ dirty: true, translated: 3 });
  });

  it('строка, в которую пришёл авто-перевод, вспыхивает один раз', () => {
    const timers: { run: () => void; ms: number }[] = [];
    const store = createEditorStore({
      strings: STRINGS,
      project: PROJECT,
      schedule: () => undefined,
      timer: (run, ms) => timers.push({ run, ms }),
    });
    store.applyMachine([{ key: 'h2', text: 'Два [1]' }]);
    const flash = store.getRow('h2')?.flash;
    expect(flash).not.toBeNull();
    expect(store.getRow('h1')?.flash).toBeNull();
    expect(timers).toEqual([{ run: expect.any(Function), ms: FLASH_MS }]);
    timers[0]?.run();
    expect(store.getRow('h2')?.flash).toBeNull();
  });

  it('неудачи авто-перевода: в «Проверке», но не в замечаниях сборки; ввод их снимает', () => {
    const { store, flush } = setup();
    store.setFailed([
      { key: 'h2', reason: 'markup' },
      { key: 'h1', reason: 'engine' },
    ]);
    flush();
    // h1 уже переведена — неудача к ней не липнет.
    expect(store.getRow('h1')?.failure).toBeNull();
    expect(store.getRow('h2')?.failure).toBe('markup');
    expect(store.getSummary().counts).toMatchObject({ issues: 0, failed: 1 });
    expect(store.getIssueKeys()).toEqual(['h2']);

    store.setText('h2', 'Два [1]');
    flush();
    expect(store.getRow('h2')?.failure).toBeNull();
    expect(store.getSummary().counts.failed).toBe(0);
    expect(store.getIssueKeys()).toEqual([]);

    store.setFailed([{ key: 'h3', reason: 'untranslated' }]);
    store.clearFailed();
    flush();
    expect(store.getSummary().counts.failed).toBe(0);
  });

  describe('пометка машинного перевода', () => {
    it('перевод ИИ помечен; правка человека и «проверено» снимают пометку', () => {
      const { store, flush } = setup();
      store.applyMachine([
        { key: 'h2', text: 'Два [1]' },
        { key: 'h3', text: 'Три' },
      ]);
      flush();
      expect(store.getRow('h2')?.machine).toBe(true);
      expect(store.getSummary().counts.machine).toBe(2);
      expect(store.serialize().rows.machine).toEqual(['h2', 'h3']);

      store.setText('h2', 'Два [1]!');
      expect(store.getRow('h2')?.machine).toBe(false);
      expect(store.acceptMachine(['h3', 'h1'])).toBe(1);
      flush();
      expect(store.getRow('h3')).toMatchObject({ machine: false, text: 'Три' });
      expect(store.getSummary().counts.machine).toBe(0);
      expect(store.serialize().rows.machine).toEqual([]);
    });

    it('«Вернуть» после «Оставить все»: строки снова в авто-переводе и в его фильтре', () => {
      const { store, flush } = setup();
      store.applyMachine([
        { key: 'h2', text: 'Два [1]' },
        { key: 'h3', text: 'Три' },
      ]);
      flush();
      store.setFilter('machine');
      expect(store.acceptMachine(['h2', 'h3'])).toBe(2);
      expect(store.getScope()).toEqual([]);
      // Пустая строка в авто-перевод не возвращается: в ней нет перевода.
      store.setText('h1', '');
      expect(store.restoreMachine(['h2', 'h3', 'h1'])).toBe(2);
      flush();
      expect(store.getScope()).toEqual(['h2', 'h3']);
      expect(store.getSummary().counts.machine).toBe(2);
      expect(store.serialize().rows.machine).toEqual(['h2', 'h3']);
    });

    it('фильтр «Машинный»: проверенная уходит сразу; пометка — в «не сохранено» и в память', () => {
      const store = createEditorStore({
        strings: STRINGS,
        project: {
          ...PROJECT,
          translations: { h1: 'Один', h3: 'Три' },
          rows: { ...PROJECT.rows, machine: ['h3', 'gone', 'h2'] },
        },
        schedule: () => undefined,
      });
      // Пометка без перевода не считается; чужой ключ сохраняется как есть.
      expect(store.getRow('h2')?.machine).toBe(false);
      expect(store.serialize().rows.machine).toEqual(['h3', 'gone']);
      expect(store.getTranslated()).toEqual([
        { text: 'One', translation: 'Один', machine: false },
        { text: 'Three', translation: 'Три', machine: true },
      ]);
      store.setFilter('machine');
      expect(store.getScope()).toEqual(['h3']);
      store.acceptMachine(['h3']);
      // Проверенная строка сразу уходит: в фильтре остаётся то, что ещё не проверено.
      expect(store.getScope()).toEqual([]);
      expect(store.isDirty()).toBe(true);
      store.markSaved(store.getRevision());
      expect(store.isDirty()).toBe(false);
    });

    it('исправленная строка остаётся в «Машинном» до смены фильтра: не уезжает из-под курсора', () => {
      const { store } = setup();
      store.applyMachine([
        { key: 'h2', text: 'Два [1]' },
        { key: 'h3', text: 'Три' },
      ]);
      store.setFilter('machine');
      store.setText('h2', 'Два [1]!');
      expect(store.getRow('h2')?.machine).toBe(false);
      expect(store.getScope()).toEqual(['h2', 'h3']);
      store.setFilter('machine');
      expect(store.getScope()).toEqual(['h3']);
    });

    it('«Перевести заново»: только непроверенный машинный перевод, правка человека побеждает', () => {
      const { store, flush } = setup();
      store.applyMachine([
        { key: 'h2', text: 'Два [1]' },
        { key: 'h3', text: 'Три' },
      ]);
      store.setText('h1', 'Один');
      // h1 — перевод человека, h2 — проверен: заново идёт только h3.
      store.acceptMachine(['h2']);
      expect(store.getMachineUnits(['h1', 'h2', 'h3', 'gone'])).toEqual([
        { key: 'h3', text: 'Three' },
      ]);
      // Без `replace` готовый перевод не трогается; с ним — только непроверенный машинный.
      expect(store.applyMachine([{ key: 'h3', text: 'Третий' }])).toBe(0);
      expect(
        store.applyMachine(
          [
            { key: 'h1', text: 'Первый' },
            { key: 'h2', text: 'Второй' },
            { key: 'h3', text: 'Третий' },
          ],
          { replace: true },
        ),
      ).toBe(1);
      flush();
      expect(store.getRow('h1')?.text).toBe('Один');
      expect(store.getRow('h2')?.text).toBe('Два [1]');
      expect(store.getRow('h3')).toMatchObject({ text: 'Третий', machine: true });
      expect(store.getSummary().counts.machine).toBe(1);
    });
  });
});
