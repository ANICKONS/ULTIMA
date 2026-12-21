// Маскирование разметки перед движком и строгое восстановление (architecture.md §5).
// `<LSTag Type="Status" Tooltip="BLINDED">Blinded</LSTag>` → `<g1>Blinded</g1>`: движок видит
// только слова и может переставить метку целиком, атрибуты ему недоступны. Тег без пары
// (иконка `<LSTag …/>`) → `<x1/>`, переносы `<br>` и плейсхолдеры `[1]` / `{0}` — как есть.
// Восстановление идёт только по номерам меток, без угадывания: в 1.x тег оборачивал не то
// слово, а иконки терялись. Исправляется одно: иконка или перенос на краю строки, которые
// движок потерял, возвращаются на тот же край.
import type { MarkupGrammar, MaskedText, UnmaskResult } from './types';

const TOKEN = /(<\/?[A-Za-z][^<>]*>|\[\d+\]|\{\d+(?::[^{}]*)?\})/g;

type TokenKind = 'text' | 'open' | 'close' | 'atom' | 'break' | 'placeholder';

interface Token {
  kind: TokenKind;
  value: string;
  name: string;
}

function classify(value: string): Token {
  if (value.startsWith('[') || value.startsWith('{')) {
    return { kind: 'placeholder', value, name: '' };
  }
  if (/^<\/?\s*br\b/i.test(value)) return { kind: 'break', value, name: 'br' };
  const close = /^<\/\s*([A-Za-z][\w:.-]*)/.exec(value);
  if (close !== null) return { kind: 'close', value, name: (close[1] ?? '').toLowerCase() };
  // `<LSTag …/>` и `<LSTag …/LSTag>` (так пишут некоторые моды) — тег без пары.
  if (/\/\s*>$/.test(value) || /\/[A-Za-z][\w:.-]*\s*>$/.test(value)) {
    return { kind: 'atom', value, name: '' };
  }
  const open = /^<([A-Za-z][\w:.-]*)/.exec(value);
  return { kind: 'open', value, name: (open?.[1] ?? '').toLowerCase() };
}

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let last = 0;
  for (const match of text.matchAll(TOKEN)) {
    if (match.index > last) {
      tokens.push({ kind: 'text', value: text.slice(last, match.index), name: '' });
    }
    tokens.push(classify(match[0]));
    last = match.index + match[0].length;
  }
  if (last < text.length) tokens.push({ kind: 'text', value: text.slice(last), name: '' });
  return tokens;
}

const LETTER = /\p{L}/u;

export function maskTags(text: string): MaskedText {
  const tokens = tokenize(text);
  // Пары по стеку: закрывающий тег парится только с верхним открытым того же имени.
  // Всё, что не сложилось в пару (сломанная вложенность, незакрытый тег), — тег без пары.
  const partner = new Map<number, number>();
  const stack: number[] = [];
  tokens.forEach((token, at) => {
    if (token.kind === 'open') stack.push(at);
    else if (token.kind === 'close') {
      const top = stack.at(-1);
      if (top !== undefined && tokens[top]?.name === token.name) {
        stack.pop();
        partner.set(top, at);
        partner.set(at, top);
      }
    }
  });

  const pairs: { open: string; close: string }[] = [];
  const atoms: string[] = [];
  const breaks: string[] = [];
  const placeholders: string[] = [];
  const pairNumber = new Map<number, number>();
  let hasText = false;
  let out = '';
  tokens.forEach((token, at) => {
    switch (token.kind) {
      case 'text':
        if (LETTER.test(token.value)) hasText = true;
        out += token.value;
        break;
      case 'placeholder':
        placeholders.push(token.value);
        out += token.value;
        break;
      case 'break':
        breaks.push(token.value);
        out += '<br>';
        break;
      case 'open':
      case 'close': {
        const other = partner.get(at);
        if (other === undefined) {
          atoms.push(token.value);
          out += `<x${atoms.length}/>`;
        } else if (token.kind === 'open') {
          pairs.push({ open: token.value, close: tokens[other]?.value ?? '' });
          pairNumber.set(at, pairs.length);
          out += `<g${pairs.length}>`;
        } else {
          out += `</g${pairNumber.get(other) ?? 0}>`;
        }
        break;
      }
      case 'atom':
        atoms.push(token.value);
        out += `<x${atoms.length}/>`;
        break;
    }
  });
  return { text: out, pairs, atoms, breaks, placeholders, hasText };
}

