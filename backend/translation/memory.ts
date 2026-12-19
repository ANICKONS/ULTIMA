// Память переводов (этап 7, вторая часть): одинаковые и похожие предложения в разных строках
// переводятся одинаково. Пример владельца: «When you take damage from a creature you can see
// within [1], you can take a Reaction…» стоит отдельной строкой и третьим абзацем другой
// строки («In addition, when you take damage… within [4]…»), а перевод выходил разным.
//
// Строка делится на абзацы (между `<br>`) и предложения. Пара «оригинал → перевод»
// запоминается целиком и по абзацам и предложениям, если их число в переводе сошлось.
// Метки и плейсхолдеры хранятся в местной нумерации — по порядку в оригинале сегмента, — поэтому
// предложение с `[4]` и `<g3>` и то же предложение с `[1]` и `<g1>` — одна запись.
// Всё работает с маскированным текстом (`<gN>`, `<xN/>`, `<br>`, `[1]`, `{0}`).

const TOKEN = /<\/?g\d+>|<x\d+\/>|<br>|\[\d+\]|\{\d+(?::[^{}]*)?\}/g;

/** Похожесть, с которой предложение уже считается тем же (пример для перевода). */
export const SIMILAR = 0.72;
/** Короче этого (видимый текст) — не ищем: имена и короткие фразы — дело словаря. */
const MIN_LENGTH = 16;
const CANDIDATES = 24;

interface Localized {
  text: string;
  /** Номер метки в строке по местному номеру: `pairs[0]` — оригинал `<g1>` сегмента. */
  pairs: string[];
  atoms: string[];
  values: string[];
}

/** Сегмент в местной нумерации; `null` — метки не сбалансированы внутри сегмента. */
function localize(segment: string): Localized | null {
  const pairs: string[] = [];
  const atoms: string[] = [];
  const values: string[] = [];
  const open = new Set<string>();
  let broken = false;
  const text = segment.replace(TOKEN, (token) => {
    let match = /^<g(\d+)>$/.exec(token);
    if (match !== null) {
      const id = match[1] ?? '';
      if (pairs.includes(id)) broken = true;
      pairs.push(id);
      open.add(id);
      return `<g${pairs.length}>`;
    }
    match = /^<\/g(\d+)>$/.exec(token);
    if (match !== null) {
      const id = match[1] ?? '';
      if (!open.delete(id)) broken = true;
      return `</g${pairs.indexOf(id) + 1}>`;
    }
    match = /^<x(\d+)\/>$/.exec(token);
    if (match !== null) {
      atoms.push(match[1] ?? '');
      return `<x${atoms.length}/>`;
    }
    if (token === '<br>') return token;
    let index = values.indexOf(token);
    if (index === -1) {
      values.push(token);
      index = values.length - 1;
    }
    return `[${index + 1}]`;
  });
  return broken || open.size > 0 ? null : { text, pairs, atoms, values };
}

/** Перевод сегмента в местную нумерацию его оригинала; чужая метка — `null`. */
function localizeLike(target: string, source: Localized): string | null {
  let broken = false;
  const text = target.replace(TOKEN, (token) => {
    let match = /^<(\/?)g(\d+)>$/.exec(token);
    if (match !== null) {
      const index = source.pairs.indexOf(match[2] ?? '');
      if (index === -1) broken = true;
      return `<${match[1] ?? ''}g${index + 1}>`;
    }
    match = /^<x(\d+)\/>$/.exec(token);
    if (match !== null) {
      const index = source.atoms.indexOf(match[1] ?? '');
      if (index === -1) broken = true;
      return `<x${index + 1}/>`;
    }
    if (token === '<br>') return token;
    const index = source.values.indexOf(token);
    if (index === -1) broken = true;
    return `[${index + 1}]`;
  });
  return broken ? null : text;
}

