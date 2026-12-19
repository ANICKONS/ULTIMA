// Разметка строк для подсветки и проверок: теги `<LSTag …>`, переносы `<br>`, прочие теги и
// плейсхолдеры `[1]` / `{0}`. Регулярное выражение — из 1.x, с `[^<>]*` из v2: незакрытый
// `<` не съедает строку до следующего тега.

export type TokenKind = 'text' | 'lstag' | 'break' | 'tag' | 'placeholder';

export interface Token {
  kind: TokenKind;
  value: string;
}

const SPLIT = /(<\/?[A-Za-z][^<>]*>|\[\d+\]|\{\d+\})/g;

function kindOf(token: string): TokenKind {
  if (token.startsWith('[') || token.startsWith('{')) return 'placeholder';
  if (/^<\/?br\b/i.test(token)) return 'break';
  if (/^<\/?lstag\b/i.test(token)) return 'lstag';
  return 'tag';
}

export function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let last = 0;
  for (const match of text.matchAll(SPLIT)) {
    if (match.index > last) tokens.push({ kind: 'text', value: text.slice(last, match.index) });
    tokens.push({ kind: kindOf(match[0]), value: match[0] });
    last = match.index + match[0].length;
  }
  if (last < text.length) tokens.push({ kind: 'text', value: text.slice(last) });
  return tokens;
}

/** Замечания к переводу строки. Пустой перевод замечаний не даёт: строка остаётся оригиналом. */
export type IssueCode = 'placeholders' | 'lstag' | 'breaks' | 'tags';

const ISSUE_ORDER: readonly IssueCode[] = ['placeholders', 'lstag', 'breaks', 'tags'];

interface MarkupProfile {
  placeholders: string;
  lstag: string;
  breaks: number;
  tags: string;
}

// Пробелы внутри тега не важны для игры, регистр имени тега — тоже.
const normalizeTag = (tag: string): string =>
  tag
    .replace(/\s+/g, ' ')
    .replace(/^<(\/?)(\w+)/, (_, slash: string, name: string) => `<${slash}${name.toLowerCase()}`);

function profile(text: string): MarkupProfile {
  const placeholders: string[] = [];
  const lstag: string[] = [];
  const tags: string[] = [];
  let breaks = 0;
  for (const token of tokenize(text)) {
    if (token.kind === 'placeholder') placeholders.push(token.value);
    else if (token.kind === 'break') breaks += 1;
    // Открывающий LSTag сравнивается целиком: Tooltip и Type — идентификаторы игры,
    // их переводить нельзя.
    else if (token.kind === 'lstag') lstag.push(normalizeTag(token.value));
    else if (token.kind === 'tag') tags.push(normalizeTag(token.value));
  }
  return {
    placeholders: placeholders.sort().join('\u0000'),
    lstag: lstag.sort().join('\u0000'),
    breaks,
    tags: tags.sort().join('\u0000'),
  };
}

const LETTER = /\p{L}/u;

/** Парные LSTag: открывающий тег (нормализованный) и есть ли внутри буквы. */
function lstagSpans(text: string): { tag: string; letters: boolean }[] {
  const spans: { tag: string; letters: boolean }[] = [];
  const stack: { tag: string; text: string }[] = [];
  for (const token of tokenize(text)) {
    if (token.kind === 'text') {
      for (const open of stack) open.text += token.value;
    } else if (token.kind === 'lstag') {
      if (token.value.startsWith('</')) {
        const open = stack.pop();
        if (open !== undefined) spans.push({ tag: open.tag, letters: LETTER.test(open.text) });
      } else if (!/\/\s*>$/.test(token.value)) {
        stack.push({ tag: normalizeTag(token.value), text: '' });
      }
    }
  }
  return spans;
}

/**
 * LSTag, внутри которых в оригинале слово, а в переводе пусто или знак: «ослепить
 * нападающего <LSTag … Tooltip="BLINDED">.</LSTag>». Игра покажет пустую подсказку.
 */
function emptiedLstags(original: string, translation: string): string[] {
  const target = lstagSpans(translation);
  const used = new Set<number>();
  const emptied: string[] = [];
  for (const span of lstagSpans(original)) {
    if (!span.letters) continue;
    const at = target.findIndex((item, index) => !used.has(index) && item.tag === span.tag);
    if (at === -1) continue;
    used.add(at);
    if (target[at]?.letters === false) emptied.push(span.tag);
  }
  return emptied;
}

