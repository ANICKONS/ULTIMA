// Таблица перевода My Summer Car для MSCLoc API (`Mods\Config\MSCLocAPI\<мод>.json`) и набор
// строк для вставки в DLL. Чистые функции: без ввода-вывода, входные данные не меняются.
// Ключи сортируются, чтобы JSON таблицы не менялся от порядка строк в проекте.
import { stringId } from './string-id';

export interface TableInput {
  targetAssembly: string;
  originalModName: string;
  /** BCP-47, например 'ru'. */
  language: string;
  translator: string;
  /** Версия ULTIMA (1.x по ошибке писала сюда версию MscLocTool). */
  appVersion: string;
  /** Извлечённые строки: id → исходный текст. */
  sources: ReadonlyMap<string, string>;
  /** Переводы строк: id → перевод (id, которых нет в `sources`, игнорируются). */
  translations: Readonly<Record<string, string>>;
  /** Id, не попадающие в таблицу (технические строки). */
  exclude?: ReadonlySet<string>;
  /** Строки, добавленные пользователем (их нет в DLL). */
  custom: readonly { source: string; target: string }[];
}

export interface TranslationTable {
  schema: 1;
  targetAssembly: string;
  originalModName: string;
  language: string;
  translator: string;
  appVersion: string;
  entries: Record<string, string>;
  templates: Record<string, string>;
}

// Заполнители составного формата .NET: {0}, {1:F2}.
const PLACEHOLDER = /\{\d+(?::[^}]*)?\}/g;

interface Row {
  id: string;
  source: string;
  value: string;
}

/** Переведённые строки DLL в порядке извлечения. */
function translatedRows(input: Pick<TableInput, 'sources' | 'translations' | 'exclude'>): Row[] {
  const rows: Row[] = [];
  for (const [id, source] of input.sources) {
    if (input.exclude?.has(id)) continue;
    // Только свои ключи: id вроде `constructor` не должен найти Object.prototype.
    if (!Object.hasOwn(input.translations, id)) continue;
    const value: unknown = input.translations[id];
    // Пустой перевод — строка остаётся оригинальной.
    if (typeof value !== 'string' || value.trim() === '') continue;
    rows.push({ id, source, value });
  }
  return rows;
}

/** Id вариантов строки в ВЕРХНЕМ и нижнем регистре: часть модов меняет регистр при показе. */
function caseVariantIds(source: string): string[] {
  const upper = source.toUpperCase();
  const lower = source.toLowerCase();
  const ids: string[] = [];
  if (upper !== source) ids.push(stringId(upper));
  if (lower !== source && lower !== upper) ids.push(stringId(lower));
  return ids;
}

/**
 * Строка с заполнителями идёт ещё и шаблоном: патчер узнаёт по нему уже отформатированный текст
 * («77 achievements remaining.»). Без 3+ символов текста вокруг заполнителей шаблон совпадал бы
 * почти с любой строкой.
 */
function isTemplate(source: string): boolean {
  const literal = source.replace(PLACEHOLDER, '');
  return literal !== source && literal.trim().length >= 3;
}

/** Объект с ключами по порядку: одинаковый вход — одинаковый JSON. */
function sorted(map: ReadonlyMap<string, string>): Record<string, string> {
  return Object.fromEntries([...map].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

export function buildTranslationTable(input: TableInput): TranslationTable {
  const exclude = input.exclude ?? new Set<string>();
  const entries = new Map<string, string>();
  const templates = new Map<string, string>();
  // Ключ из `exclude` не попадает в таблицу ни с какой стороны: вариант регистра или
  // пользовательская строка с тем же id иначе перевели бы техническую строку мода.
  const setIfAbsent = (id: string, value: string) => {
    if (!exclude.has(id) && !entries.has(id)) entries.set(id, value);
  };
  const addTemplate = (source: string, value: string) => {
    if (isTemplate(source) && !templates.has(source)) templates.set(source, value);
  };

  const rows = translatedRows(input);
  const custom = input.custom.filter(
    (item) => item.source.trim() !== '' && item.target.trim() !== '',
  );

  // Приоритет: строки DLL, затем точный текст пользовательских строк, затем варианты регистра.
  // В 1.x варианты строк DLL шли раньше пользовательских строк и перекрывали их: «OPEN DOOR»,
  // добавленная вручную, проигрывала автоматическому варианту строки «Open door».
  for (const row of rows) entries.set(row.id, row.value);
  for (const item of custom) setIfAbsent(stringId(item.source), item.target);
  for (const row of rows) {
    for (const id of caseVariantIds(row.source)) setIfAbsent(id, row.value);
    addTemplate(row.source, row.value);
  }
  for (const item of custom) {
    for (const id of caseVariantIds(item.source)) setIfAbsent(id, item.target);
    addTemplate(item.source, item.target);
  }

  return {
    schema: 1,
    targetAssembly: input.targetAssembly,
    originalModName: input.originalModName,
    language: input.language,
    translator: input.translator,
    appVersion: input.appVersion,
    entries: sorted(entries),
    templates: sorted(templates),
  };
}

/** Ids for inject (replace mode): only real extracted ids, non-empty translations, not excluded. */
export function injectEntries(
  input: Pick<TableInput, 'sources' | 'translations' | 'exclude'>,
): Record<string, string> {
  return sorted(new Map(translatedRows(input).map((row) => [row.id, row.value])));
}