/** Из местной нумерации — в нумерацию текущего сегмента. */
function delocalize(local: string, current: Localized): string | null {
  let broken = false;
  const text = local.replace(
    /<(\/?)g(\d+)>|<x(\d+)\/>|<br>|\[(\d+)\]/g,
    (token, slash, pair, atom, value) => {
      if (pair !== undefined) {
        const id = current.pairs[Number(pair) - 1];
        if (id === undefined) broken = true;
        return `<${slash ?? ''}g${id ?? ''}>`;
      }
      if (atom !== undefined) {
        const id = current.atoms[Number(atom) - 1];
        if (id === undefined) broken = true;
        return `<x${id ?? ''}/>`;
      }
      if (value !== undefined) {
        const original = current.values[Number(value) - 1];
        if (original === undefined) broken = true;
        return original ?? token;
      }
      return token;
    },
  );
  return broken ? null : text;
}

/** Сегмент без меток тегов и иконок (переносы и плейсхолдеры остаются). */
const withoutMarks = (local: string): string =>
  local
    .replace(/<\/?g\d+>|<x\d+\/>/g, '')
    .replace(/ {2,}/g, ' ')
    .trim();

const sameShape = (a: Localized, b: { pairs: number; atoms: number; values: number }) =>
  a.pairs.length === b.pairs && a.atoms.length === b.atoms && a.values.length === b.values;

/** Текст для сравнения: без меток, плейсхолдеры — `#`, нижний регистр. */
function visible(local: string): string {
  return local
    .replace(/<[^<>]*>/g, ' ')
    .replace(/\[\d+\]/g, '#')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function trigrams(text: string): Set<string> {
  const padded = `  ${text} `;
  const out = new Set<string>();
  for (let index = 0; index < padded.length - 2; index += 1)
    out.add(padded.slice(index, index + 3));
  return out;
}

/** Коэффициент Дайса по триграммам: 1 — одинаковые. */
function dice(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const gram of a) if (b.has(gram)) shared += 1;
  return (2 * shared) / (a.size + b.size);
}

