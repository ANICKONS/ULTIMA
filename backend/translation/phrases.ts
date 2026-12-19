// Устойчивые выражения из текстов игры (английский → перевод игры): «falling damage» → «урону от
// падения», «armour class» → «класс брони». Это не имена (их даёт словарь игры), а сочетания,
// которые игра переводит одинаково. Без них модель ошибается на коротких строках:
// «Fall Damage Vulnerability» → «Уязвимость к урону осенью» (Hy-MT3 7B, декабрь 2026).
//
// Как ищутся (по текстам описаний игры, без модели):
// - в английском — сочетания из 2–3 слов по основам («falling damage» и «fall damage» — одно),
//   только слова со смыслом, хотя бы в MIN_TEXTS текстах, из них MIN_INDEPENDENT непохожих;
// - в переводах этих текстов — сочетание из 1–4 слов по основам, которое есть почти во всех них
//   (COVERAGE) и редко без английского (DICE — доля общих текстов);
// - один перевод у несвязанных выражений — совпадение по шаблону, не перевод: отбрасывается;
// - перевод — самая частая форма в текстах игры (посреди фразы — как написано): модель её
//   склоняет сама.
// Проба на словаре BG3 (10 685 текстов, декабрь 2026): ≈ 110 выражений за 0,4 с.

export interface Phrase {
  /** Основы английских слов через пробел: ключ поиска в строке. */
  key: string;
  /** Как выражение чаще пишется в английском тексте игры. */
  source: string;
  /** Перевод в самой частой форме из текстов игры. */
  target: string;
  /** В скольких текстах игры встречается. */
  texts: number;
  /** Насколько перевод связан с выражением: доля общих текстов (Dice). */
  dice: number;
}

const MIN_TEXTS = 4;
/**
 * Текстов, непохожих друг на друга: у предметов одного торговца или форм друида описания почти
 * одинаковые, и в них совпадает всё со всем («thisobald's special» → «теперь он может
 * использовать»). Похожие — общих основ слов больше SAME_TEXT.
 */
const MIN_INDEPENDENT = 4;
const SAME_TEXT = 0.5;
const COVERAGE = 0.75;
const DICE = 0.8;
/** Кандидатов перевода на выражение, для которых считается, как часто они встречаются вообще. */
const CANDIDATES = 6;
/** Перевод почти так же хорош, но длиннее (берёт всё выражение, а не его часть). */
const LONGER_WITHIN = 0.08;
/**
 * Перевод короче выражения — одним длинным словом («carrying capacity» → «грузоподъемность»);
 * короткое слово — обрывок («dim light» → «тусклый», «sorcery point» → «чар»).
 */
const MIN_SINGLE_WORD = 8;

export const EN_STOP = new Set(
  'a an the of to in on at by for with from and or nor as is are was were be been being it its this that these those you your yours yourself they their them he his him she her we our us i my me can cannot could may might will would shall should has have had do does did not no if when while until per each any all also more less than then there here which who whom what where up down out into onto over under once again very so such only just both either neither one two three deal deals dealt take takes taking taken must gain gains make makes made spend spends increase increases reduce reduces become becomes still every within against without get gets give gives use uses using instead even another other next time times'.split(
    ' ',
  ),
);
const RU_STOP = new Set(
  'и или а но не ни в во на к ко от с со по за для из до при о об про у над под перед через без что это вы ваш ваша ваше ваши вас вам вами он она оно они его ее их ему ей им ими же ли бы как так также то тот та те этот эта эти который которая которые когда если еще уже все всех всем весь вся свой своя свое свои себя себе'.split(
    ' ',
  ),
);

