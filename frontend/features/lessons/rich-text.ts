// Разметка реплик Искры: `**так**` — важное (жирным и цветом обучения, без фанатизма),
// `[[Кнопка]]` — название кнопки, как маленькая кнопка в строке (видно, что искать на экране),
// `{iskra}` — значок кнопки уроков в заголовке окна, перевод строки — новый абзац (длинная
// реплика читается кусками). Печать идёт по видимым символам: значок и абзац — по символу.
// Показывает разметку RichText.tsx.

export type RichPart =
  | { kind: 'text'; text: string; strong: boolean }
  | { kind: 'button'; text: string }
  | { kind: 'iskra' }
  | { kind: 'break' };

const TOKEN = /(\*\*[^*]+\*\*|\[\[[^\]]+\]\]|\{iskra\}|\n)/;

export function parseRich(text: string): RichPart[] {
  const parts: RichPart[] = [];
  for (const piece of text.split(TOKEN)) {
    if (piece === '') continue;
    if (piece === '{iskra}') parts.push({ kind: 'iskra' });
    else if (piece === '\n') parts.push({ kind: 'break' });
    else if (piece.length > 4 && piece.startsWith('**') && piece.endsWith('**')) {
      parts.push({ kind: 'text', text: piece.slice(2, -2), strong: true });
    } else if (piece.length > 4 && piece.startsWith('[[') && piece.endsWith(']]')) {
      parts.push({ kind: 'button', text: piece.slice(2, -2) });
    } else parts.push({ kind: 'text', text: piece, strong: false });
  }
  return parts;
}

const lengthOf = (part: RichPart): number =>
  part.kind === 'iskra' || part.kind === 'break' ? 1 : part.text.length;

/** Видимых символов в реплике: столько печатает `useTyping`. */
export const richLength = (text: string): number =>
  parseRich(text).reduce((sum, part) => sum + lengthOf(part), 0);

/** Реплика без разметки — для экранного диктора: значок назван словами, кнопка — в кавычках. */
export const richPlain = (text: string, iskra: string): string =>
  parseRich(text)
    .map((part) =>
      part.kind === 'iskra'
        ? `«${iskra}»`
        : part.kind === 'break'
          ? ' '
          : part.kind === 'button'
            ? `«${part.text}»`
            : part.text,
    )
    .join('');
