import { describe, expect, it } from 'vitest';
import { stringId } from './string-id';
import { buildTranslationTable, injectEntries, type TableInput } from './translation-table';

const META = {
  targetAssembly: 'SomeMod',
  originalModName: 'Some Mod',
  language: 'ru',
  translator: 'Имя',
  appVersion: '2.0.0',
};

type Parts = Partial<TableInput> & Pick<TableInput, 'sources' | 'translations'>;
const build = (parts: Parts) => buildTranslationTable({ ...META, custom: [], ...parts });

/** Извлечённые строки с настоящими id, как у MscLocTool. */
const extract = (...texts: string[]): Map<string, string> =>
  new Map(texts.map((text) => [stringId(text), text]));

/** Перевод по исходному тексту: id считаются сами. */
const tr = (pairs: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(pairs).map(([text, value]) => [stringId(text), value]));

/** Простой ГПСЧ (mulberry32): случайные проверки повторяются от запуска к запуску. */
function prng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const isSorted = (keys: string[]) => keys.every((key, i) => i === 0 || (keys[i - 1] ?? '') < key);

describe('MSC: таблица перевода — строки DLL', () => {
  it('в таблицу попадают только извлечённые id', () => {
    const sources = extract('123', '456');
    const translations = { ...tr({ '123': 'сто двадцать три', '456': 'четыреста' }) };
    translations[stringId('чужая строка')] = 'чужой id';
    translations.name = 'Mod';
    translations.uuid = '1';
    expect(build({ sources, translations }).entries).toEqual(
      tr({ '123': 'сто двадцать три', '456': 'четыреста' }),
    );
    expect(injectEntries({ sources, translations })).toEqual(
      tr({ '123': 'сто двадцать три', '456': 'четыреста' }),
    );
  });

  it('пустые и пробельные переводы отбрасываются, остальные — как есть', () => {
    const sources = extract('1', '2', '3');
    const table = build({ sources, translations: tr({ '1': ' ok ', '2': '', '3': '  \t ' }) });
    expect(table.entries).toEqual(tr({ '1': ' ok ' }));
  });

  it('id вроде constructor не находят Object.prototype, нестроковые значения пропускаются', () => {
    const sources = new Map([
      ['constructor', 'constructor'],
      ['toString', 'toString'],
      [stringId('1'), '1'],
      [stringId('2'), '2'],
    ]);
    // Так приходит файл проекта с диска: типы не гарантированы.
    const translations = JSON.parse(`{"${stringId('1')}": 42, "${stringId('2')}": "ok"}`) as Record<
      string,
      string
    >;
    expect(build({ sources, translations }).entries).toEqual(tr({ '2': 'ok' }));
    expect(injectEntries({ sources, translations })).toEqual(tr({ '2': 'ok' }));
  });

  it('метаданные переходят в таблицу как есть', () => {
    const table = build({ sources: extract('1'), translations: tr({ '1': 'один' }) });
    expect(table).toMatchObject({ schema: 1, ...META });
  });

  it('варианты регистра: ВЕРХНИЙ и нижний, без лишних ключей', () => {
    const table = build({
      sources: extract('Open door', 'ПРИВЕТ', '42'),
      translations: tr({ 'Open door': 'Открыть дверь', ПРИВЕТ: 'Hi', '42': 'сорок два' }),
    });
    expect(table.entries).toEqual({
      ...tr({ 'Open door': 'Открыть дверь', 'OPEN DOOR': 'Открыть дверь' }),
      ...tr({ 'open door': 'Открыть дверь' }),
      ...tr({ ПРИВЕТ: 'Hi', привет: 'Hi', '42': 'сорок два' }),
    });
  });

  it('вариант регистра не перекрывает настоящую строку DLL при любом порядке', () => {
    const translations = tr({ Open: 'Открыть', OPEN: 'ОТКРЫТЬ' });
    for (const [sources, lower] of [
      [extract('Open', 'OPEN'), 'Открыть'],
      [extract('OPEN', 'Open'), 'ОТКРЫТЬ'],
    ] as const) {
      const { entries } = build({ sources, translations });
      expect(entries[stringId('OPEN')]).toBe('ОТКРЫТЬ');
      expect(entries[stringId('Open')]).toBe('Открыть');
      // Общий вариант двух строк достаётся первой по порядку извлечения.
      expect(entries[stringId('open')]).toBe(lower);
    }
  });

  it('id меняются вместе с исходником: совпавшие сохраняются, устаревшие выпадают', () => {
    const translations = tr({
      'Старт игры': 'Game start',
      'Открыть дверь': 'Open the door',
      'Закрыть капот': 'Close the hood',
    });
    const sources = extract('Старт игры', 'Открыть переднюю дверь', 'Закрыть капот');
    expect(injectEntries({ sources, translations })).toEqual(
      tr({ 'Старт игры': 'Game start', 'Закрыть капот': 'Close the hood' }),
    );
    const diverged = build({ sources: extract('x', 'y', 'z'), translations });
    expect(diverged.entries).toEqual({});
    expect(diverged.templates).toEqual({});
    expect(diverged.schema).toBe(1);
  });
});

