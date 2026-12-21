// Подписи строк меню настроек мода (MCM): что это за поле и под какой вкладкой оно лежит.
// Общие у редактора и экрана сборки. Вид элемента — словом на языке программы, имя от автора
// мода — в кавычках: «Вкладка «General» › Раздел «Main»» (перевод имени — вместо оригинала,
// когда его перевели).
import type { MenuPlace } from '@shared/mod-menu';
import type { Messages } from '../../locales/ru';

/**
 * Вкладки и разделы, под которыми строка в меню. Имя и описание вкладки (раздела) — под ней
 * самой: так они идут над её настройками.
 */
export function menuGroup(place: MenuPlace): readonly string[] {
  return (place.kind === 'tab' || place.kind === 'section') && place.name !== null
    ? [...place.path, place.name]
    : place.path;
}

type GroupKind = 'tab' | 'section';

/** Вид каждой вкладки и раздела из `menuGroup`; неизвестен (старые данные) — `null`. */
export function menuGroupKinds(place: MenuPlace): readonly (GroupKind | null)[] {
  const kinds = place.path.map((_, index) => place.pathKinds?.[index] ?? null);
  return (place.kind === 'tab' || place.kind === 'section') && place.name !== null
    ? [...kinds, place.kind]
    : kinds;
}

/** Элемент меню: «Вкладка «General»»; вид неизвестен — только имя в кавычках. */
export function menuNamed(
  menu: Messages['menu'],
  kind: MenuPlace['kind'] | null,
  name: string,
): string {
  return kind === null || kind === 'mod'
    ? menu.quoted(name)
    : `${menu.kinds[kind]} ${menu.quoted(name)}`;
}

/**
 * Путь строки в меню для разделителя: «Вкладка «General» › Раздел «Main»»; корень —
 * `menu.root`. `names` — имена вкладок и разделов (`menuGroup`, или они же в переводе).
 */
export function menuGroupLabel(
  menu: Messages['menu'],
  place: MenuPlace,
  names: readonly string[] = menuGroup(place),
): string {
  const kinds = menuGroupKinds(place);
  const steps = names.map((name, index) => menuNamed(menu, kinds[index] ?? null, name));
  return steps.length === 0 ? menu.root : steps.join(' › ');
}

/** Папка мода, чьё это меню (`item` — `<папка>/<элемент>`). */
export const menuOwner = (place: MenuPlace): string => place.item.slice(0, place.item.indexOf('/'));

/** Ключ группы для разделителя: мод пака и вкладки с разделами. */
export const menuGroupKey = (place: MenuPlace): string =>
  `${menuOwner(place)}\u0000${menuGroup(place).join('\u0000')}`;

/** Ключ имени вкладки или раздела: имя в оригинале внутри меню своего мода. */
export const menuTextKey = (owner: string, name: string): string => `${owner}\u0000${name}`;

/**
 * Что за поле: «Настройка · название», «Настройка «Mode» · вариант 2 из 3», «Описание мода».
 * `name` — имя элемента для подписи: перевод, если его уже перевели, иначе оригинал.
 */
export function menuRole(
  menu: Messages['menu'],
  place: MenuPlace,
  name: string | null = place.name,
): string {
  if (place.kind === 'mod') return menu.modDescription;
  if (place.field === 'name') return `${menu.kinds[place.kind]} · ${menu.fields.name}`;
  const field =
    place.field === 'choice' && place.choice !== undefined
      ? menu.choice(place.choice.index, place.choice.count)
      : menu.fields[place.field];
  const element = name === null ? menu.kinds[place.kind] : menuNamed(menu, place.kind, name);
  return `${element} · ${field}`;
}
