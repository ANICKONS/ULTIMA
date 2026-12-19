/**
 * Маскирует секреты перед записью в лог: токены OAuth, ключи API, пароли,
 * токены GitHub. Лог может уйти в отчёт об ошибке, поэтому секретов в нём быть не должно.
 */

const MASK = '[redacted]';
const MAX_DEPTH = 5;

const PATTERNS: readonly (readonly [RegExp, string])[] = [
  // Заголовок Authorization: схема остаётся, значение маскируется.
  [/\b((?:Bearer|Basic)\s+)[\w.~+/=-]+/gi, `$1${MASK}`],
  [
    /((?:access_token|refresh_token|id_token|client_secret|password|api[_-]?key)"?\s*[:=]\s*"?)[^"&\s,}]+/gi,
    `$1${MASK}`,
  ],
  [/\b(gh[pousr]_)[A-Za-z0-9]{20,}/g, `$1${MASK}`],
  [/\b(github_pat_)\w{20,}/g, `$1${MASK}`],
  // Ключи облачных моделей: OpenAI, DeepSeek и большинство посредников (`sk-…`), Google (`AIza…`).
  [/\b(sk-)[\w-]{16,}/g, `$1${MASK}`],
  [/\b(AIza)[\w-]{30,}/g, `$1${MASK}`],
];

export function redactText(text: string): string {
  let result = text;
  for (const [pattern, replacement] of PATTERNS) {
    result = result.replace(pattern, replacement);
  }
  return result;
}

export function redactValue(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return redactText(value);
  if (depth >= MAX_DEPTH || value === null || typeof value !== 'object') return value;

  if (value instanceof Error) {
    const copy = new Error(redactText(value.message), { cause: value.cause });
    copy.name = value.name;
    copy.stack = value.stack === undefined ? undefined : redactText(value.stack);
    return copy;
  }
  if (Array.isArray(value)) return value.map((item: unknown) => redactValue(item, depth + 1));

  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return value;

  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, redactValue(item, depth + 1)]),
  );
}