describe('MSC: таблица перевода — шаблоны', () => {
  it('строка с заполнителями и текстом 3+ символа становится шаблоном', () => {
    const table = build({
      sources: extract('{0} achievements remaining.', '{1:F2} km/h', 'Plain label'),
      translations: tr({
        '{0} achievements remaining.': '{0} достижений осталось.',
        '{1:F2} km/h': '{1:F2} км/ч',
        'Plain label': 'Обычная подпись',
      }),
    });
    expect(table.templates).toEqual({
      '{0} achievements remaining.': '{0} достижений осталось.',
      '{1:F2} km/h': '{1:F2} км/ч',
    });
  });

  it('слишком общие шаблоны пропускаются, а строка всё равно переводится', () => {
    const texts = ['{0}', '{0} ab', '{0}{1}', ' {0} : {1} '];
    const table = build({
      sources: extract(...texts),
      translations: Object.fromEntries(texts.map((text) => [stringId(text), `П ${text}`])),
    });
    expect(table.templates).toEqual({});
    for (const text of texts) expect(table.entries[stringId(text)]).toBe(`П ${text}`);
  });

  it('без заполнителей шаблонов нет', () => {
    const table = build({
      sources: extract('Plain label'),
      translations: tr({ 'Plain label': 'x' }),
    });
    expect(table.templates).toEqual({});
  });
});

describe('MSC: таблица перевода — пользовательские строки и исключения', () => {
  it('пользовательская строка: id, варианты регистра и шаблон; пустые пропускаются', () => {
    const table = build({
      sources: new Map(),
      translations: {},
      custom: [
        { source: 'Pause menu', target: 'Меню паузы' },
        { source: 'Speed {0} km/h', target: 'Скорость {0} км/ч' },
        { source: '', target: 'пусто' },
        { source: '   ', target: 'пробелы' },
        { source: 'No target', target: '  ' },
      ],
    });
    expect(table.entries).toEqual({
      ...tr({ 'Pause menu': 'Меню паузы', 'PAUSE MENU': 'Меню паузы', 'pause menu': 'Меню паузы' }),
      ...tr({ 'Speed {0} km/h': 'Скорость {0} км/ч', 'SPEED {0} KM/H': 'Скорость {0} км/ч' }),
      ...tr({ 'speed {0} km/h': 'Скорость {0} км/ч' }),
    });
    expect(table.templates).toEqual({ 'Speed {0} km/h': 'Скорость {0} км/ч' });
  });

  it('строка DLL важнее пользовательской с тем же текстом', () => {
    const table = build({
      sources: extract('Speed {0} km/h'),
      translations: tr({ 'Speed {0} km/h': 'Скорость {0} км/ч' }),
      custom: [{ source: 'Speed {0} km/h', target: 'другое {0}' }],
    });
    expect(table.entries[stringId('Speed {0} km/h')]).toBe('Скорость {0} км/ч');
    expect(table.templates['Speed {0} km/h']).toBe('Скорость {0} км/ч');
  });

  it('точный текст пользовательской строки важнее варианта регистра строки DLL (ошибка 1.x)', () => {
    const table = build({
      sources: extract('Open door'),
      translations: tr({ 'Open door': 'Открыть дверь' }),
      custom: [{ source: 'OPEN DOOR', target: 'ОТКРЫТЬ ДВЕРЬ' }],
    });
    expect(table.entries[stringId('OPEN DOOR')]).toBe('ОТКРЫТЬ ДВЕРЬ');
    expect(table.entries[stringId('open door')]).toBe('Открыть дверь');
  });

  it('исключённые id не попадают никуда: ни строкой, ни вариантом, ни пользовательской строкой', () => {
    const sources = extract('ITEMS', 'items', 'Speed {0} km/h', 'Keep');
    const translations = tr({
      ITEMS: 'ПРЕДМЕТЫ',
      items: 'предметы',
      'Speed {0} km/h': 'Скорость {0} км/ч',
      Keep: 'Оставить',
    });
    const exclude = new Set([stringId('ITEMS'), stringId('Speed {0} km/h'), stringId('Custom')]);
    const custom = [{ source: 'Custom', target: 'Своя' }];
    const table = build({ sources, translations, exclude, custom });
    for (const id of exclude) expect(table.entries).not.toHaveProperty(id);
    expect(table.templates).toEqual({});
    expect(table.entries[stringId('items')]).toBe('предметы');
    expect(table.entries[stringId('CUSTOM')]).toBe('Своя');
    expect(injectEntries({ sources, translations, exclude })).toEqual(
      tr({ items: 'предметы', Keep: 'Оставить' }),
    );
  });

  it('injectEntries: только строки DLL, без вариантов и пользовательских строк', () => {
    const sources = extract('Open door');
    const translations = tr({ 'Open door': 'Открыть дверь' });
    expect(injectEntries({ sources, translations })).toEqual(translations);
  });
});