/** Метки после движка: пробелы внутри (`< g1 >`), регистр, `<x1></x1>`, `<br/>`. */
function normalizeMarks(text: string): string {
  return text
    .replace(/<\s*\/\s*x\s*\d+\s*>/gi, '')
    .replace(/<\s*x\s*(\d+)\s*\/?\s*>/gi, '<x$1/>')
    .replace(/<\s*(\/?)\s*g\s*(\d+)\s*>/gi, '<$1g$2>')
    .replace(/<\s*\/?\s*br\s*\/?\s*>/gi, '<br>');
}

const MARK = /<(\/?)g(\d+)>|<x(\d+)\/>|<br>|\[\d+\]|\{\d+(?::[^{}]*)?\}/g;
/** Метка не по форме: `<g 1>`, `< /g1>`, и обозначение из правил подсказки — `<gN>`, `<xN/>`. */
const STRAY_MARK = /<\s*\/?\s*[gx]\s*(?:\d|N\s*\/?\s*>)/i;

const multiset = (items: readonly string[]): string => [...items].sort().join('\u0000');

/** Текст внутри `<gN>…</gN>` без меток (вложенные теги, иконки, переносы). */
function pairText(text: string, n: number): string {
  const start = text.indexOf(`<g${n}>`);
  const end = text.indexOf(`</g${n}>`);
  if (start === -1 || end < start) return '';
  return text.slice(start + `<g${n}>`.length, end).replace(MARK, '');
}

/** Где в исходнике стоит метка: только с краю её можно вернуть, если движок её потерял. */
function edgeOf(source: string, mark: string): 'start' | 'end' | null {
  if (source.trimStart().startsWith(mark)) return 'start';
  if (source.trimEnd().endsWith(mark)) return 'end';
  return null;
}

export function unmaskTags(masked: MaskedText, translated: string): UnmaskResult {
  let text = normalizeMarks(translated).trim();
  let repaired = false;

  // Потерянная иконка с края строки возвращается на тот же край.
  for (let n = 1; n <= masked.atoms.length; n += 1) {
    const mark = `<x${n}/>`;
    if (text.includes(mark)) continue;
    const edge = edgeOf(masked.text, mark);
    if (edge === null) return { ok: false, reason: 'markup' };
    text = edge === 'start' ? `${mark}${text}` : `${text}${mark}`;
    repaired = true;
  }
  // Потерянный перенос в конце строки — туда же.
  const breaksNow = (text.match(/<br>/g) ?? []).length;
  if (breaksNow < masked.breaks.length) {
    const trailing = /(?:<br>\s*)+$/.exec(masked.text.trimEnd())?.[0].match(/<br>/g)?.length ?? 0;
    const missing = masked.breaks.length - breaksNow;
    if (missing > trailing) return { ok: false, reason: 'markup' };
    text = `${text}${'<br>'.repeat(missing)}`;
    repaired = true;
  }

  const opened = new Set<number>();
  const closed = new Set<number>();
  const atoms = new Set<number>();
  const stack: number[] = [];
  const placeholders: string[] = [];
  let breaks = 0;
  for (const match of text.matchAll(MARK)) {
    const whole = match[0];
    const [, slash, pair, atom] = match;
    if (pair !== undefined) {
      const n = Number(pair);
      if (n < 1 || n > masked.pairs.length) return { ok: false, reason: 'markup' };
      if (slash === '') {
        if (opened.has(n)) return { ok: false, reason: 'markup' };
        opened.add(n);
        stack.push(n);
      } else {
        if (closed.has(n) || stack.pop() !== n) return { ok: false, reason: 'markup' };
        closed.add(n);
      }
    } else if (atom !== undefined) {
      const n = Number(atom);
      if (n < 1 || n > masked.atoms.length || atoms.has(n)) return { ok: false, reason: 'markup' };
      atoms.add(n);
    } else if (whole === '<br>') {
      breaks += 1;
    } else {
      placeholders.push(whole);
    }
  }
  if (
    opened.size !== masked.pairs.length ||
    closed.size !== masked.pairs.length ||
    atoms.size !== masked.atoms.length ||
    breaks !== masked.breaks.length ||
    multiset(placeholders) !== multiset(masked.placeholders)
  ) {
    return { ok: false, reason: 'markup' };
  }
  if (STRAY_MARK.test(text.replace(MARK, ''))) return { ok: false, reason: 'markup' };
  // Слово из тега не должно выпасть: модель склеивает «make <g2>Blinded</g2>» в «ослепить»
  // и оставляет `<g2>.</g2>` — игра покажет пустую подсказку, а слово — без тега.
  // Ответ совсем без букв — это «пустой ответ» (проверка сервиса), а не выпавшее слово.
  const answered = LETTER.test(text.replace(MARK, ''));
  for (let n = 1; answered && n <= masked.pairs.length; n += 1) {
    if (LETTER.test(pairText(masked.text, n)) && !LETTER.test(pairText(text, n))) {
      return { ok: false, reason: 'tag-empty' };
    }
  }

  let breakAt = 0;
  const restored = text.replace(
    MARK,
    (
      whole: string,
      slash: string | undefined,
      pair: string | undefined,
      atom: string | undefined,
    ) => {
      if (pair !== undefined) {
        const span = masked.pairs[Number(pair) - 1];
        return slash === '' ? (span?.open ?? '') : (span?.close ?? '');
      }
      if (atom !== undefined) return masked.atoms[Number(atom) - 1] ?? '';
      if (whole === '<br>') {
        const original = masked.breaks[breakAt] ?? '<br>';
        breakAt += 1;
        return original;
      }
      return whole;
    },
  );
  // Пробелы по краям — как в исходнике.
  const lead = /^\s*/.exec(masked.text)?.[0] ?? '';
  const trail = /\s*$/.exec(masked.text)?.[0] ?? '';
  return { ok: true, text: `${lead}${restored}${trail}`, repaired };
}

