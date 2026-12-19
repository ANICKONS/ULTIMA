// Метрики эталонного набора: близость к официальному переводу (chrF++) и слова в тегах.
//
// chrF++ (Popović, 2017) — своя реализация по описанию sacrebleu: символьные n-граммы 1–6
// без пробелов и словесные 1–2, средняя точность и полнота по порядкам, F при β = 2 (полнота
// важнее точности). Счёт по всему набору (корпусный), 0–100. Порог «хорошо» для BG3 не
// проверен: метрика нужна, чтобы сравнивать движки и правки подсказок между собой.

const CHAR_ORDER = 6;
const WORD_ORDER = 2;
const BETA = 2;

/** Текст без разметки: содержимое тегов остаётся, сами теги и иконки — нет; «ё» → «е». */
export function plainOf(text: string): string {
  return text
    .replace(/<LSTag\b[^>]*\/>/gi, ' ')
    .replace(/<\/?[^<>]+>/g, ' ')
    .replace(/ё/g, 'е')
    .replace(/Ё/g, 'Е')
    .replace(/\s+/g, ' ')
    .trim();
}

function ngrams(units: readonly string[], n: number, glue: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (let at = 0; at + n <= units.length; at += 1) {
    const gram = units.slice(at, at + n).join(glue);
    counts.set(gram, (counts.get(gram) ?? 0) + 1);
  }
  return counts;
}

const wordsOf = (text: string): string[] =>
  text
    .split(/\s+/)
    .map((word) => word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
    .filter((word) => word !== '');

interface OrderStats {
  matches: number;
  hypothesis: number;
  reference: number;
}

/** chrF++ по набору строк: `hypotheses[i]` против `references[i]`; пустой перевод — 0 совпадений. */
export function chrfPlusPlus(hypotheses: readonly string[], references: readonly string[]): number {
  const orders: OrderStats[] = Array.from({ length: CHAR_ORDER + WORD_ORDER }, () => ({
    matches: 0,
    hypothesis: 0,
    reference: 0,
  }));
  for (let index = 0; index < references.length; index += 1) {
    const hyp = plainOf(hypotheses[index] ?? '');
    const ref = plainOf(references[index] ?? '');
    const hypChars = [...hyp.replace(/\s/g, '')];
    const refChars = [...ref.replace(/\s/g, '')];
    const hypWords = wordsOf(hyp);
    const refWords = wordsOf(ref);
    const pairs: [Map<string, number>, Map<string, number>][] = [
      ...Array.from(
        { length: CHAR_ORDER },
        (_, n) =>
          [ngrams(hypChars, n + 1, ''), ngrams(refChars, n + 1, '')] as [
            Map<string, number>,
            Map<string, number>,
          ],
      ),
      ...Array.from(
        { length: WORD_ORDER },
        (_, n) =>
          [ngrams(hypWords, n + 1, ' '), ngrams(refWords, n + 1, ' ')] as [
            Map<string, number>,
            Map<string, number>,
          ],
      ),
    ];
    pairs.forEach(([h, r], order) => {
      const stats = orders[order] as OrderStats;
      for (const [gram, count] of h) stats.matches += Math.min(count, r.get(gram) ?? 0);
      for (const count of h.values()) stats.hypothesis += count;
      for (const count of r.values()) stats.reference += count;
    });
  }
  const used = orders.filter((stats) => stats.reference > 0);
  if (used.length === 0) return 0;
  const precision =
    used.reduce(
      (sum, stats) => sum + (stats.hypothesis > 0 ? stats.matches / stats.hypothesis : 0),
      0,
    ) / used.length;
  const recall =
    used.reduce((sum, stats) => sum + stats.matches / stats.reference, 0) / used.length;
  if (precision + recall === 0) return 0;
  const beta2 = BETA * BETA;
  return (100 * (1 + beta2) * precision * recall) / (beta2 * precision + recall);
}

const TAG = /<LSTag\b([^>]*)>([^<]*)<\/LSTag\s*>/gi;
const TOOLTIP = /\bTooltip\s*=\s*"([^"]*)"/i;

/** Слова в тегах по Tooltip; подсказка, которая в строке не одна, не считается. */
function tagWords(text: string): Map<string, string> {
  const byKey = new Map<string, string[]>();
  for (const match of text.matchAll(TAG)) {
    const key = TOOLTIP.exec(match[1] ?? '')?.[1];
    if (key === undefined) continue;
    byKey.set(key, [...(byKey.get(key) ?? []), (match[2] ?? '').trim()]);
  }
  return new Map(
    [...byKey]
      .filter(([, words]) => words.length === 1)
      .map(([key, words]) => [key, words[0] ?? '']),
  );
}

const normalize = (text: string): string =>
  text.toLowerCase().replace(/ё/g, 'е').replace(/[«»"]/g, '').replace(/\s+/g, ' ').trim();
const stemOf = (word: string): string => word.slice(0, Math.max(4, Math.ceil(word.length * 0.6)));

/**
 * Слова в тегах против официального перевода той же строки: сколько пар сравнили, в скольких
 * те же слова (основы: любой падеж) и в скольких та же форма слова.
 */
export function tagAgreement(
  output: string,
  reference: string,
): { pairs: number; sameWords: number; sameForm: number } {
  const ours = tagWords(output);
  const official = tagWords(reference);
  let pairs = 0;
  let sameWords = 0;
  let sameForm = 0;
  for (const [key, expected] of official) {
    const got = ours.get(key);
    if (got === undefined || !/\p{L}/u.test(expected)) continue;
    pairs += 1;
    const want = normalize(expected);
    const have = normalize(got);
    if (want === have) sameForm += 1;
    const words = have.split(/[^\p{L}]+/u).filter(Boolean);
    const needed = want.split(/[^\p{L}]+/u).filter((word) => word.length >= 3);
    if (needed.every((word) => words.some((candidate) => candidate.startsWith(stemOf(word))))) {
      sameWords += 1;
    }
  }
  return { pairs, sameWords, sameForm };
}

/** Латиница в переводе (слово от 3 букв вне разметки), которой нет в официальном. */
export function hasLatinResidue(output: string, reference: string): boolean {
  const latin = (text: string) =>
    plainOf(text.replace(/\[\d+\]/g, ' '))
      .split(/[^A-Za-z]+/)
      .filter((word) => word.length >= 3);
  const official = new Set(latin(reference).map((word) => word.toLowerCase()));
  return latin(output).some((word) => !official.has(word.toLowerCase()));
}