describe('MSC: таблица перевода — стабильность', () => {
  it('ключи отсортированы, JSON не зависит от порядка строк', () => {
    const texts = ['Zeta', 'alpha', 'Mid {0} text', 'Бета', '1'];
    const translations = Object.fromEntries(texts.map((text) => [stringId(text), `t:${text}`]));
    const custom = [
      { source: 'Custom b', target: 'b' },
      { source: 'Custom a {0}', target: 'a {0}' },
    ];
    const forward = build({ sources: extract(...texts), translations, custom });
    const backward = build({
      sources: extract(...[...texts].reverse()),
      translations: Object.fromEntries(Object.entries(translations).reverse()),
      custom: [...custom].reverse(),
    });
    expect(JSON.stringify(backward)).toBe(JSON.stringify(forward));
    expect(isSorted(Object.keys(forward.entries))).toBe(true);
    expect(isSorted(Object.keys(forward.templates))).toBe(true);
    expect(isSorted(Object.keys(injectEntries({ sources: extract(...texts), translations })))).toBe(
      true,
    );
  });

  it('случайные входы: ключи допустимы, значения непустые, строки DLL не перекрыты', () => {
    const random = prng(0x5eed);
    const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
    const word = () =>
      Array.from({ length: 1 + Math.floor(random() * 6) }, () => pick([...'aAbBzZёЁ1 '])).join('');
    const text = () =>
      random() < 0.2 ? `${word()} {${Math.floor(random() * 3)}} ${word()}` : word();
    const value = () => pick(['', '   ', `п ${word()}`, word(), `{0} ${word()}`]);

    for (let iter = 0; iter < 500; iter++) {
      // Перевод сделан для старой версии мода, в новой осталась часть строк и появились новые.
      const old = Array.from({ length: Math.floor(random() * 12) }, text);
      const fresh = Array.from({ length: Math.floor(random() * 5) }, text);
      const sources = extract(...old.filter(() => random() < 0.6), ...fresh);
      const translations: Record<string, string> = {};
      for (const source of [...old, ...fresh]) translations[stringId(source)] = value();
      const exclude = new Set([...sources.keys()].filter(() => random() < 0.2));
      const custom = Array.from({ length: Math.floor(random() * 4) }, () => ({
        source: random() < 0.1 ? '' : text(),
        target: value(),
      }));
      const table = build({ sources, translations, exclude, custom });
      const inject = injectEntries({ sources, translations, exclude });

      for (const [id, target] of Object.entries(inject)) {
        expect(sources.has(id) && !exclude.has(id)).toBe(true);
        expect(target).toBe(translations[id]);
        expect(target.trim()).not.toBe('');
        expect(table.entries[id]).toBe(target);
      }
      const allowed = new Set<string>();
      const live = [
        ...Object.keys(inject).map((id) => sources.get(id) ?? ''),
        ...custom.filter((c) => c.source.trim() && c.target.trim()).map((c) => c.source),
      ];
      for (const source of live) {
        for (const variant of [source, source.toUpperCase(), source.toLowerCase()]) {
          allowed.add(stringId(variant));
        }
      }
      for (const [id, target] of Object.entries(table.entries)) {
        expect(allowed.has(id)).toBe(true);
        expect(exclude.has(id)).toBe(false);
        expect(target.trim()).not.toBe('');
      }
      for (const source of Object.keys(table.templates)) expect(source).toMatch(/\{\d+\}/);
      expect(isSorted(Object.keys(table.entries))).toBe(true);
    }
  });
});