const normalizeTag = (tag: string): string => tag.replace(/\s+/g, ' ').trim();

/**
 * Готовый перевод — в метки оригинала: тот же тег, что в оригинале, получает его номер (для
 * памяти переводов). Тег, которого в оригинале нет, или лишний повтор — `null`.
 */
export function maskTagsLike(masked: MaskedText, translated: string): string | null {
  const opens = masked.pairs.map((pair) => normalizeTag(pair.open));
  const atoms = masked.atoms.map(normalizeTag);
  const usedPairs = new Set<number>();
  const usedAtoms = new Set<number>();
  const stack: number[] = [];
  let out = '';
  for (const token of tokenize(translated)) {
    switch (token.kind) {
      case 'text':
      case 'placeholder':
        out += token.value;
        break;
      case 'break':
        out += '<br>';
        break;
      case 'open': {
        const at = opens.findIndex(
          (open, index) => !usedPairs.has(index) && open === normalizeTag(token.value),
        );
        if (at === -1) {
          const atom = atoms.findIndex(
            (value, index) => !usedAtoms.has(index) && value === normalizeTag(token.value),
          );
          if (atom === -1) return null;
          usedAtoms.add(atom);
          out += `<x${atom + 1}/>`;
          break;
        }
        usedPairs.add(at);
        stack.push(at);
        out += `<g${at + 1}>`;
        break;
      }
      case 'close': {
        const at = stack.pop();
        if (at === undefined) return null;
        out += `</g${at + 1}>`;
        break;
      }
      case 'atom': {
        const at = atoms.findIndex(
          (value, index) => !usedAtoms.has(index) && value === normalizeTag(token.value),
        );
        if (at === -1) return null;
        usedAtoms.add(at);
        out += `<x${at + 1}/>`;
        break;
      }
    }
  }
  return stack.length === 0 ? out : null;
}

interface Mark {
  /** Тег как в тексте. */
  value: string;
  kind: 'open' | 'close' | 'atom' | 'break';
  /** Позиция в тексте без разметки (плейсхолдеры `[1]` — часть текста). */
  at: number;
  /** Номер пары у `open` и `close`; у остальных `0`. */
  pair: number;
}

