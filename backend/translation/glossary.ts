// Термины словаря в строке (этап 7, вторая часть). Источники: официальный словарь игры и
// термины пользователя; термин пользователя побеждает (решение владельца).
//
// Правила поиска (проба на двух модах с Nexus, декабрь 2026):
// - слово внутри тега игры (LSTag с Tooltip) — перевод из того же тега в официальном тексте,
//   в начальной форме (`Tooltip="LongRest"`, «Long Rest» → «долгий отдых»; модель склоняет);
//   причастие — в форме из текста (`Tooltip="BLINDED"`, «Blinded» → «ослеплен»);
// - имя из нескольких слов — в любом регистре («attack roll»), самое длинное первым;
// - имя из одного слова — только с заглавной и не в начале предложения: «Rage» в середине
//   фразы — термин, «Help» в начале — обычное слово;
// - в середине предложения официальный перевод пишет термины со строчной («получаете
//   устойчивость»), поэтому и перевод термина отдаётся со строчной, если так в игре;
// - выражения из текстов игры (phrases.ts: «falling damage» → «урону от падения») — по основам
//   слов («Fall Damage» тоже), после имён и терминов пользователя, подсказкой без проверки.
import type { OfficialDictionary, OfficialName, TermMatch, UserTerm } from '@shared/dictionary';
import { englishStem, type Phrase } from './phrases';
import type { Glossary } from './types';

/** Слово внутри тега игры и ключ тега (BG3 — Tooltip у LSTag). */
export interface TaggedSpan {
  key: string;
  text: string;
}

/** Терминов на строку: больше модель не удержит, а подсказка вытеснит сам текст. */
export const MAX_TERMS = 12;
const MAX_WORDS = 6;