export function findIssues(original: string, translation: string): IssueCode[] {
  if (translation.trim() === '') return [];
  const source = profile(original);
  const target = profile(translation);
  const issues = new Set<IssueCode>();
  if (source.placeholders !== target.placeholders) issues.add('placeholders');
  if (source.lstag !== target.lstag || emptiedLstags(original, translation).length > 0) {
    issues.add('lstag');
  }
  if (source.breaks !== target.breaks) issues.add('breaks');
  if (source.tags !== target.tags) issues.add('tags');
  return ISSUE_ORDER.filter((code) => issues.has(code));
}

/** Что именно не так: недостающие и лишние элементы разметки или число вместо ожидаемого. */
export type IssueDetail =
  | { code: 'placeholders' | 'tags'; missing: string[]; extra: string[] }
  | {
      code: 'lstag';
      missing: string[];
      extra: string[];
      closing: { expected: number; actual: number } | null;
      /** Теги, из которых выпало слово (имена для человека). */
      empty: string[];
    }
  | { code: 'breaks'; expected: number; actual: number };

interface MarkupParts {
  placeholders: string[];
  lstagOpen: string[];
  lstagClose: number;
  breaks: number;
  tags: string[];
}

function parts(text: string): MarkupParts {
  const result: MarkupParts = {
    placeholders: [],
    lstagOpen: [],
    lstagClose: 0,
    breaks: 0,
    tags: [],
  };
  for (const token of tokenize(text)) {
    if (token.kind === 'placeholder') result.placeholders.push(token.value);
    else if (token.kind === 'break') result.breaks += 1;
    else if (token.kind === 'lstag') {
      if (token.value.startsWith('</')) result.lstagClose += 1;
      else result.lstagOpen.push(normalizeTag(token.value));
    } else if (token.kind === 'tag') result.tags.push(normalizeTag(token.value));
  }
  return result;
}

/** Разница мультимножеств: чего из оригинала нет в переводе и что в переводе лишнее. */
function diff(
  source: readonly string[],
  target: readonly string[],
): { missing: string[]; extra: string[] } {
  const left = new Map<string, number>();
  for (const item of source) left.set(item, (left.get(item) ?? 0) + 1);
  const extra: string[] = [];
  for (const item of target) {
    const count = left.get(item) ?? 0;
    if (count > 0) left.set(item, count - 1);
    else extra.push(item);
  }
  const missing = [...left].flatMap(([item, count]) => Array<string>(count).fill(item));
  return { missing, extra };
}

/** Короткое имя тега LSTag для человека: значение Tooltip или Type, иначе сам тег. */
export function lstagLabel(tag: string): string {
  return /Tooltip="([^"]*)"/i.exec(tag)?.[1] ?? /Type="([^"]*)"/i.exec(tag)?.[1] ?? tag;
}

export function issueDetails(original: string, translation: string): IssueDetail[] {
  if (translation.trim() === '') return [];
  const source = parts(original);
  const target = parts(translation);
  const details: IssueDetail[] = [];
  const placeholders = diff(source.placeholders, target.placeholders);
  if (placeholders.missing.length + placeholders.extra.length > 0) {
    details.push({ code: 'placeholders', ...placeholders });
  }
  const lstag = diff(source.lstagOpen, target.lstagOpen);
  const closing =
    source.lstagClose === target.lstagClose
      ? null
      : { expected: source.lstagClose, actual: target.lstagClose };
  const empty = emptiedLstags(original, translation);
  if (lstag.missing.length + lstag.extra.length > 0 || closing !== null || empty.length > 0) {
    details.push({
      code: 'lstag',
      missing: lstag.missing.map(lstagLabel),
      extra: lstag.extra.map(lstagLabel),
      closing,
      empty: empty.map(lstagLabel),
    });
  }
  if (source.breaks !== target.breaks) {
    details.push({ code: 'breaks', expected: source.breaks, actual: target.breaks });
  }
  const tags = diff(source.tags, target.tags);
  if (tags.missing.length + tags.extra.length > 0) details.push({ code: 'tags', ...tags });
  return details;
}

/** Участки текста с отметкой совпадения поиска (без RegExp: запрос — обычный текст). */
export function splitSearch(text: string, query: string): { value: string; match: boolean }[] {
  if (query === '') return [{ value: text, match: false }];
  const haystack = text.toLowerCase();
  const needle = query.toLowerCase();
  const parts: { value: string; match: boolean }[] = [];
  let from = 0;
  for (;;) {
    const at = haystack.indexOf(needle, from);
    if (at === -1) break;
    if (at > from) parts.push({ value: text.slice(from, at), match: false });
    parts.push({ value: text.slice(at, at + needle.length), match: true });
    from = at + needle.length;
  }
  if (from < text.length) parts.push({ value: text.slice(from), match: false });
  return parts;
}