/** Текст без разметки и разметка с позициями в нём; пары — как в `maskTags`. */
function layout(text: string): { plain: string; marks: Mark[] } {
  const tokens = tokenize(text);
  const partner = new Map<number, number>();
  const stack: number[] = [];
  tokens.forEach((token, at) => {
    if (token.kind === 'open') stack.push(at);
    else if (token.kind === 'close') {
      const top = stack.at(-1);
      if (top !== undefined && tokens[top]?.name === token.name) {
        stack.pop();
        partner.set(top, at);
        partner.set(at, top);
      }
    }
  });
  let plain = '';
  let pairs = 0;
  const pairOf = new Map<number, number>();
  const marks: Mark[] = [];
  tokens.forEach((token, index) => {
    if (token.kind === 'text' || token.kind === 'placeholder') {
      plain += token.value;
      return;
    }
    const at = plain.length;
    if (token.kind === 'break' || token.kind === 'atom') {
      marks.push({ value: token.value, kind: token.kind, at, pair: 0 });
      return;
    }
    const other = partner.get(index);
    if (other === undefined) {
      marks.push({ value: token.value, kind: 'atom', at, pair: 0 });
    } else if (token.kind === 'open') {
      pairs += 1;
      pairOf.set(index, pairs);
      marks.push({ value: token.value, kind: 'open', at, pair: pairs });
    } else {
      marks.push({ value: token.value, kind: 'close', at, pair: pairOf.get(other) ?? 0 });
    }
  });
  return { plain, marks };
}

const words = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** Единица разметки: пара (открывающий и закрывающий), тег без пары или перенос. */
interface Unit {
  kind: 'pair' | 'atom' | 'break';
  /** Открывающий тег пары или сам тег. */
  value: string;
  marks: Mark[];
}

function unitsOf(marks: readonly Mark[]): Unit[] {
  const units: Unit[] = [];
  const byPair = new Map<number, Unit>();
  for (const mark of marks) {
    if (mark.kind === 'open') {
      const unit: Unit = { kind: 'pair', value: mark.value, marks: [mark] };
      byPair.set(mark.pair, unit);
      units.push(unit);
    } else if (mark.kind === 'close') {
      byPair.get(mark.pair)?.marks.push(mark);
    } else {
      units.push({ kind: mark.kind, value: mark.value, marks: [mark] });
    }
  }
  return units;
}

const tagName = (value: string): string =>
  /^<\/?\s*([A-Za-z][\w:.-]*)/.exec(value)?.[1]?.toLowerCase() ?? '';

/**
 * Пары «единица перевода → единица оригинала». С известным прежним английским — по месту тега
 * в нём: прежний и новый размечены одинаково, поменялись атрибуты или имя тега. Без него —
 * сначала тот же тег, оставшиеся по порядку, только если их столько же и имена те же. Лишняя
 * единица в переводе — `null`.
 */
function matchUnits(own: Unit[], target: Unit[], old: Unit[] | null): Map<Unit, Unit> | null {
  const match = new Map<Unit, Unit>();
  const used = new Set<Unit>();
  const take = (from: Unit, to: Unit | undefined): boolean => {
    if (to === undefined || used.has(to)) return false;
    match.set(from, to);
    used.add(to);
    return true;
  };
  for (const kind of ['pair', 'atom', 'break'] as const) {
    const mine = own.filter((unit) => unit.kind === kind);
    if (mine.length === 0) continue;
    const after = target.filter((unit) => unit.kind === kind);
    if (old !== null) {
      const before = old.filter((unit) => unit.kind === kind);
      if (before.length !== after.length) return null;
      const usedOld = new Set<Unit>();
      for (const unit of mine) {
        const at = before.findIndex(
          (item) => !usedOld.has(item) && normalizeTag(item.value) === normalizeTag(unit.value),
        );
        if (at === -1) return null;
        usedOld.add(before[at] as Unit);
        if (!take(unit, after[at])) return null;
      }
      continue;
    }
    for (const unit of mine) {
      take(
        unit,
        after.find(
          (item) => !used.has(item) && normalizeTag(item.value) === normalizeTag(unit.value),
        ),
      );
    }
    const rest = mine.filter((unit) => !match.has(unit));
    const theirs = after.filter((unit) => !used.has(unit));
    if (rest.length > theirs.length) return null;
    if (rest.length > 0 && rest.length !== theirs.length) return null;
    for (const [index, unit] of rest.entries()) {
      const other = theirs[index];
      if (other === undefined || tagName(other.value) !== tagName(unit.value)) return null;
      take(unit, other);
    }
  }
  return own.every((unit) => match.has(unit)) ? match : null;
}

