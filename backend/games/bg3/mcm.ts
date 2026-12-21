// Меню модов MCM (Mod Configuration Menu, BG3): тексты `Mods/<папка>/MCM_blueprint.json`.
//
// MCM показывает имя, описание и подсказку настройки, вкладки, разделы, варианты списка и
// подписи кнопки из blueprint как есть, а если у элемента есть хэндл (`Handles`) — строку
// локализации с этим хэндлом на языке игры; такой строки нет — снова текст из blueprint
// (MCM `VCString:ResolveBlueprintText`). Blueprint MCM читает по пути из игровой файловой
// системы (`Ext.IO.LoadFile(…, "data")`): файл из пака, загруженного последним, перекрывает
// файл мода.
//
// Перевод:
// - хэндл есть и строка с ним есть в английской локализации мода — обычная строка, её
//   переводит файл перевода текста мода (layout.ts);
// - хэндл есть, а строки нет — наша строка с этим хэндлом в файле `mcmLocaPath`. Так и с
//   «хэндлом»-текстом (`"NameHandle": "Party checks"` — так бывает): MCM ищет строку
//   локализации по значению как есть (`Ext.Loca.GetTranslatedString`), ключ `Party checks`
//   игра принимает (проверено в игре на Fix Stragglers, декабрь 2026);
// - хэндла нет (или он не влезает ключом в `.loca`) — хэндл придумывается из папки мода и
//   места элемента (Id вкладки, раздела, настройки и поле), поэтому одинаков от скана к скану
//   и у любого пака перевода. Blueprint с новыми хэндлами (`localizeBlueprint`) кладётся в пак
//   перевода по пути оригинала (перекрывает его: у пака перевода наибольший приоритет). Файл в
//   папке чужого модуля прячет пак из списка модов игры (layout.ts), поэтому blueprint
//   кладётся, только если переведена строка, которой без него не обойтись.
// - Нет `ModDescription` — MCM показывает описание из meta.lsx мода и переводит его хэндлом
//   `Handles.DescriptionHandle` (MCM `Blueprint:GetModDescription`): это описание — тоже
//   текст меню (`BlueprintContext.description`), хэндл ему придумывается.
//
// Значения настроек (Id, Default, сами варианты Choices) не меняются: варианты списка
// переводятся только хэндлами `ChoicesHandles` — сохранённые настройки и код мода сравнивают
// английские значения.
import { createHash } from 'node:crypto';
import type { MenuField, MenuPlace } from '@shared/mod-menu';
import { fitsLocaBinary } from './loca-binary';
import { buildLocaXml } from './loca-xml';

/** Blueprint MCM в паке: рядом с meta.lsx мода. */
export const MCM_BLUEPRINT_RE = /^Mods\/([^/]+)\/MCM_blueprint\.json$/i;

/** Текст меню модов: ключ — хэндл строки локализации. */
export interface McmString {
  key: string;
  text: string;
  /** Хэндл придуман: игра увидит его, только если пак перевода положит свой blueprint. */
  generated: boolean;
  /** Где строка в меню. */
  menu: MenuPlace;
}

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Папка мода по пути blueprint (`Mods/<папка>/MCM_blueprint.json`) или `null`. */
export function mcmOwner(path: string): string | null {
  return MCM_BLUEPRINT_RE.exec(path.replace(/\\/g, '/'))?.[1] ?? null;
}

/**
 * Наша локализация меню модов: в корневой папке локализации, как зеркальные файлы мода (их
 * игра читает из любого пака), своим именем на каждый мод. Не в `Mods/<папка мода>/`: этот путь
 * — папка чужого модуля, читает ли игра оттуда файлы другого пака, не проверено.
 */
export function mcmLocaPath(owner: string, languageFolder: string): string {
  return `Localization/${languageFolder}/ULTIMA_MCM_${owner}.loca`;
}

/** Что ещё известно о моде, чтобы найти тексты его меню. */
export interface BlueprintContext {
  /** Описание мода из его meta.lsx: его MCM показывает, если в blueprint нет `ModDescription`. */
  description?: string | null;
}

/**
 * Хэндл из blueprint годится ключом строки: MCM ищет строку по нему как есть, любой ключ,
 * который влезает в `.loca`, игра принимает.
 */
const usable = (handle: string | null): handle is string =>
  handle !== null &&
  !handle.includes('\0') &&
  fitsLocaBinary([{ uid: handle, version: '1', text: '' }]);

/** Разобрать blueprint; не JSON-объект — `null` (такой blueprint не трогаем). */
export function parseBlueprint(text: string): Json | null {
  try {
    const value: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
    return isObject(value) ? value : null;
  } catch {
    return null;
  }
}