const WORD = /\p{L}[\p{L}\p{M}'’-]*/gu;
/** Граница тега: слова по разные стороны не складываются в термин, но предложение не кончается. */
const TAG_EDGE = '\u0001';
const SENTENCE_END = /[.!?:;|]/;

const lowerFirst = (text: string): string =>
  /^\p{Lu}\p{Ll}/u.test(text) ? `${text.charAt(0).toLowerCase()}${text.slice(1)}` : text;

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Текст без разметки: теги — границы слов, переносы и абзацы — конец предложения. */
function plainText(text: string): string {
  return text
    .replace(/<br\s*\/?>/gi, ' | ')
    .replace(/<[^<>]*>/g, ` ${TAG_EDGE} `)
    .replace(/\[\d+\]|\{\d+(?::[^{}]*)?\}/g, ` ${TAG_EDGE} `);
}

/** Слово стоит в начале предложения: до него только пробелы, границы тегов или знак конца. */
function atSentenceStart(plain: string, at: number): boolean {
  for (let index = at - 1; index >= 0; index -= 1) {
    const char = plain.charAt(index);
    if (char === ' ' || char === TAG_EDGE || char === '\t' || char === '\n') continue;
    return SENTENCE_END.test(char) || char === '"' || char === '«' || char === '(';
  }
  return true;
}

interface Token {
  word: string;
  at: number;
  end: number;
}

export function createGlossary(options: {
  official: OfficialDictionary | null;
  user: readonly UserTerm[];
  taggedSpans: (text: string) => TaggedSpan[];
  /** Выражения из текстов игры (phrases.ts). */
  phrases?: readonly Phrase[];
}): Glossary {
  const phrases = new Map((options.phrases ?? []).map((phrase) => [phrase.key, phrase]));
  const names = new Map<string, OfficialName>();
  for (const name of options.official?.names ?? []) names.set(name.source.toLowerCase(), name);
  const tags = options.official?.tags ?? {};
  const user = new Map<string, UserTerm>();
  for (const term of options.user) user.set(term.source.toLowerCase(), term);
  // Термины пользователя — длинные первыми, по границам слов в любом регистре.
  const userPatterns = [...user.values()]
    .sort((a, b) => b.source.length - a.source.length)
    .map((term) => ({
      term,
      pattern: new RegExp(
        `(?<![\\p{L}\\p{M}])${escapeRegExp(term.source)}(?![\\p{L}\\p{M}])`,
        'giu',
      ),
    }));

  function officialName(phrase: string): OfficialName | undefined {
    const lower = phrase.toLowerCase();
    const exact = names.get(lower);
    if (exact !== undefined) return exact;
    // «Attack Rolls» → «Attack Roll»: множественное число у имени из нескольких слов.
    if (lower.includes(' ') && lower.endsWith('s')) return names.get(lower.slice(0, -1));
    return undefined;
  }

  return {
    size: names.size + user.size + phrases.size,

    exact(text) {
      const source = text.trim();
      if (source === '' || /[<>[\]{}]/.test(source)) return null;
      const lower = source.toLowerCase();
      return user.get(lower)?.target ?? names.get(lower)?.target ?? null;
    },

    find(text) {
      const found: TermMatch[] = [];
      const seen = new Set<string>();
      const add = (match: TermMatch) => {
        const key = match.source.toLowerCase();
        if (seen.has(key) || found.length >= MAX_TERMS) return;
        seen.add(key);
        found.push(match);
      };

      // 1. Слова внутри тегов игры.
      for (const span of options.taggedSpans(text)) {
        const word = span.text.trim();
        if (word === '' || !/\p{L}/u.test(word)) continue;
        const lower = word.toLowerCase();
        const own = user.get(lower);
        if (own !== undefined) {
          add({ source: word, target: own.target, origin: 'user', tagged: true });
          continue;
        }
        const form = tags[span.key]?.[lower];
        if (form !== undefined) {
          add({ source: word, target: form, origin: 'official', tagged: true });
          continue;
        }
        const name = officialName(word);
        if (name !== undefined) {
          const target = name.lower ? lowerFirst(name.target) : name.target;
          add({ source: word, target, origin: 'official', tagged: true });
        }
      }

      const plain = plainText(text);
      const covered: [number, number][] = [];
      const isCovered = (at: number, end: number) =>
        covered.some(([from, to]) => at < to && end > from);

      // 2. Термины пользователя в тексте.
      for (const { term, pattern } of userPatterns) {
        pattern.lastIndex = 0;
        for (const match of plain.matchAll(pattern)) {
          const at = match.index;
          const end = at + match[0].length;
          if (isCovered(at, end)) continue;
          covered.push([at, end]);
          add({ source: match[0], target: term.target, origin: 'user', tagged: false });
        }
      }

      // 3. Официальные имена: самое длинное сочетание слов первым.
      const tokens: Token[] = [...plain.matchAll(WORD)].map((match) => ({
        word: match[0],
        at: match.index,
        end: match.index + match[0].length,
      }));
      for (let index = 0; index < tokens.length && found.length < MAX_TERMS; index += 1) {
        for (let size = Math.min(MAX_WORDS, tokens.length - index); size >= 1; size -= 1) {
          const span = tokens.slice(index, index + size);
          const first = span[0];
          const last = span.at(-1);
          if (first === undefined || last === undefined) continue;
          // Слова одного термина не разделены тегом, переносом или знаком.
          const between = plain.slice(first.at, last.end);
          if (size > 1 && (between.includes(TAG_EDGE) || /[.!?:;|,()]/.test(between))) continue;
          if (isCovered(first.at, last.end)) continue;
          const phrase = span.map((token) => token.word).join(' ');
          const name = officialName(phrase);
          if (name === undefined) continue;
          const start = atSentenceStart(plain, first.at);
          if (size === 1 && (phrase.length < 3 || !/^\p{Lu}/u.test(phrase) || start)) continue;
          covered.push([first.at, last.end]);
          const target = name.lower && !start ? lowerFirst(name.target) : name.target;
          add({ source: phrase, target, origin: 'official', tagged: false });
          index += size - 1;
          break;
        }
      }

      // 4. Выражения игры: по основам слов, длинные первыми.
      if (phrases.size > 0) {
        const stems = tokens.map((token) => englishStem(token.word));
        for (let index = 0; index < tokens.length && found.length < MAX_TERMS; index += 1) {
          for (let size = Math.min(3, tokens.length - index); size >= 2; size -= 1) {
            const first = tokens[index];
            const last = tokens[index + size - 1];
            if (first === undefined || last === undefined) continue;
            const between = plain.slice(first.at, last.end);
            if (between.includes(TAG_EDGE) || /[.!?:;|,()]/.test(between)) continue;
            if (isCovered(first.at, last.end)) continue;
            const phrase = phrases.get(stems.slice(index, index + size).join(' '));
            if (phrase === undefined) continue;
            covered.push([first.at, last.end]);
            add({ source: between, target: phrase.target, origin: 'official', tagged: false });
            index += size - 1;
            break;
          }
        }
      }
      return found;
    },
  };
}
