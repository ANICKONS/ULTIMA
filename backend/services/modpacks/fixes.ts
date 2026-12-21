// «Исправить» (решение `fix`): что программа делает со строкой сборки сама, без движка.
//
// Точно (`exact`) — итог однозначен и проверяется так же строго, как готовый перевод:
// - оригинал изменился, а слова те же — у прежнего перевода разметка нового оригинала
//   (`MarkupGrammar.transfer` по прежнему английскому из журнала);
// - оригинал изменился только в числах (баланс: «2 turns» → «3 turns») — те же числа меняются в
//   прежнем переводе. Только если форма слова рядом с числом не меняется (одна категория
//   множественного числа: 2 → 3 да, 1 → 2 нет: «1 ход» → «2 хода»), каждое число однозначно и
//   встречается в переводе столько же раз, сколько в оригинале;
// - перевод мода с не той разметкой — с разметкой нынешнего оригинала (`transfer`: лишний
//   курсив и перенос убираются, теги встают у пометок игры «[DC 10]», «(Wyl -3)», «←← on Pass»,
//   сломанный выгрузкой «lt;LSTag» чинится);
// - в нашем переводе не те теги — недостающие встают однозначно. Оставленный человеком перевод
//   мода не трогается: это его решение.
//
// Черновиком на проверку (`draft`, движок `MODPACK_FIX_ENGINE`) — перевод мода, который, похоже,
// ещё верен: оригинал поправили после перевода (версия выше), но числа, плейсхолдеры и теги
// сходятся; или расходится только оформление (курсив на одном слове: где он в переводе, не
// понять). Человек оставляет черновик или переводит строку заново.
import { MODPACK_FIX_ENGINE } from '@shared/modpacks';
import type { ModpackUnit } from '../../games/contract';
import type { MarkupGrammar } from '../../translation/types';
import { isCopy, isMarkupIssue, type TranslationIssue, type UnitState } from './analyzer';
import type { JournalInput, JournalRecord } from './journal';

/** Числа текста; плейсхолдеры игры (`[1]`, `{0}`) — не числа, а часть текста. */
const PIECES = /\[\d+\]|\{\d+\}|\d+(?:[.,]\d+)?/g;

function split(text: string): { rest: string[]; numbers: string[] } {
  const rest: string[] = [];
  const numbers: string[] = [];
  let from = 0;
  let pending = '';
  for (const match of text.matchAll(PIECES)) {
    const value = match[0];
    pending += text.slice(from, match.index);
    from = match.index + value.length;
    if (value.startsWith('[') || value.startsWith('{')) {
      pending += value;
      continue;
    }
    rest.push(pending);
    pending = '';
    numbers.push(value);
  }
  rest.push(pending + text.slice(from));
  return { rest, numbers };
}

const pluralOf = (rules: Intl.PluralRules, value: string): string =>
  rules.select(Number(value.replace(',', '.')));

/**
 * Прежний перевод с новыми числами оригинала; оригинал изменился не только в числах или
 * однозначно заменить нельзя — `null`.
 */
export function renumber(
  language: string,
  before: string,
  after: string,
  translation: string,
): string | null {
  const a = split(before);
  const b = split(after);
  if (a.numbers.length !== b.numbers.length || a.rest.join('\u0000') !== b.rest.join('\u0000')) {
    return null;
  }
  // Одно и то же число оригинала везде меняется одинаково, иначе какое где — не понять.
  const mapping = new Map<string, string>();
  a.numbers.forEach((value, index) => {
    const next = b.numbers[index] ?? value;
    const known = mapping.get(value);
    mapping.set(value, known === undefined || known === next ? next : '\u0000');
  });
  const changes = [...mapping].filter(([from, to]) => from !== to);
  if (changes.length === 0 || changes.some(([, to]) => to === '\u0000')) return null;
  let rules: Intl.PluralRules;
  try {
    rules = new Intl.PluralRules(language);
  } catch {
    return null;
  }
  if (changes.some(([from, to]) => pluralOf(rules, from) !== pluralOf(rules, to))) return null;
  // Новое число не должно совпасть с другим числом перевода: иначе замену не отличить.
  const own = split(translation);
  const count = (list: readonly string[], value: string) =>
    list.filter((item) => item === value).length;
  for (const [from, to] of changes) {
    if (count(own.numbers, from) !== count(a.numbers, from)) return null;
    if (count(own.numbers, to) !== count(a.numbers, to)) return null;
  }
  const replace = new Map(changes);
  return own.rest
    .map((piece, index) => {
      const value = own.numbers[index];
      return value === undefined ? piece : piece + (replace.get(value) ?? value);
    })
    .join('');
}

/** Числа видимого текста (без тегов и плейсхолдеров) те же и столько же раз. */
export function sameNumbers(source: string, translation: string): boolean {
  const numbers = (text: string) =>
    split(text.replace(/<[^<>]*>/g, ' '))
      .numbers.map((value) => value.replace(',', '.'))
      .sort()
      .join('\u0000');
  return numbers(source) === numbers(translation);
}

/** Строка, которую может исправить «Исправить». */
export interface FixInput {
  unit: ModpackUnit;
  state: UnitState;
  /** Последняя запись журнала по строке. */
  record: JournalRecord | undefined;
  nativeIssues: readonly TranslationIssue[];
  /** Замечания к нашему действующему переводу. */
  issues: readonly TranslationIssue[];
}

/** Исправление: запись журнала и черновик ли это на проверку. */
export interface Fix {
  record: JournalInput;
  draft: boolean;
}

/** Исправление строки; исправить нечего или нельзя — `null`. */
export function fixRecord(
  grammar: MarkupGrammar | null,
  language: string,
  input: FixInput,
): Fix | null {
  const { unit, state, record } = input;
  const base = { k: unit.key, h: unit.hash, s: unit.text };
  const origin = (from: JournalRecord) => ({
    o: from.o,
    ...(from.e === undefined ? {} : { e: from.e }),
  });
  const exact = (entry: JournalInput): Fix => ({ record: entry, draft: false });
  if (state === 'changed' && record !== undefined && record.t !== null) {
    const fixed =
      grammar?.transfer(unit.text, record.t, record.s) ??
      renumber(language, record.s, unit.text, record.t);
    return fixed === null ? null : exact({ ...base, t: fixed, ...origin(record) });
  }
  if (state === 'stale' && unit.native !== null) {
    const issues = input.nativeIssues;
    if (issues.length === 0 || isCopy(issues)) return null;
    // Разметка: перенести, иначе — только оформление можно оставить на проверку.
    let text = unit.native.text;
    let style = false;
    if (issues.some(isMarkupIssue)) {
      const fixed = grammar?.transfer(unit.text, text, null) ?? null;
      if (fixed !== null) text = fixed;
      else if (issues.includes('markup')) return null;
      else style = true;
    }
    const outdated = issues.includes('outdated');
    if (!outdated && !style) return exact({ ...base, t: text, o: 'native' });
    // Оригинал поправили после перевода: числа должны сойтись, иначе нужен новый перевод.
    if (outdated && !sameNumbers(unit.text, text)) return null;
    return { record: { ...base, t: text, o: 'ai', e: MODPACK_FIX_ENGINE }, draft: true };
  }
  if (
    state === 'translated' &&
    grammar !== null &&
    record !== undefined &&
    record.t !== null &&
    record.o !== 'native' &&
    input.issues.some(isMarkupIssue)
  ) {
    const fixed = grammar.transfer(unit.text, record.t, null);
    return fixed === null || fixed === record.t
      ? null
      : exact({ ...base, t: fixed, ...origin(record) });
  }
  return null;
}