/** Хэндл в виде Larian (`h` + UUID с `g` вместо дефиса) из папки мода и места элемента. */
export function mcmHandle(owner: string, place: string): string {
  const hex = createHash('sha256')
    .update(`ultima-mcm|${owner.toLowerCase()}|${place}`)
    .digest('hex');
  return `h${hex.slice(0, 8)}g${hex.slice(8, 12)}g${hex.slice(12, 16)}g${hex.slice(16, 20)}g${hex.slice(20, 32)}`;
}

/** Элемент меню: вид, место, имя и вкладки с разделами над ним. */
interface Element {
  kind: MenuPlace['kind'];
  /** Место элемента без поля: `setting:<Id>`, `tab:<Id>`, `mod`. */
  place: string;
  name: string | null;
  path: readonly string[];
  /** Что каждое из path — вкладка или раздел. */
  kinds: readonly ('tab' | 'section')[];
}

/** Строка, которую можно перевести, и где у элемента её хэндл. */
interface Slot {
  /** Место поля: из него придумывается хэндл. Не менять — сменятся придуманные хэндлы. */
  place: string;
  text: string;
  /** Хэндл, который уже стоит в blueprint. */
  handle: string | null;
  /** Поставить хэндл (на копии blueprint). */
  assign(handle: string): void;
  /** Объект, в `Handles` которого ставится хэндл (элемент или сам blueprint). */
  node: Json;
  element: Element;
  field: MenuField;
  choice?: { index: number; count: number };
}

const nonEmpty = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value : null;

/** Как `a or b` в Lua у MCM: первое заданное значение, даже пустая строка. */
const either = (element: Json, keys: readonly string[]): unknown => {
  for (const key of keys) {
    const value = element[key];
    if (value !== undefined && value !== null && value !== false) return value;
  }
  return undefined;
};

/** Вложенный объект хэндлов: без `create` — только чтение. */
function handlesAt(element: Json, path: readonly string[], create: boolean): Json | null {
  let current: Json = element;
  for (const key of ['Handles', ...path]) {
    const next = current[key];
    if (isObject(next)) {
      current = next;
    } else if (create) {
      const made: Json = {};
      current[key] = made;
      current = made;
    } else {
      return null;
    }
  }
  return current;
}

function field(
  out: Slot[],
  element: Json,
  at: { element: Element; field: MenuField; place: string },
  value: unknown,
  path: readonly string[],
  handleKey: string,
): void {
  const text = nonEmpty(value);
  if (text === null) return;
  out.push({
    place: at.place,
    text,
    handle: nonEmpty(handlesAt(element, path, false)?.[handleKey]),
    assign: (handle) => {
      const handles = handlesAt(element, path, true);
      if (handles !== null) handles[handleKey] = handle;
    },
    node: element,
    element: at.element,
    field: at.field,
  });
}

/** Варианты списка (`enum`, `radio`): хэндлы — параллельный массив `ChoicesHandles`. */
function choices(out: Slot[], setting: Json, at: Element): void {
  const options = setting.Options;
  if (!isObject(options) || options.Dynamic === true || !Array.isArray(options.Choices)) return;
  const list: unknown[] = options.Choices;
  if (!list.every((choice) => typeof choice === 'string')) return;
  const read = (): unknown[] | null => {
    const handles = handlesAt(setting, [], false)?.ChoicesHandles;
    // Длина не та — MCM не берёт ни один хэндл.
    return Array.isArray(handles) && handles.length === list.length ? handles : null;
  };
  const existing = read();
  list.forEach((choice, index) => {
    const text = nonEmpty(choice);
    if (text === null) return;
    out.push({
      place: `${at.place}.choice:${text}`,
      text,
      handle: nonEmpty(existing?.[index]),
      assign: (handle) => {
        const handles = handlesAt(setting, [], true);
        if (handles === null) return;
        const current = read() ?? list.map(() => '');
        current[index] = handle;
        handles.ChoicesHandles = current;
      },
      node: setting,
      element: at,
      field: 'choice',
      choice: { index: index + 1, count: list.length },
    });
  });
}

const CONFIRM_FIELDS = [
  ['Title', 'confirm-title'],
  ['Message', 'confirm-message'],
  ['ConfirmText', 'confirm-ok'],
  ['CancelText', 'confirm-cancel'],
] as const;

/** Вкладки и разделы над элементом: имена и что каждое из них. */
interface Trail {
  path: readonly string[];
  kinds: readonly ('tab' | 'section')[];
}

