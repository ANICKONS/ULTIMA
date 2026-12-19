// Эталонный набор строк (этап 7, шаг 3): строки описаний самой игры с официальным переводом.
// Берутся из официального словаря, который ULTIMA собирает из файлов игры на этом компьютере:
// тексты Larian в репозиторий не попадают. Выбор детерминированный (порядок по SHA-1
// английского текста), поэтому при той же версии игры набор всегда тот же и прогоны
// сравнимы между собой.
import { createHash } from 'node:crypto';

/** Вид строки: от него зависят трудности перевода. */
export type EvalCategory = 'tags' | 'breaks' | 'values' | 'names' | 'plain';

export interface EvalItem {
  id: string;
  category: EvalCategory;
  source: string;
  /** Официальный перевод игры. */
  reference: string;
}

/**
 * Строк каждого вида. Больше всего — с тегами LSTag: на них ломается разметка и решается,
 * взят ли официальный термин в нужной форме.
 */
export const EVAL_QUOTAS: Readonly<Record<EvalCategory, number>> = {
  tags: 50,
  breaks: 15,
  values: 20,
  names: 20,
  plain: 15,
};

/** Длинные описания удлиняют прогон, а трудностей не добавляют. */
const MAX_CHARS = 500;

const TOOLTIP_TAG = /<LSTag\b[^>]*\bTooltip\s*=/i;
const BREAK = /<br\s*\/?>/i;
const VALUE = /\[\d+\]/;
const MARKUP = /<[^<>]+>|\[\d+\]|\{\d+\}/;

export function categoryOf(source: string): EvalCategory | null {
  if (TOOLTIP_TAG.test(source)) return 'tags';
  if (BREAK.test(source)) return 'breaks';
  if (VALUE.test(source)) return 'values';
  if (MARKUP.test(source)) return null;
  const words = source.trim().split(/\s+/).length;
  if (words <= 4 && !/[.!?]$/.test(source.trim())) return 'names';
  return 'plain';
}

/**
 * Набор из текстов игры. Строка, которую словарь переводит целиком (`exact`: имя заклинания),
 * в набор не входит: её движок не видит, и сравнивать было бы нечего.
 */
export function buildEvalSet(
  texts: readonly (readonly [string, string])[],
  options: {
    exact: (text: string) => string | null;
    quotas?: Readonly<Record<EvalCategory, number>>;
  },
): EvalItem[] {
  const quotas = options.quotas ?? EVAL_QUOTAS;
  const ordered = texts
    .filter(
      ([source, reference]) =>
        source.length <= MAX_CHARS &&
        /\p{Script=Latin}/u.test(source) &&
        /\p{Script=Cyrillic}/u.test(reference) &&
        source !== reference &&
        options.exact(source) === null,
    )
    .map(([source, reference]) => ({
      source,
      reference,
      hash: createHash('sha1').update(source).digest('hex'),
    }))
    .sort((a, b) => (a.hash < b.hash ? -1 : a.hash > b.hash ? 1 : 0));

  const taken: Record<EvalCategory, number> = { tags: 0, breaks: 0, values: 0, names: 0, plain: 0 };
  const items: EvalItem[] = [];
  for (const { source, reference, hash } of ordered) {
    const category = categoryOf(source);
    if (category === null || taken[category] >= quotas[category]) continue;
    taken[category] += 1;
    items.push({ id: hash.slice(0, 12), category, source, reference });
  }
  return items;
}