export const PHRASE_WORD = /\p{L}+(?:['’-]\p{L}+)*/gu;

/** Текст без разметки, куски между знаками, тегами и значениями — отдельно. */
function chunks(text: string): string[] {
  return text
    .replace(/<LSTag\b[^>]*>([\s\S]*?)<\/LSTag\s*>/gi, '|$1|')
    .replace(/<[^<>]*>/g, '|')
    .replace(/\[\d+\]|\{\d+(?::[^{}]*)?\}/g, '|')
    .split(/[|.,;:!?()«»"“”„—–…\n]+/);
}

/** Основа английского слова: без окончаний -s, -es, -ies, -ing, -ed и конечной -e. */
export function englishStem(word: string): string {
  let w = word.toLowerCase().replace(/['’]s$/, '');
  if (w.length <= 3) return w;
  if (w.endsWith('ies') && w.length > 4) w = `${w.slice(0, -3)}y`;
  else if (/(ss|us|is)$/.test(w)) {
    // class, status, basis — не множественное число
  } else if (/(sh|ch|x|z)es$/.test(w)) w = w.slice(0, -2);
  else if (w.endsWith('s')) w = w.slice(0, -1);
  if (w.endsWith('ing') && w.length > 5) {
    w = w.slice(0, -3);
    if (/([bdfgmnprt])\1$/.test(w)) w = w.slice(0, -1);
  } else if (w.endsWith('ed') && w.length > 4) {
    w = w.slice(0, -2);
    if (/([bdfgmnprt])\1$/.test(w)) w = w.slice(0, -1);
  }
  if (w.endsWith('e') && w.length > 3) w = w.slice(0, -1);
  return w;
}

/** Окончания русских слов, длинные первыми: «урону», «урона» → «урон», «очки», «очков» → «очк». */
const RU_ENDINGS = [
  'иями',
  'ями',
  'ами',
  'его',
  'ого',
  'ему',
  'ому',
  'ыми',
  'ими',
  'ией',
  'ием',
  'иях',
  'иям',
  'ах',
  'ях',
  'ов',
  'ев',
  'ей',
  'ой',
  'ий',
  'ый',
  'ая',
  'яя',
  'ое',
  'ее',
  'ые',
  'ие',
  'ую',
  'юю',
  'ым',
  'им',
  'ом',
  'ем',
  'ам',
  'ям',
  'ия',
  'ии',
  'ию',
  'а',
  'я',
  'о',
  'е',
  'у',
  'ю',
  'ы',
  'и',
  'ь',
  'й',
];

/** Основа русского слова: без окончания, не короче трёх букв. */
export function russianStem(word: string): string {
  const w = word.toLowerCase().replace(/ё/g, 'е');
  for (const ending of RU_ENDINGS) {
    if (w.endsWith(ending) && w.length - ending.length >= 3) return w.slice(0, -ending.length);
  }
  return w;
}

interface Token {
  word: string;
  stem: string;
}

interface Gram {
  key: string;
  surface: string;
  /** Сочетание в начале куска (предложения): заглавная там ничего не значит. */
  initial: boolean;
}

function tokens(chunk: string, stem: (word: string) => string): Token[] {
  return [...chunk.matchAll(PHRASE_WORD)].map((match) => ({
    word: match[0],
    stem: stem(match[0]),
  }));
}

const lowerFirst = (text: string): string =>
  /^\p{Lu}\p{Ll}/u.test(text) ? `${text.charAt(0).toLowerCase()}${text.slice(1)}` : text;

/** Английские сочетания 2–3 слов: только слова со смыслом («deals an additional» — не выражение). */
function englishGrams(list: Token[]): Gram[] {
  const out: Gram[] = [];
  for (let at = 0; at < list.length; at += 1) {
    for (let size = 2; size <= 3 && at + size <= list.length; size += 1) {
      const span = list.slice(at, at + size);
      if (span.some((token) => EN_STOP.has(token.word.toLowerCase()) || token.word.length < 3))
        continue;
      out.push({
        key: span.map((token) => token.stem).join(' '),
        surface: span.map((token) => token.word).join(' '),
        initial: at === 0,
      });
    }
  }
  return out;
}

/** Русские сочетания 1–4 слов: без служебных слов по краям. */
function russianGrams(list: Token[]): Gram[] {
  const out: Gram[] = [];
  for (let at = 0; at < list.length; at += 1) {
    for (let size = 1; size <= 4 && at + size <= list.length; size += 1) {
      const span = list.slice(at, at + size);
      const first = span[0];
      const last = span.at(-1);
      if (first === undefined || last === undefined) continue;
      if (RU_STOP.has(first.word.toLowerCase()) || RU_STOP.has(last.word.toLowerCase())) continue;
      if (first.word.length < 3) continue;
      out.push({
        key: span.map((token) => token.stem).join(' '),
        surface: span.map((token) => token.word).join(' '),
        initial: at === 0,
      });
    }
  }
  return out;
}

const increment = <K>(map: Map<K, number>, key: K) => map.set(key, (map.get(key) ?? 0) + 1);

/**
 * Насколько слово похоже на начальную форму (меньше — ближе). Hy-MT3 переписывает данную
 * форму как есть: «урону огнем» в подсказке дало «Наносит дополнительный урону огнем»
 * (декабрь 2026), поэтому из форм выражения в текстах игры берётся самая «именительная»:
 * «урон», «тяжелая броня», «испытание», а не «урону», «тяжелой броней».
 */
function caseDistance(word: string, variants: ReadonlySet<string>): number {
  const w = word.toLowerCase();
  const has = (ending: RegExp) => [...variants].some((variant) => ending.test(variant));
  // Род по другим формам того же слова: «атакой» — женский («атака», а «атак» — мн. ч.),
  // «уроном», «бросков» — мужской («урон», а «урона» — род. п.).
  const feminine = has(/[ое]й$/) && has(/[ая]$/) && !has(/(ый|ий|ая|яя)$/);
  const masculine = !feminine && has(/(ом|ем|ов|ев)$/);
  if (/[аеиоуыя]ний$|ций$|ствий$/.test(w)) return 2;
  if (/(ый|ий|ая|яя)$/.test(w)) return 0;
  if (feminine && /[ая]$/.test(w)) return 0;
  if (feminine && /[^аеёиоуыэюяьй]$/.test(w)) return 1.5;
  if (masculine && /[аяе]$/.test(w)) return 1.5;
  if (/(ие|ое|ее)$/.test(w)) return 0.3;
  if (/(ой)$/.test(w)) return 0.7;
  if (/(ого|его|ому|ему|ую|юю|ым|им|ых|их|ом|ем|ей|ам|ям|ах|ях|ами|ями|ов|ев)$/.test(w)) return 2;
  if (/[ую]$/.test(w)) return 2;
  if (/[ыи]$/.test(w)) return 1.2;
  if (/[ая]$/.test(w)) return 0.5;
  if (/[ое]$/.test(w)) return 0.6;
  return 0;
}

const mostFrequent = (counts: Map<string, number>): string | undefined =>
  [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0];

/** Каждый ключ — по разу на текст, с первой встреченной формой. */
function gramsOf(text: string, grams: (list: Token[]) => Gram[], stem: (w: string) => string) {
  const out = new Map<string, Gram>();
  for (const chunk of chunks(text)) {
    for (const gram of grams(tokens(chunk, stem))) if (!out.has(gram.key)) out.set(gram.key, gram);
  }
  return out;
}

/**
 * Выражения из пар «английский текст → перевод игры». `known` — основы имён, которые уже есть в
 * словаре: их выражениями не дублируем.
 */
export function minePhrases(
  texts: readonly (readonly [string, string])[],
  known: ReadonlySet<string> = new Set(),
): Phrase[] {
  const russian: Map<string, Gram>[] = [];
  const bags: Set<string>[] = [];
  const textsOf = new Map<string, number[]>();
  const sources = new Map<string, Map<string, number>>();
  texts.forEach(([source, target], index) => {
    russian.push(gramsOf(target, russianGrams, russianStem));
    bags.push(new Set([...source.matchAll(PHRASE_WORD)].map((match) => englishStem(match[0]))));
    for (const [key, gram] of gramsOf(source, englishGrams, englishStem)) {
      const list = textsOf.get(key);
      if (list === undefined) textsOf.set(key, [index]);
      else list.push(index);
      const forms = sources.get(key) ?? new Map<string, number>();
      increment(forms, gram.surface.toLowerCase());
      sources.set(key, forms);
    }
  });

  /** Есть ли среди текстов MIN_INDEPENDENT непохожих друг на друга. */
  const independent = (list: readonly number[]): boolean => {
    const picked: Set<string>[] = [];
    for (const index of list) {
      const bag = bags[index];
      if (bag === undefined) continue;
      const similar = picked.some((other) => {
        let shared = 0;
        for (const word of bag) if (other.has(word)) shared += 1;
        return shared / (bag.size + other.size - shared) > SAME_TEXT;
      });
      if (!similar) picked.push(bag);
      if (picked.length >= MIN_INDEPENDENT) return true;
    }
    return false;
  };

  // Пара слов почти всегда внутри одной и той же тройки — у неё нет своего перевода («ability
  // modifier» почти только в «spellcasting ability modifier»).
  const inside = new Map<string, number>();
  for (const [key, list] of textsOf) {
    const stems = key.split(' ');
    if (stems.length !== 3) continue;
    for (const part of [stems.slice(0, 2).join(' '), stems.slice(1).join(' ')]) {
      inside.set(part, Math.max(inside.get(part) ?? 0, list.length));
    }
  }

  // Кандидаты перевода: русские сочетания, которые есть почти во всех текстах выражения.
  const candidates = new Map<string, { key: string; count: number }[]>();
  const wanted = new Set<string>();
  for (const [key, list] of textsOf) {
    if (list.length < MIN_TEXTS || known.has(key)) continue;
    if ((inside.get(key) ?? 0) >= list.length * COVERAGE || !independent(list)) continue;
    const counts = new Map<string, number>();
    for (const index of list) for (const ru of russian[index]?.keys() ?? []) increment(counts, ru);
    const top = [...counts]
      .filter(([, count]) => count / list.length >= COVERAGE)
      .sort((a, b) => b[1] - a[1] || b[0].split(' ').length - a[0].split(' ').length)
      .slice(0, CANDIDATES)
      .map(([ru, count]) => ({ key: ru, count }));
    if (top.length === 0) continue;
    candidates.set(key, top);
    for (const item of top) wanted.add(item.key);
  }
  // Как часто кандидаты встречаются вообще: «урон» есть в тысячах текстов, «урон от падения» —
  // почти только там, где «falling damage».
  const anywhere = new Map<string, number>();
  for (const ru of russian) {
    for (const key of ru.keys()) if (wanted.has(key)) increment(anywhere, key);
  }

  const phrases: Phrase[] = [];
  for (const [key, top] of candidates) {
    const list = textsOf.get(key) ?? [];
    const words = key.split(' ').length;
    const scored = top
      .map((item) => ({
        ...item,
        dice: (2 * item.count) / (list.length + (anywhere.get(item.key) ?? item.count)),
        words: item.key.split(' ').length,
      }))
      .filter((item) => item.dice >= DICE);
    const best = Math.max(0, ...scored.map((item) => item.dice));
    const chosen = scored
      .filter((item) => item.dice >= best - LONGER_WITHIN)
      .sort((a, b) => b.words - a.words || b.dice - a.dice)[0];
    // Перевод длиннее выражения больше чем на слово — захвачены соседние слова фразы.
    if (chosen === undefined || chosen.words > words + 1) continue;
    // Форма — ближе всех к начальной, из равных — самая частая; посреди фразы — как написано,
    // в начале предложения — со строчной.
    const forms = new Map<string, number>();
    for (const index of list) {
      const gram = russian[index]?.get(chosen.key);
      if (gram !== undefined)
        increment(forms, gram.initial ? lowerFirst(gram.surface) : gram.surface);
    }
    // Формы каждого слова выражения — по всем найденным формам.
    const variants: Set<string>[] = [];
    for (const form of forms.keys()) {
      [...form.matchAll(PHRASE_WORD)].forEach((match, at) => {
        (variants[at] ??= new Set()).add(match[0].toLowerCase());
      });
    }
    const distance = (form: string) =>
      [...form.matchAll(PHRASE_WORD)].reduce(
        (sum, match, at) => sum + caseDistance(match[0], variants[at] ?? new Set()),
        0,
      );
    const target = [...forms].sort(
      (a, b) => distance(a[0]) - distance(b[0]) || b[1] - a[1] || a[0].localeCompare(b[0]),
    )[0]?.[0];
    const source = mostFrequent(sources.get(key) ?? new Map());
    if (target === undefined || source === undefined) continue;
    if (chosen.words < words && (chosen.words > 1 || target.length < MIN_SINGLE_WORD)) continue;
    phrases.push({ key, source, target, texts: list.length, dice: chosen.dice });
  }

  // Один перевод у разных выражений, не вложенных друг в друга, — совпадение по шаблонному
  // тексту («every two druid levels» и «starting health» → «повышается каждые два уровня»).
  const byTarget = new Map<string, Phrase[]>();
  for (const phrase of phrases) {
    const group = byTarget.get(phrase.target) ?? [];
    group.push(phrase);
    byTarget.set(phrase.target, group);
  }
  const ambiguous = new Set<Phrase>();
  for (const group of byTarget.values()) {
    for (const a of group) {
      if (group.some((b) => b !== a && !a.key.includes(b.key) && !b.key.includes(a.key))) {
        ambiguous.add(a);
      }
    }
  }
  // Длинное сочетание с тем же переводом, что у его части, лишнее: часть найдётся и в нём.
  return phrases
    .filter(
      (phrase) =>
        !ambiguous.has(phrase) &&
        !phrases.some(
          (other) =>
            other !== phrase &&
            other.target === phrase.target &&
            other.key.length < phrase.key.length &&
            phrase.key.includes(other.key),
        ),
    )
    .sort((a, b) => b.texts - a.texts || a.key.localeCompare(b.key));
}