const words = (text: string): string[] =>
  [...new Set(text.split(/[^\p{L}#]+/u))].filter((word) => word.length >= 3);

/** Абзацы строки (между `<br>`). */
export function paragraphs(text: string): string[] {
  return text
    .split(/\s*(?:<br>\s*)+/)
    .map((part) => part.trim())
    .filter((part) => part !== '');
}

/** Предложения абзаца: точка, «!» или «?», пробел и заглавная (метка, плейсхолдер), не внутри тега. */
export function sentences(paragraph: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  const pattern = /<g\d+>|<\/g\d+>|[.!?…]["»”)]?\s+(?=[\p{Lu}<[{«"])/gu;
  for (const match of paragraph.matchAll(pattern)) {
    if (match[0].startsWith('<g')) depth += 1;
    else if (match[0].startsWith('</g')) depth -= 1;
    else if (depth === 0) {
      out.push(paragraph.slice(start, match.index + match[0].length).trim());
      start = match.index + match[0].length;
    }
  }
  out.push(paragraph.slice(start).trim());
  return out.filter((part) => part !== '');
}

type SegmentKind = 'whole' | 'paragraph' | 'sentence';

/** Пары сегментов оригинала и перевода: строка, абзацы и предложения, если их число сошлось. */
function alignedSegments(source: string, target: string): [string, string, SegmentKind][] {
  const pairs: [string, string, SegmentKind][] = [[source, target, 'whole']];
  const sourceParagraphs = paragraphs(source);
  const targetParagraphs = paragraphs(target);
  if (sourceParagraphs.length !== targetParagraphs.length) return pairs;
  sourceParagraphs.forEach((paragraph, index) => {
    const translated = targetParagraphs[index] ?? '';
    if (sourceParagraphs.length > 1) pairs.push([paragraph, translated, 'paragraph']);
    const sourceSentences = sentences(paragraph);
    const targetSentences = sentences(translated);
    if (sourceSentences.length > 1 && sourceSentences.length === targetSentences.length) {
      sourceSentences.forEach((sentence, at) =>
        pairs.push([sentence, targetSentences[at] ?? '', 'sentence']),
      );
    }
  });
  return pairs;
}

/** Все сегменты строки для поиска: строка, абзацы, предложения (без повторов). */
function segmentsOf(text: string): string[] {
  const out = new Set<string>([text]);
  for (const paragraph of paragraphs(text)) {
    out.add(paragraph);
    for (const sentence of sentences(paragraph)) out.add(sentence);
  }
  return [...out];
}

interface Entry {
  source: string;
  target: string;
  shape: { pairs: number; atoms: number; values: number };
  grams: Set<string>;
  length: number;
}

/** Пример для движка: сегмент оригинала и его перевод в нумерации текущей строки. */
export interface MemoryExample {
  source: string;
  target: string;
  similarity: number;
}

/** Поиск похожего по триграммам, кандидаты — по общим словам. */
export function createSimilarityIndex<T>() {
  const items: { value: T; grams: Set<string>; length: number }[] = [];
  const byWord = new Map<string, number[]>();
  return {
    add(text: string, value: T): void {
      const id = items.length;
      items.push({ value, grams: trigrams(text), length: text.length });
      for (const word of words(text)) {
        const list = byWord.get(word);
        if (list === undefined) byWord.set(word, [id]);
        else list.push(id);
      }
    },
    /** Похожие не ниже `threshold`, лучшие первыми. */
    find(text: string, threshold: number, limit: number): { value: T; similarity: number }[] {
      const shared = new Map<number, number>();
      for (const word of words(text)) {
        for (const id of byWord.get(word) ?? []) shared.set(id, (shared.get(id) ?? 0) + 1);
      }
      const grams = trigrams(text);
      return [...shared]
        .sort((a, b) => b[1] - a[1])
        .slice(0, CANDIDATES)
        .map(([id]) => {
          const item = items[id];
          return item === undefined
            ? null
            : { value: item.value, similarity: dice(grams, item.grams) };
        })
        .filter(
          (hit): hit is { value: T; similarity: number } =>
            hit !== null && hit.similarity >= threshold,
        )
        .sort((a, b) => b.similarity - a.similarity)
        .slice(0, limit);
    },
  };
}

export interface TranslationMemory {
  /**
   * Запомнить перевод строки (оба текста — маскированные, в нумерации строки). `wholeOnly` —
   * дословно только строка целиком, абзацы — лишь примеры, предложения не запоминаются
   * (тексты игры).
   */
  add(source: string, target: string, options?: { wholeOnly?: boolean }): void;
  /** Та же строка уже переведена: перевод в нумерации этой строки. */
  exact(source: string): string | null;
  /** Похожие сегменты с переводом — примеры для движка, лучшие первыми. */
  examples(source: string, limit: number): MemoryExample[];
  /**
   * Абзацы и предложения, которые уже переводились дословно так же, — в переводе как в
   * первый раз (пример модель может пересказать: «сосредотачиваться» и «концентрироваться»).
   * Число абзацев или предложений в переводе не сошлось — этот уровень не трогается.
   */
  enforce(source: string, target: string): string;
  readonly size: number;
}

export function createTranslationMemory(): TranslationMemory {
  const entries = new Map<string, Entry>();
  const index = createSimilarityIndex<Entry>();
  /** Сегменты, которые есть только примерами (части текстов игры). */
  const hints = new Set<string>();

  function remember(source: string, target: string, hintOnly = false): void {
    const local = localize(source);
    if (local === null) return;
    const key = local.text;
    // Первый перевод задаёт образец: дальше похожее переводится так же.
    if (entries.has(key) || (hintOnly && hints.has(key))) return;
    const translated = localizeLike(target, local);
    if (translated === null) return;
    const check = localize(translated);
    if (
      check === null ||
      !sameShape(check, {
        pairs: local.pairs.length,
        atoms: local.atoms.length,
        values: local.values.length,
      })
    ) {
      return;
    }
    const seen = visible(key);
    const entry: Entry = {
      source: key,
      target: translated,
      shape: { pairs: local.pairs.length, atoms: local.atoms.length, values: local.values.length },
      grams: trigrams(seen),
      length: seen.length,
    };
    // Пример с тем же текстом уже есть: дословный перевод его не дублирует в поиске похожих.
    const indexed = hints.has(key);
    if (hintOnly) hints.add(key);
    else entries.set(key, entry);
    if (seen.length >= MIN_LENGTH && !indexed) index.add(seen, entry);
  }

  function exact(source: string): string | null {
    const local = localize(source);
    if (local === null) return null;
    const entry = entries.get(local.text);
    return entry === undefined ? null : delocalize(entry.target, local);
  }

  return {
    get size() {
      return entries.size;
    },

    add(source, target, options = {}) {
      for (const [from, to, kind] of alignedSegments(source, target)) {
        if (options.wholeOnly !== true) remember(from, to);
        // Текст игры: предложение без контекста строки вводит в заблуждение даже примером
        // (подлежащее «гремишка» в «Allergic to magic.»), абзац — только пример.
        else if (kind === 'whole') remember(from, to);
        else if (kind === 'paragraph') remember(from, to, true);
      }
    },

    exact,

    enforce(source, target) {
      const sourceParagraphs = paragraphs(source);
      // Перевод по абзацам с теми же разделителями между ними.
      const parts = target.split(/(\s*(?:<br>\s*)+)/);
      const slots = parts
        .map((part, at) => ({ part, at }))
        .filter(({ part }) => part.trim() !== '' && !/^\s*(?:<br>\s*)+$/.test(part));
      if (slots.length !== sourceParagraphs.length) return target;
      sourceParagraphs.forEach((paragraph, index) => {
        const slot = slots[index];
        if (slot === undefined) return;
        const lead = /^\s*/.exec(slot.part)?.[0] ?? '';
        const trail = /\s*$/.exec(slot.part)?.[0] ?? '';
        const whole = sourceParagraphs.length > 1 ? exact(paragraph) : null;
        if (whole !== null) {
          parts[slot.at] = `${lead}${whole}${trail}`;
          return;
        }
        const sourceSentences = sentences(paragraph);
        const targetSentences = sentences(slot.part.trim());
        if (sourceSentences.length < 2 || sourceSentences.length !== targetSentences.length) return;
        const replaced = sourceSentences.map(
          (sentence, at) => exact(sentence) ?? targetSentences[at] ?? '',
        );
        parts[slot.at] = `${lead}${replaced.join(' ')}${trail}`;
      });
      return parts.join('');
    },

    examples(source, limit) {
      const found: (MemoryExample & { length: number })[] = [];
      for (const segment of segmentsOf(source)) {
        const local = localize(segment);
        if (local === null) continue;
        const seen = visible(local.text);
        if (seen.length < MIN_LENGTH) continue;
        for (const hit of index.find(seen, SIMILAR, 3)) {
          // Те же слова, но тегов больше или меньше («Bonus Action» и ещё «melee weapon
          // Attack» в теге) — пример без тегов: формулировка важнее разметки.
          const same = sameShape(local, hit.value.shape);
          if (!same && hit.value.shape.values !== local.values.length) continue;
          const source = same ? hit.value.source : withoutMarks(hit.value.source);
          const target = same ? hit.value.target : withoutMarks(hit.value.target);
          const from = delocalize(source, local);
          const to = delocalize(target, local);
          if (from === null || to === null) continue;
          found.push({
            source: from,
            target: to,
            similarity: hit.similarity,
            length: hit.value.length,
          });
        }
      }
      // Лучшие первыми; пример, который целиком внутри уже взятого, — лишний.
      found.sort((a, b) => b.similarity - a.similarity || b.length - a.length);
      const picked: MemoryExample[] = [];
      for (const item of found) {
        if (picked.length >= limit) break;
        if (
          picked.some(
            (chosen) => chosen.source.includes(item.source) || chosen.source === item.source,
          )
        ) {
          continue;
        }
        picked.push({ source: item.source, target: item.target, similarity: item.similarity });
      }
      return picked;
    },
  };
}

/** Видимый текст маскированной строки — для поиска похожих в задаче. */
export function similarityText(source: string): string {
  const local = localize(source);
  return visible(local?.text ?? source);
}