/** Единственное вхождение `needle` в `text`; нет или несколько — `-1`. */
function onlyIndex(text: string, needle: string): number {
  const first = text.indexOf(needle);
  if (first === -1 || text.indexOf(needle, first + 1) !== -1) return -1;
  return first;
}

const BREAK = /<\s*\/?\s*br\b[^<>]*>/gi;
const edgeBreaks = (text: string, edge: 'start' | 'end'): number => {
  const run =
    edge === 'start'
      ? /^\s*(?:<\s*\/?\s*br\b[^<>]*>\s*)+/i.exec(text)
      : /(?:<\s*\/?\s*br\b[^<>]*>\s*)+$/i.exec(text);
  return run?.[0].match(BREAK)?.length ?? 0;
};

/** Лишние переносы на краю перевода, которых в оригинале на этом краю нет, — убрать. */
function trimEdgeBreaks(source: string, translation: string): string {
  let text = translation;
  for (const edge of ['start', 'end'] as const) {
    let extra = edgeBreaks(text, edge) - edgeBreaks(source, edge);
    while (extra > 0) {
      text =
        edge === 'start'
          ? text.replace(/^\s*<\s*\/?\s*br\b[^<>]*>/i, '')
          : text.replace(/<\s*\/?\s*br\b[^<>]*>\s*$/i, '');
      extra -= 1;
    }
  }
  return text === translation ? text : text.trim();
}

/** Вид единицы разметки: пара по имени тега, тег без пары по имени, перенос. */
const unitKind = (unit: Unit): string =>
  unit.kind === 'break' ? 'break' : `${unit.kind}:${tagName(unit.value)}`;

/**
 * Тег, сломанный выгрузкой XML: `lt;LSTag …>` или `&lt;LSTag …>` вместо `<LSTag …>`. В оригинале
 * таких «lt;» нет — значит, это остаток экранирования, а не текст.
 */
function repairEntities(source: string, translation: string): string {
  if (/lt;|gt;/.test(source)) return translation;
  return translation
    .replace(/&?lt;(?=\/?[A-Za-z][^<>]*>)/g, '<')
    .replace(/(<\/?[A-Za-z][^<>]*?)&?gt;/g, '$1>');
}

/** Буквы — одна «буква»: «(Wyl -3)» и «(Уил -3)», «on Pass» и «в Успех» одного вида. */
const skeleton = (text: string): string => text.replace(/\p{L}+/gu, 'a');
/** Пометка игры: в тексте есть знаки, а не только слова и числа. */
const MARKER = /[^\p{L}\p{N}\s]/u;

