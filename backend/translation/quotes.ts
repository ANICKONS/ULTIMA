// Кавычки, которых нет в оригинале. Модели часто берут в «…» термин внутри тега игры
// (`<g1>«Дальнего удара»</g1>` вместо `<g1>Дальнего удара</g1>`), тег целиком или весь
// ответ. В игре таких кавычек нет: перевод возвращается к виду оригинала.
// Работает с маскированным текстом (`<gN>…</gN>`), до восстановления разметки.

const PAIRS: readonly (readonly [string, string])[] = [
  ['«', '»'],
  ['"', '"'],
  ['“', '”'],
  ['„', '“'],
  ['„', '”'],
  ['‘', '’'],
  ["'", "'"],
];
const QUOTES = '«»"“”„‘’\'';
const QUOTE_CLASS = `[${QUOTES}]`;
const startsQuoted = (text: string): boolean => new RegExp(`^\\s*${QUOTE_CLASS}`).test(text);
const isPair = (open: string, close: string): boolean =>
  PAIRS.some(([left, right]) => left === open && right === close);

/** Текст в одной паре кавычек без других кавычек внутри → без них; иначе `null`. */
function unwrap(text: string): string | null {
  const start = text.length - text.trimStart().length;
  const end = text.trimEnd().length;
  const core = text.slice(start, end);
  if (core.length < 3) return null;
  const open = core.charAt(0);
  const close = core.charAt(core.length - 1);
  if (!isPair(open, close)) return null;
  const inner = core.slice(1, -1);
  if (inner.trim() === '' || [...inner].some((char) => QUOTES.includes(char))) return null;
  return text.slice(0, start) + inner + text.slice(end);
}

/** Убрать кавычки, которые перевод добавил: внутри меток, вокруг меток и вокруг всего текста. */
export function dropAddedQuotes(source: string, translation: string): string {
  const spans = new Map<string, string>();
  for (const match of source.matchAll(/<g(\d+)>([\s\S]*?)<\/g\1>/g)) {
    spans.set(match[1] ?? '', match[2] ?? '');
  }

  // `<g1>«Дальнего удара»</g1>`: в оригинале метка без кавычек.
  let result = translation.replace(
    /<g(\d+)>([\s\S]*?)<\/g\1>/g,
    (all, id: string, inner: string) => {
      const original = spans.get(id);
      if (original === undefined || startsQuoted(original)) return all;
      const bare = unwrap(inner);
      return bare === null ? all : `<g${id}>${bare}</g${id}>`;
    },
  );

  // `«<g1>Дальнего удара</g1>»`: в оригинале перед меткой кавычки нет.
  result = result.replace(
    new RegExp(`(${QUOTE_CLASS})(<g(\\d+)>[\\s\\S]*?</g\\3>)(${QUOTE_CLASS})`, 'g'),
    (all, open: string, span: string, id: string, close: string) => {
      if (!isPair(open, close)) return all;
      if (new RegExp(`${QUOTE_CLASS}<g${id}>`).test(source)) return all;
      return span;
    },
  );

  // Весь ответ в кавычках, а оригинал — нет.
  if (!startsQuoted(source)) result = unwrap(result) ?? result;
  return result;
}
