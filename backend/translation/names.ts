// Имена, которые уже переведены в проекте или сборке: «Blood Rebuke» → «Кровавая отповедь».
// Когда то же имя встречается в описании, модель получает этот перевод термином, а проверка
// перевода требует его (service.ts), иначе описание называло заклинание по-своему («Кровавое
// осуждение»; просьба пользователя, декабрь 2026).
//
// Имя — короткая строка без разметки и без знаков конца предложения, 2–5 слов, слова от 4 букв —
// с заглавной («Underwear of Rituals», но не «Turn off the light»). Одно слово — не имя: в
// сборке это чаще слово интерфейса («Left» → «Стрелка влево», «Dead» → «Смерть»), а не название;
// имена из одного слова (персонажи, расы) есть в словаре игры, свои — в словаре пользователя. Источники: переводы проекта
// (правки человека и переводы модов раньше переводов ИИ) и переводы этой же задачи — ИИ берёт
// свой же перевод имени. В тексте имя ищется с тем же регистром.
import type { EngineTerm } from './types';

const WORD = /\p{L}[\p{L}\p{M}'’-]*/gu;
const MARKUP = /[<>[\]{}]/;
const LETTER = /\p{L}/u;
const MAX_WORDS = 5;
const MAX_SOURCE = 60;
const MAX_TARGET = 80;

/** Строка похожа на имя (заклинания, предмета, умения). */
export function isNameLike(text: string): boolean {
  const source = text.trim();
  if (source.length < 3 || source.length > MAX_SOURCE || MARKUP.test(source)) return false;
  if (/[\n.!?:;,"«»()]/.test(source)) return false;
  const words = source.match(WORD) ?? [];
  if (words.length < 2 || words.length > MAX_WORDS) return false;
  // Между словами — только пробелы: «Fire/Ice» и «+1» — не имена.
  if (words.join(' ') !== source.replace(/\s+/g, ' ')) return false;
  if (!/^\p{Lu}/u.test(words[0] ?? '')) return false;
  return words.every((word) => word.length < 4 || /^\p{Lu}/u.test(word));
}

export interface NameIndex {
  /** Запомнить перевод строки, если строка — имя; первый перевод имени остаётся. */
  add(source: string, target: string): void;
  /**
   * Имена из индекса в тексте, длинные первыми, не больше `limit`. `taken` — термины словаря
   * этой строки: имя, которое с ними пересекается, не добавляется.
   */
  find(text: string, taken: readonly string[], limit: number): EngineTerm[];
  readonly size: number;
}

export function createNameIndex(): NameIndex {
  const names = new Map<string, EngineTerm>();

  return {
    get size() {
      return names.size;
    },

    add(source, target) {
      const name = source.trim().replace(/\s+/g, ' ');
      const translation = target.trim();
      if (!isNameLike(name) || names.has(name)) return;
      if (translation === '' || translation.length > MAX_TARGET || MARKUP.test(translation)) return;
      if (!LETTER.test(translation) || translation.toLowerCase() === name.toLowerCase()) return;
      names.set(name, { source: name, target: translation });
    },

    // Поиск по словам: сочетание до 5 слов подряд (между ними только пробелы) — ключ в словаре
    // имён. Имён в сборке тысячи: по выражению на имя было бы слишком долго.
    find(text, taken, limit) {
      if (names.size === 0 || limit <= 0) return [];
      // Без разметки: имя внутри тега тоже имя, теги — границы слов.
      const plain = text.replace(/<[^<>]*>/g, ' | ');
      const tokens = [...plain.matchAll(WORD)].map((match) => ({
        word: match[0],
        at: match.index,
        end: match.index + match[0].length,
      }));
      const busy = taken.map((value) => value.toLowerCase());
      const found: EngineTerm[] = [];
      const seen = new Set<string>();
      for (let index = 0; index < tokens.length && found.length < limit; index += 1) {
        for (let size = Math.min(MAX_WORDS, tokens.length - index); size >= 2; size -= 1) {
          const span = tokens.slice(index, index + size);
          const first = span[0];
          const last = span.at(-1);
          if (first === undefined || last === undefined) continue;
          if (
            size > 1 &&
            !/^[\p{L}\p{M}'’-]+(?: [\p{L}\p{M}'’-]+)*$/u.test(plain.slice(first.at, last.end))
          ) {
            continue;
          }
          const term = names.get(span.map((token) => token.word).join(' '));
          if (term === undefined) continue;
          // Вся строка — это имя: её переводит память, термин не нужен.
          if (plain.trim() === term.source) break;
          const lower = term.source.toLowerCase();
          if (busy.some((value) => value.includes(lower) || lower.includes(value))) break;
          if (!seen.has(term.source)) {
            seen.add(term.source);
            found.push(term);
          }
          index += size - 1;
          break;
        }
      }
      // Длинные первыми: в подсказке модели важнее составные имена.
      return found.sort((a, b) => b.source.length - a.source.length);
    },
  };
}
