// Анализатор сверки (решение владельца по этапу 9): готовый перевод сверяется с английским,
// под который он должен быть сделан.
//
// - Перевод из модов сборки: версия записи меньше версии английской — сделан под старый
//   текст (Larian и авторы модов поднимают `version` при правке текста); разметка не сходится;
//   перевод совпадает с оригиналом; в переводе нет букв языка.
// - Наш перевод: английский изменился с тех пор (хэш) — перевод устарел.
import type { ModpackProgress, TranslationIssue, UnitState } from '@shared/modpacks';
import type { ModpackUnit } from '../../games/contract';
import type { MarkupGrammar } from '../../translation/types';
import type { JournalRecord } from './journal';

export type { TranslationIssue, UnitState };

/** Буквы языка перевода: перевод без них — не перевод. Языки без списка не проверяются. */
const SCRIPTS: Readonly<Record<string, RegExp>> = {
  ru: /[а-яё]/i,
  uk: /[а-яґєії]/i,
};
const LATIN_WORD = /\b[A-Za-z]{3,}\b/g;
const visible = (text: string): string =>
  text
    .replace(/<[^<>]*>/g, ' ')
    .replace(/\[\d+\]|\{\d+\}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Разметка перевода та же, что у английского: те же теги, иконки, переносы и плейсхолдеры.
 * Восстановление «с края» (потерянная иконка) для готового перевода — тоже ошибка.
 */
function sameMarkup(grammar: MarkupGrammar, source: string, target: string): boolean {
  const masked = grammar.mask(source);
  if (!masked.hasText) return true;
  const like = grammar.maskLike(masked, target);
  if (like === null) return false;
  const restored = grammar.unmask(masked, like);
  return restored.ok && !restored.repaired;
}

/** Теги оформления: курсив, жирный, подчёркнутый, перенос. Игра без них работает так же. */
const STYLE_TAG = /<\s*\/?\s*(?:b|i|u|br)\b[^<>]*>/gi;

/**
 * Как разметка выглядит в игре: курсив вокруг пробела или пустой и два куска одного оформления
 * через пробел (`<b>YOUR</b> <b>LIFE</b>`) — то же, что без них и один кусок.
 */
export function visualMarkup(text: string): string {
  let out = text;
  for (let round = 0; round < 8; round += 1) {
    const next = out
      .replace(/<(b|i|u)>(\s*)<\/\1>/gi, '$2')
      .replace(/<\/(b|i|u)>(\s*)<\1>/gi, '$2');
    if (next === out) break;
    out = next;
  }
  return out;
}

/**
 * Ошибки перевода относительно английского (без версии: она есть только у строк модов).
 * Нет разметки игры (`grammar: null`) — разметка не сверяется. Разметка та же как есть или так,
 * как её видно в игре (`visualMarkup`): склейка кусков есть только с одной стороны
 * (`<b>a</b> the <b>b</b>` → `<b>а</b> <b>б</b>`), поэтому одна склейка — не ошибка.
 * Расходится только оформление (курсив, жирный, переносы), а теги игры и плейсхолдеры те же —
 * `style`, иначе `markup`.
 */
export function checkTranslation(
  grammar: MarkupGrammar | null,
  language: string,
  source: string,
  target: string,
): TranslationIssue[] {
  const issues: TranslationIssue[] = [];
  if (grammar !== null && !sameMarkup(grammar, source, target)) {
    const shownSource = visualMarkup(source);
    const shownTarget = visualMarkup(target);
    if (!sameMarkup(grammar, shownSource, shownTarget)) {
      const plain = (text: string) => text.replace(STYLE_TAG, '');
      issues.push(sameMarkup(grammar, plain(shownSource), plain(shownTarget)) ? 'style' : 'markup');
    }
  }
  // Одно слово («Karlach», «HP») может законно остаться как есть.
  const words = (visible(source).match(LATIN_WORD) ?? []).length;
  if (words >= 2) {
    if (visible(target).toLowerCase() === visible(source).toLowerCase())
      issues.push('untranslated');
    else if (SCRIPTS[language]?.test(visible(target)) === false) issues.push('script');
  }
  return issues;
}

/** Ошибки перевода из модов: сверх `checkTranslation` — сделан под старую версию текста. */
export function checkNative(
  grammar: MarkupGrammar | null,
  language: string,
  unit: Pick<ModpackUnit, 'text' | 'version' | 'native'>,
): TranslationIssue[] {
  if (unit.native === null) return [];
  const issues = checkTranslation(grammar, language, unit.text, unit.native.text);
  const english = Number(unit.version);
  const native = Number(unit.native.version);
  if (Number.isFinite(english) && Number.isFinite(native) && native < english) {
    issues.unshift('outdated');
  }
  return issues;
}

export function unitState(
  unit: ModpackUnit,
  record: JournalRecord | undefined,
  nativeIssues: readonly TranslationIssue[],
): UnitState {
  if (record !== undefined && record.h === unit.hash) {
    // Без перевода и без причины — строку вернули в очередь: перевод мода тоже не берётся.
    if (record.t === null) return record.f === undefined ? 'todo' : 'failed';
    return 'translated';
  }
  if (record !== undefined && record.t !== null) return 'changed';
  // В файле перевода мода — английский текст как есть: перевода нет, строке нужен перевод.
  if (unit.native !== null && isCopy(nativeIssues)) return 'todo';
  if (unit.native !== null) return nativeIssues.length === 0 ? 'native' : 'stale';
  return 'todo';
}

/** Перевод мода — копия оригинала или без букв языка: это не перевод. */
export const isCopy = (issues: readonly TranslationIssue[]): boolean =>
  issues.includes('untranslated') || issues.includes('script');

/** Разметка — только оформление или теги игры; `markup` — теги игры или плейсхолдеры. */
export const isMarkupIssue = (issue: TranslationIssue): boolean =>
  issue === 'markup' || issue === 'style';

/** Человек вернул строку в очередь: перевод игры и памяти её больше не заполняет. */
export const isRequeued = (
  unit: Pick<ModpackUnit, 'hash'>,
  record: JournalRecord | undefined,
): boolean =>
  record !== undefined && record.h === unit.hash && record.t === null && record.f === undefined;

export const isQueued = (state: UnitState): boolean =>
  state === 'changed' || state === 'stale' || state === 'failed' || state === 'todo';

export function emptyProgress(): ModpackProgress {
  return {
    strings: 0,
    translated: 0,
    machine: 0,
    native: 0,
    changed: 0,
    stale: 0,
    failed: 0,
    todo: 0,
  };
}