export function transferTags(
  source: string,
  input: string,
  previous: string | null,
): string | null {
  const translation = repairEntities(source, input);
  const target = layout(source);
  const own = layout(trimEdgeBreaks(source, translation));
  const old = previous === null ? null : layout(previous);
  if (old !== null && words(old.plain) !== words(target.plain)) return null;
  if (!LETTER.test(target.plain) || words(own.plain) === '') return null;
  const targetUnits = unitsOf(target.marks);
  // Разметки такого вида в оригинале нет вовсе (курсив, перенос посреди фразы) — переводчик
  // добавил её сам: она убирается, слова перевода те же. Кроме LSTag: тег игры с подсказкой
  // переводчик мог поставить нарочно — такой перевод не трогаем.
  const kinds = new Set(targetUnits.map(unitKind));
  const match = matchUnits(
    unitsOf(own.marks).filter(
      (unit) => kinds.has(unitKind(unit)) || tagName(unit.value) === 'lstag',
    ),
    targetUnits,
    old === null ? null : unitsOf(old.marks),
  );
  if (match === null) return null;

  // Метка, добавленная на край, — с тем же пробелом до текста, что в оригинале.
  const added = targetUnits.filter((unit) => ![...match.values()].includes(unit));
  const addedAt = (at: number) => added.some((unit) => unit.marks.some((mark) => mark.at === at));
  const lead = addedAt(0) && !/^\s/.test(own.plain) ? (/^\s*/.exec(target.plain)?.[0] ?? '') : '';
  const trail =
    addedAt(target.plain.length) && !/\s$/.test(own.plain)
      ? (/\s*$/.exec(target.plain)?.[0] ?? '')
      : '';
  const text = `${lead}${own.plain}${trail}`;

  // Где в переводе стоит каждая метка оригинала: на месте своей метки перевода, на краю, там же,
  // где сопоставленная метка с той же позицией, или вокруг единственного вхождения текста пары.
  const placed = new Map<Mark, number>();
  const anchors = new Map<number, number>();
  for (const [mine, theirs] of match) {
    theirs.marks.forEach((mark, index) => {
      const at = mine.marks[index]?.at;
      if (at === undefined) return;
      placed.set(mark, at + lead.length);
      if (!anchors.has(mark.at)) anchors.set(mark.at, at + lead.length);
    });
  }
  // Пометки игры от края до метки («[DC 7] », « ←← on Pass», « (Wyl -3)(Kar +1)», «Ⓓ »: знаки,
  // а не только слова, и пробел у метки) стоят в переводе на том же краю того же вида: те же
  // знаки и числа, слова переведены («(Уил -3)», «в Успех»). Метка встаёт там же, если такое
  // место в переводе одно. Число или слово так не берутся: в «5 из 5» не понять, какое «5».
  const byEdge = (at: number): number | undefined => {
    const spots: number[] = [];
    const head = target.plain.slice(0, at);
    if (/\s$/.test(head) && MARKER.test(head)) {
      const want = skeleton(head);
      for (let p = 1; p < text.length; p += 1) {
        if (/\s/.test(text[p - 1] ?? '') && !/\s/.test(text[p] ?? '')) {
          if (skeleton(text.slice(0, p)) === want) spots.push(p);
        }
      }
      if (spots.length === 1) return spots[0];
    }
    spots.length = 0;
    const tail = target.plain.slice(at);
    if (/^\s/.test(tail) && MARKER.test(tail)) {
      const want = skeleton(tail);
      for (let p = 1; p < text.length; p += 1) {
        if (/\s/.test(text[p] ?? '') && !/\s/.test(text[p - 1] ?? '')) {
          if (skeleton(text.slice(p)) === want) spots.push(p);
        }
      }
      if (spots.length === 1) return spots[0];
    }
    return undefined;
  };
  for (const unit of added) {
    const spots = unit.marks.map((mark) =>
      mark.at === 0
        ? 0
        : mark.at === target.plain.length
          ? text.length
          : (anchors.get(mark.at) ?? byEdge(mark.at)),
    );
    if (spots.every((spot) => spot !== undefined)) {
      unit.marks.forEach((mark, index) => placed.set(mark, spots[index] as number));
      continue;
    }
    const [open, close] = unit.marks;
    if (unit.kind !== 'pair' || open === undefined || close === undefined) return null;
    const inner = target.plain.slice(open.at, close.at);
    const at = /[\p{L}\p{N}]/u.test(inner) ? onlyIndex(text, inner) : -1;
    if (at === -1) return null;
    placed.set(open, at);
    placed.set(close, at + inner.length);
  }

  // Метки на одном месте — в порядке оригинала: так вложенность та же.
  const order = new Map(target.marks.map((mark, index) => [mark, index]));
  const inserts = [...placed].sort(
    ([a, at], [b, bt]) => at - bt || (order.get(a) ?? 0) - (order.get(b) ?? 0),
  );
  let out = '';
  let from = 0;
  for (const [mark, at] of inserts) {
    out += text.slice(from, at) + mark.value;
    from = at;
  }
  out += text.slice(from);
  // Переводчик выделил звёздочками то, что в оригинале курсивом: «*Узнать…*» внутри нового
  // курсива — звёздочки лишние. Одиночная звёздочка оригинала («[DC 10*]») — не выделение.
  if (!/\*[^*]+\*/.test(target.plain)) {
    out = out.replace(/<i>(\s*)\*([^*<>]+)\*(\s*)<\/i>/g, '<i>$1$2$3</i>');
  }
  // Итог проверяется так же строго, как готовый перевод: та же разметка, без «починки».
  const masked = maskTags(source);
  const like = maskTagsLike(masked, out);
  if (like === null) return null;
  const restored = unmaskTags(masked, like);
  return restored.ok && !restored.repaired ? out : null;
}

/** Разметка из XML-подобных тегов: BG3 (LSTag, b, i, font, br). MSC добавит свою. */
export const tagGrammar: MarkupGrammar = {
  mask: maskTags,
  unmask: unmaskTags,
  maskLike: maskTagsLike,
  transfer: transferTags,
};
