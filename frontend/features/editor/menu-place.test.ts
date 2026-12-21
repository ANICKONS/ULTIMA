import { describe, expect, it } from 'vitest';
import type { MenuPlace } from '@shared/mod-menu';
import { ru } from '../../locales/ru';
import { menuGroupLabel, menuRole } from './menu-place';

const place = (patch: Partial<MenuPlace>): MenuPlace => ({
  kind: 'setting',
  item: 'mod/setting:enabled',
  name: 'Enable mod',
  path: ['General', 'General settings'],
  pathKinds: ['tab', 'section'],
  field: 'description',
  order: 3,
  ...patch,
});

describe('подписи меню настроек', () => {
  it('путь: вид словом, имя от автора мода — в кавычках; корень — «Страница мода»', () => {
    expect(menuGroupLabel(ru.menu, place({}))).toBe(
      'Вкладка «General» › Раздел «General settings»',
    );
    // Перевод имён — вместо оригинала.
    expect(menuGroupLabel(ru.menu, place({}), ['Общее', 'Общие настройки'])).toBe(
      'Вкладка «Общее» › Раздел «Общие настройки»',
    );
    // Имя вкладки — под ней самой.
    expect(
      menuGroupLabel(
        ru.menu,
        place({ kind: 'tab', item: 'mod/tab:general', name: 'General', path: [], pathKinds: [] }),
      ),
    ).toBe('Вкладка «General»');
    expect(menuGroupLabel(ru.menu, place({ path: [], pathKinds: [] }))).toBe('Страница мода');
    // Старые данные без видов — только имена в кавычках.
    expect(menuGroupLabel(ru.menu, place({ pathKinds: undefined }))).toBe(
      '«General» › «General settings»',
    );
  });

  it('поле: «Настройка «Enable mod» · описание», название — «Настройка · название»', () => {
    expect(menuRole(ru.menu, place({}))).toBe('Настройка «Enable mod» · описание');
    expect(menuRole(ru.menu, place({}), 'Включить мод')).toBe(
      'Настройка «Включить мод» · описание',
    );
    expect(menuRole(ru.menu, place({ field: 'name' }))).toBe('Настройка · название');
    expect(menuRole(ru.menu, place({ field: 'choice', choice: { index: 2, count: 3 } }))).toBe(
      'Настройка «Enable mod» · вариант 2 из 3',
    );
    expect(menuRole(ru.menu, place({ kind: 'mod', name: null }))).toBe('Описание мода');
  });
});
