// Разница двух текстов по словам для «было → стало»: общие начало и конец отрезаются, середина
// сравнивается наибольшей общей подпоследовательностью. Тег игры (`<LSTag …>`), плейсхолдер
// (`[1]`) и слово — по одному токену, поэтому правка внутри тега видна целиком.

export interface DiffPart {
  text: string;
  /** `same` — есть в обоих; `removed` — только в «было»; `added` — только в «стало». */
  op: 'same' | 'removed' | 'added';
}

export interface WordDiff {
  before: DiffPart[];
  after: DiffPart[];
}

const TOKEN = /<[^<>]*>|\[\d+\]|\{\d+\}|[\p{L}\p{N}_'’-]+|\s+|[^\s]/gu;
/** Больше клеток таблицы — середина целиком «удалено → добавлено» (длинные абзацы). */
const MAX_CELLS = 400_000;

const tokens = (text: string): string[] => text.match(TOKEN) ?? [];

function push(parts: DiffPart[], text: string, op: DiffPart['op']): void {
  if (text === '') return;
  const last = parts.at(-1);
  if (last?.op === op) last.text += text;
  else parts.push({ text, op });
}

export function diffWords(beforeText: string, afterText: string): WordDiff {
  const a = tokens(beforeText);
  const b = tokens(afterText);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1;
    endB -= 1;
  }
  const before: DiffPart[] = [];
  const after: DiffPart[] = [];
  const head = a.slice(0, start).join('');
  push(before, head, 'same');
  push(after, head, 'same');

  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  if (midA.length * midB.length > MAX_CELLS) {
    push(before, midA.join(''), 'removed');
    push(after, midB.join(''), 'added');
  } else {
    // Таблица длин общей подпоследовательности с конца: lcs[i][j] для midA[i:], midB[j:].
    const width = midB.length + 1;
    const lcs = new Uint32Array((midA.length + 1) * width);
    for (let i = midA.length - 1; i >= 0; i -= 1) {
      for (let j = midB.length - 1; j >= 0; j -= 1) {
        lcs[i * width + j] =
          midA[i] === midB[j]
            ? (lcs[(i + 1) * width + j + 1] ?? 0) + 1
            : Math.max(lcs[(i + 1) * width + j] ?? 0, lcs[i * width + j + 1] ?? 0);
      }
    }
    let i = 0;
    let j = 0;
    while (i < midA.length && j < midB.length) {
      if (midA[i] === midB[j]) {
        push(before, midA[i] ?? '', 'same');
        push(after, midB[j] ?? '', 'same');
        i += 1;
        j += 1;
      } else if ((lcs[(i + 1) * width + j] ?? 0) >= (lcs[i * width + j + 1] ?? 0)) {
        push(before, midA[i] ?? '', 'removed');
        i += 1;
      } else {
        push(after, midB[j] ?? '', 'added');
        j += 1;
      }
    }
    for (; i < midA.length; i += 1) push(before, midA[i] ?? '', 'removed');
    for (; j < midB.length; j += 1) push(after, midB[j] ?? '', 'added');
  }

  const tail = a.slice(endA).join('');
  push(before, tail, 'same');
  push(after, tail, 'same');
  return { before, after };
}