function setting(out: Slot[], element: Json, trail: Trail): void {
  const id = nonEmpty(element.Id);
  if (id === null) return;
  const place = `setting:${id}`;
  const at: Element = {
    kind: 'setting',
    place,
    name: nonEmpty(element.Name) ?? id,
    path: trail.path,
    kinds: trail.kinds,
  };
  const slot = (name: MenuField, suffix: string) => ({
    element: at,
    field: name,
    place: `${place}.${suffix}`,
  });
  field(out, element, slot('name', 'name'), element.Name, [], 'NameHandle');
  field(
    out,
    element,
    slot('description', 'description'),
    element.Description,
    [],
    'DescriptionHandle',
  );
  field(out, element, slot('tooltip', 'tooltip'), element.Tooltip, [], 'TooltipHandle');
  const type = element.Type;
  if (type === 'enum' || type === 'radio') choices(out, element, at);
  if (type !== 'event_button' || !isObject(element.Options)) return;
  const options = element.Options;
  field(out, element, slot('label', 'label'), options.Label, ['EventButtonHandles'], 'LabelHandle');
  if (!isObject(options.ConfirmDialog)) return;
  const dialog = options.ConfirmDialog;
  const handles = ['EventButtonHandles', 'ConfirmDialogHandles'];
  for (const [key, name] of CONFIRM_FIELDS) {
    field(out, element, slot(name, `confirm.${key}`), dialog[key], handles, `${key}Handle`);
  }
}

const listOf = (value: unknown): Json[] => (Array.isArray(value) ? value.filter(isObject) : []);

function container(out: Slot[], element: Json, kind: 'tab' | 'section', trail: Trail): void {
  const prefix = kind === 'tab' ? 'Tab' : 'Section';
  const id = nonEmpty(either(element, [`${prefix}Id`, 'Id']));
  const name = nonEmpty(either(element, [`${prefix}Name`, 'Name']));
  // Без Id или имени MCM элемент пропускает.
  if (id === null || name === null) return;
  const place = `${kind}:${id}`;
  const at: Element = { kind, place, name, path: trail.path, kinds: trail.kinds };
  field(
    out,
    element,
    { element: at, field: 'name', place: `${place}.name` },
    name,
    [],
    'NameHandle',
  );
  const description = either(element, [`${prefix}Description`, 'Description']);
  field(
    out,
    element,
    { element: at, field: 'description', place: `${place}.description` },
    description,
    [],
    'DescriptionHandle',
  );
  nested(out, element, kind === 'tab', {
    path: [...trail.path, name],
    kinds: [...trail.kinds, kind],
  });
}

function nested(out: Slot[], element: Json, sections: boolean, trail: Trail): void {
  for (const tab of listOf(element.Tabs)) container(out, tab, 'tab', trail);
  if (sections) {
    for (const section of listOf(element.Sections)) container(out, section, 'section', trail);
  }
  for (const item of listOf(element.Settings)) setting(out, item, trail);
}

function slotsOf(blueprint: Json, description: string | null | undefined): Slot[] {
  const out: Slot[] = [];
  // Имя мода в списке MCM остаётся как в meta.lsx: по нему мод ищут. Описание — из blueprint,
  // а нет его (или `null`) — из meta.lsx: так его показывает MCM; пустая строка его прячет.
  const mod: Element = { kind: 'mod', place: 'mod', name: null, path: [], kinds: [] };
  field(
    out,
    blueprint,
    { element: mod, field: 'description', place: 'mod.description' },
    typeof blueprint.ModDescription === 'string' ? blueprint.ModDescription : description,
    [],
    'DescriptionHandle',
  );
  nested(out, blueprint, true, { path: [], kinds: [] });
  return out;
}

/**
 * Тексты меню модов и где они в меню. Ключ — хэндл элемента или придуманный (`generated`, у
 * места в меню — `noHandle`); повтор ключа пропускается. Строки, которые уже есть в
 * локализации мода, отсеивает вызывающий: их место в меню (`menu`) ставится и им.
 */
export function blueprintStrings(
  blueprint: Json,
  owner: string,
  context: BlueprintContext = {},
): McmString[] {
  const seen = new Set<string>();
  const out: McmString[] = [];
  for (const [order, slot] of slotsOf(blueprint, context.description).entries()) {
    const own = usable(slot.handle);
    const key = own ? (slot.handle as string) : mcmHandle(owner, slot.place);
    if (seen.has(key)) continue;
    seen.add(key);
    const { element } = slot;
    out.push({
      key,
      text: slot.text,
      generated: !own,
      menu: {
        kind: element.kind,
        item: `${owner.toLowerCase()}/${element.place}`,
        name: element.name,
        path: [...element.path],
        pathKinds: [...element.kinds],
        field: slot.field,
        ...(slot.choice === undefined ? {} : { choice: slot.choice }),
        order,
        ...(own ? {} : { noHandle: true as const }),
      },
    });
  }
  return out;
}

type LocalizeContext = BlueprintContext & { generated?: ReadonlySet<string> };

/**
 * Копия blueprint с придуманными хэндлами у элементов, где хэндла нет или он негодный, и какие
 * поля их получили. `generated` — придуманные при чтении мода хэндлы (`McmString.generated`):
 * ставятся ровно они; нет — те, что придумал бы `blueprintStrings`.
 */
function localize(
  blueprint: Json,
  owner: string,
  context: LocalizeContext,
): { copy: Json; added: { slot: Slot; handle: string }[] } {
  const copy = structuredClone(blueprint);
  const added: { slot: Slot; handle: string }[] = [];
  for (const slot of slotsOf(copy, context.description)) {
    const handle = mcmHandle(owner, slot.place);
    const wanted =
      context.generated === undefined
        ? !usable(slot.handle)
        : context.generated.has(handle) && slot.handle !== handle;
    if (!wanted) continue;
    slot.assign(handle);
    added.push({ slot, handle });
  }
  return { copy, added };
}

const blueprintText = (blueprint: Json): string => `${JSON.stringify(blueprint, null, 2)}\n`;

/**
 * Blueprint с придуманными хэндлами (`localize`); остальное — как было. Хэндлов добавлять
 * некуда — `null`: свой blueprint в пак перевода не нужен.
 */
export function localizeBlueprint(
  blueprint: Json,
  owner: string,
  context: LocalizeContext = {},
): string | null {
  const { copy, added } = localize(blueprint, owner, context);
  return added.length === 0 ? null : blueprintText(copy);
}

/** Просьба к автору мода: исправленный файл меню и письмо. */
export interface MenuAuthorLetter {
  /** Blueprint с добавленными хэндлами (`localizeBlueprint`). */
  file: string;
  /** Письмо по-английски: что и куда добавить. */
  letter: string;
  /** Строк меню без хэндла. */
  strings: number;
}

/** Язык перевода по-английски для письма: `ru` → `Russian`. */
function englishLanguage(code: string): string {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** Элемент в письме: где его искать в файле. */
function elementLabel(element: Element): string {
  if (element.kind === 'mod') return 'Top level of the file (mod description):';
  const id = element.place.slice(element.place.indexOf(':') + 1);
  const kind = element.kind === 'tab' ? 'Tab' : element.kind === 'section' ? 'Section' : 'Setting';
  return `${kind} "${element.name ?? id}" (id "${id}"):`;
}

/**
 * Просьба к автору мода добавить хэндлы туда, где их нет (`localize`): с ними перевод меню
 * не заменяет файл мода и виден в списке модов игры. Письмо по-английски — так пишут авторам
 * на Nexus. У каждого элемента — его `Handles` целиком, как после правки, и по желанию —
 * английские строки для файла локализации. Хэндлы придуманы из папки мода и места элемента:
 * у любого перевода в ULTIMA они те же, поэтому сделанный перевод после обновления мода
 * остаётся на месте. Добавлять нечего — `null`.
 */
export function menuAuthorRequest(
  blueprint: Json,
  owner: string,
  context: LocalizeContext & { mod: string; language: string },
): MenuAuthorLetter | null {
  const { copy, added } = localize(blueprint, owner, context);
  if (added.length === 0) return null;
  const nodes: { node: Json; element: Element }[] = [];
  for (const { slot } of added) {
    if (!nodes.some((item) => item.node === slot.node)) {
      nodes.push({ node: slot.node, element: slot.element });
    }
  }
  const count = added.length;
  const blocks = nodes.map(({ node, element }) =>
    [elementLabel(element), `"Handles": ${JSON.stringify(node.Handles, null, 2)}`].join('\n'),
  );
  const english = buildLocaXml(
    added.map(({ slot, handle }) => ({ uid: handle, version: '1', text: slot.text })),
  ).trimEnd();
  const letter = [
    'Hi!',
    '',
    `I'm translating ${context.mod} into ${englishLanguage(context.language)}. ` +
      `${count === 1 ? 'One text' : `${count} texts`} in MCM_blueprint.json ` +
      `${count === 1 ? 'has' : 'have'} no localization handle, so a translation can change ` +
      `${count === 1 ? 'it' : 'them'} only by replacing your whole blueprint file. The game ` +
      'then hides the translation from its mod list.',
    '',
    'Could you add these handles? Nothing changes for players: when a handle has no ' +
      'localized string, MCM shows the same text as now.',
    '',
    blocks.join('\n\n'),
    '',
    'Optional, if you keep English texts in a localization file:',
    '',
    english,
    '',
    'The handles were generated by ULTIMA from your mod folder and element IDs, so every ' +
      'translation made with it uses the same ones. I can send you the whole ' +
      'MCM_blueprint.json with these changes if that is easier.',
    '',
    'Thank you!',
  ].join('\n');
  return { file: blueprintText(copy), letter, strings: count };
}
