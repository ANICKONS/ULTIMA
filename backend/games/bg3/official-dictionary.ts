// Официальный словарь BG3 из файлов игры на этом компьютере. Папка игры только читается:
// Divine распаковывает нужные файлы во временную папку операции.
//
// Откуда что (Patch 8, декабрь 2026):
// - `Data/Localization/English.pak` → `english.loca` и `Data/Localization/Russian/Russian.pak`
//   → `russian.loca`: тексты игры с одинаковыми contentuid (218 тыс. пар);
// - `Shared.pak`, `Gustav.pak`, `GustavX.pak` → Stats (`Spell_*.txt`, `Status_*.txt`,
//   `Passive.txt`, `Interrupt.txt`: `data "DisplayName" "h…;1"`) и описания классов, черт,
//   умений и ресурсов (`DisplayName` в lsx). По этим ссылкам пары текстов становятся именами
//   терминов: ≈ 4 900 имён;
// - слова внутри `<LSTag Tooltip="…">` в парах текстов: та же подсказка в русском тексте даёт
//   перевод слова (≈ 900 ключей), в начальной форме (`LongRest`: «long rest» → «долгий
//   отдых», а не самое частое «долгого отдыха») — см. `baseForm`.
import { createHash } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import {
  OFFICIAL_DICTIONARY_VERSION,
  type OfficialDictionary,
  type OfficialName,
  type TermKind,
} from '@shared/dictionary';
import { AppError, throwIfAborted } from '../../core/errors';
import type { TaggedSpan } from '../../translation/glossary';
import type { OfficialDictionarySource } from '../contract';
import { createDivine } from './divine';
import { larianFolder, SOURCE_LANGUAGE_FOLDER } from './languages';
import { parseLocaXml, type LocaEntry } from './loca-xml';
import { DIVINE } from './tools';

/** Паки с данными игры: Stats и описания. Порядок как в игре: поздний дополняет ранний. */
const DATA_PAKS = ['Shared.pak', 'Gustav.pak', 'GustavX.pak'];
const DATA_EXPRESSION =
  '(?i)^Public/[^/]+/(Stats/Generated/Data/[^/]+\\.txt|ClassDescriptions/[^/]+\\.lsx|Feats/[^/]+\\.lsx|Progressions/ProgressionDescriptions\\.lsx|ActionResourceDefinitions/[^/]+\\.lsx|TooltipExtras/[^/]+\\.lsx)$';

const STATS_KINDS: Readonly<Record<string, TermKind>> = {
  SpellData: 'spell',
  StatusData: 'status',
  PassiveData: 'passive',
  InterruptData: 'interrupt',
};
const LSX_KINDS: Readonly<Record<string, TermKind>> = {
  ClassDescriptions: 'class',
  Feats: 'feat',
  Progressions: 'feature',
  ActionResourceDefinitions: 'resource',
};

/** Языки, для которых сборка проверена на настоящей игре. */
export const OFFICIAL_LANGUAGES = ['ru'] as const;

const MAX_NAME_LENGTH = 50;
/** Ссылка на текст локализации: `data "Description" "h…;1"` в Stats, `handle="h…"` в lsx. */
const STATS_TEXT = /^data "\w+" "(h[0-9a-g]+);\d+"/gm;
const LSX_TEXT = /type="TranslatedString"\s+handle="(h[0-9a-g]+)"/g;
const LSTAG = /<LSTag\b([^>]*)>([^<]*)<\/LSTag\s*>/gi;
const TOOLTIP = /\bTooltip\s*=\s*"([^"]*)"/i;
const WORD = /\p{L}[\p{L}\p{M}'’-]*/gu;
const FIRST_WORD = /\p{L}[\p{L}\p{M}'’-]*/u;

/** Слова внутри `<LSTag Tooltip="…">…</LSTag>`: ключ — Tooltip. */
export function bg3TaggedSpans(text: string): TaggedSpan[] {
  const spans: TaggedSpan[] = [];
  for (const match of text.matchAll(LSTAG)) {
    const key = TOOLTIP.exec(match[1] ?? '')?.[1];
    if (key !== undefined && key !== '') spans.push({ key, text: match[2] ?? '' });
  }
  return spans;
}

export function officialFiles(gamePath: string, language: string) {
  const folder = larianFolder(language);
  const localization = join(gamePath, 'Data', 'Localization');
  return {
    folder,
    source: join(localization, `${SOURCE_LANGUAGE_FOLDER}.pak`),
    target: join(localization, folder, `${folder}.pak`),
    data: DATA_PAKS.map((name) => join(gamePath, 'Data', name)),
  };
}

async function exists(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

async function walk(dir: string): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const nested = await Promise.all(
    entries.map((entry) =>
      entry.isDirectory() ? walk(join(dir, entry.name)) : Promise.resolve([join(dir, entry.name)]),
    ),
  );
  return nested.flat();
}

/** Тексты по contentuid: при повторе — с большей версией. */
function byUid(entries: readonly LocaEntry[]): Map<string, string> {
  const texts = new Map<string, { version: number; text: string }>();
  for (const entry of entries) {
    const version = Number(entry.version) || 0;
    const previous = texts.get(entry.uid);
    if (previous === undefined || version >= previous.version) {
      texts.set(entry.uid, { version, text: entry.text });
    }
  }
  return new Map([...texts].map(([uid, item]) => [uid, item.text]));
}

/** Ссылки на имена в Stats: `new entry` → `type "SpellData"` → `data "DisplayName" "h…;1"`. */
function statsHandles(text: string, handles: Map<string, Set<TermKind>>): void {
  let kind: TermKind | null = null;
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('new entry ')) {
      kind = null;
      continue;
    }
    const type = /^type "([^"]+)"/.exec(line);
    if (type !== null) {
      kind = STATS_KINDS[type[1] ?? ''] ?? null;
      continue;
    }
    const name = /^data "DisplayName" "([^";]+)/.exec(line);
    if (name !== null && kind !== null) {
      const set = handles.get(name[1] ?? '') ?? new Set<TermKind>();
      set.add(kind);
      handles.set(name[1] ?? '', set);
    }
  }
}

function lsxHandles(folder: string, text: string, handles: Map<string, Set<TermKind>>): void {
  const kind = LSX_KINDS[folder];
  if (kind === undefined) return;
  for (const match of text.matchAll(
    /id="DisplayName"\s+type="TranslatedString"\s+handle="([^"]+)"/g,
  )) {
    const set = handles.get(match[1] ?? '') ?? new Set<TermKind>();
    set.add(kind);
    handles.set(match[1] ?? '', set);
  }
}

const usable = (text: string): boolean =>
  text !== '' && text.length <= MAX_NAME_LENGTH && !/[<>[\]%{}_]/.test(text) && /\p{L}/u.test(text);

/**
 * Как официальный перевод пишет слово в середине предложения: со строчной или с заглавной.
 * Считается по всем текстам: слово после буквы или запятой — середина предложения.
 */
function midSentenceCase(texts: Iterable<string>): Map<string, { lower: number; upper: number }> {
  const counts = new Map<string, { lower: number; upper: number }>();
  for (const raw of texts) {
    const text = raw.replace(/<[^<>]*>/g, ' ');
    for (const match of text.matchAll(WORD)) {
      let index = match.index - 1;
      while (index >= 0 && /\s/.test(text.charAt(index))) index -= 1;
      const before = text.charAt(index);
      if (index < 0 || !(/\p{L}/u.test(before) || before === ',')) continue;
      const word = match[0];
      const key = word.toLowerCase();
      const count = counts.get(key) ?? { lower: 0, upper: 0 };
      if (/^\p{Lu}/u.test(word)) count.upper += 1;
      else count.lower += 1;
      counts.set(key, count);
    }
  }
  return counts;
}

/** Самое частое значение (при равенстве — первое встреченное). */
function mostFrequent(counts: ReadonlyMap<string, number>): string {
  let best = '';
  let bestCount = -1;
  for (const [value, count] of counts) {
    if (count > bestCount) {
      best = value;
      bestCount = count;
    }
  }
  return best;
}

/** Слов в целой короткой строке игры (подпись, имя): такие строки — в начальной форме. */
const STANDALONE_WORDS = 5;

const normalize = (text: string): string =>
  text
    .trim()
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[.!?:]+$/, '');
const wordsOf = (text: string): string[] =>
  normalize(text)
    .split(/[^\p{L}]+/u)
    .filter((word) => word !== '');
/** Основа слова: начало, 60 % букв, не меньше 4 — как у проверки термина в переводе. */
const stemOf = (word: string): string => word.slice(0, Math.max(4, Math.ceil(word.length * 0.6)));
/** Одни и те же слова с точностью до окончаний: «долгого отдыха» и «долгий отдых». */
function sameWords(a: string, b: string): boolean {
  const left = wordsOf(a);
  const right = wordsOf(b);
  return (
    left.length === right.length &&
    left.every((word, index) => {
      const other = right[index] ?? '';
      return word.startsWith(stemOf(other)) || other.startsWith(stemOf(word));
    })
  );
}
const byCount = (counts: ReadonlyMap<string, number>): string[] =>
  [...counts].sort((a, b) => b[1] - a[1]).map(([value]) => value);

/**
 * Английское слово — причастие или прилагательное («blinded», «frozen», «invisible»): у него
 * начальная форма игры — существительное-состояние («слепота»), с ней Hy-MT3 пишет «находится в
 * слепоте» и «становятся испуг». Проба (декабрь 2026): форма из текста — 3 ошибки из 10,
 * существительное — 4, краткое причастие — 5. Такие слова остаются в форме из текста.
 */
const ADJECTIVAL = /(?:ed|en|ing|ble|ent|ant|ous|ive|une)$/;
/**
 * Глагол по первому слову: неопределённая форма («ослепить», «потерять равновесие») — уже
 * начальная; личная («замедляет», «взрываются») — глагол, и начальная форма-существительное
 * («замедление») ему не подходит. «-сть» — не глагол: «ярость», «ловкость».
 */
const INFINITIVE = /(?:[аеиоуыяю]ть|ться|чь)$/;
const FINITE = /(?:[аеоуыя]ет|[аеоуыя]ют|[аеиоуя]ете|[ая]ешь|ется|ются|ится|ятся|тесь|ите)$/;
/** Именительный падеж множественного числа по первому слову: «броски атаки», «критические удары». */
const PLURAL_FIRST = /(?:ые|ие|[^м]и|ы)$/;
/** Прилагательное в именительном падеже единственного числа: «короткий отдых». */
const SINGULAR_ADJECTIVE = /(?:ый|ий|ая|яя|ое|ее)$/;

/**
 * Начальная форма слова в теге: модель склоняет её по предложению, а форму из текста
 * переписывает как есть («за один долгого отдыха»). Проба Hy-MT3 7B на 12 строках с тегами
 * (декабрь 2026): с самой частой формой — 6 ошибок падежа, с начальной — 0.
 *
 * Формы одного слова — группа (те же основы); опорная — самая частая форма самой частой
 * группы. Начальная форма, по порядку:
 * 1. перевод того же английского целой короткой строкой игры («Long Rest» → «Долгий отдых»);
 * 2. форма группы, которая в игре встречается целой строкой;
 * 3. по окончаниям: множественное — «броски атаки», единственное с прилагательным —
 *    «короткий отдых»;
 * 4. для множественного — перевод единственного числа целой строкой («Spell Slot»);
 * 5. иначе — опорная форма.
 * Кавычки опорной формы остаются: «жгучего удара» → «жгучий удар».
 */
function baseForm(
  word: string,
  counts: ReadonlyMap<string, number>,
  standalone: ReadonlyMap<string, ReadonlyMap<string, number>>,
  alone: ReadonlySet<string>,
): string {
  const groups: { forms: string[]; total: number }[] = [];
  for (const form of byCount(counts)) {
    const count = counts.get(form) ?? 0;
    const group = groups.find((item) => sameWords(item.forms[0] ?? '', form));
    if (group === undefined) groups.push({ forms: [form], total: count });
    else {
      group.forms.push(form);
      group.total += count;
    }
  }
  groups.sort((a, b) => b.total - a.total);
  const reference = groups[0]?.forms[0] ?? mostFrequent(counts);
  const first = (form: string): string => wordsOf(form)[0] ?? '';
  const verb = (form: string): boolean => INFINITIVE.test(first(form)) || FINITE.test(first(form));
  if (ADJECTIVAL.test(word) || verb(reference)) return reference;

  // Дальше слово — существительное: глагол («Help» → «Помогите») начальной формой не берётся.
  const forms = (groups[0]?.forms ?? []).filter((form) => !verb(form));
  const lemma = (english: string): string | undefined =>
    byCount(standalone.get(normalize(english)) ?? new Map()).find(
      (value) => sameWords(value, reference) && !verb(value),
    );
  const plural = /[^s]s$/.test(word);
  const chosen =
    lemma(word) ??
    forms.find((form) => alone.has(normalize(form))) ??
    (plural
      ? forms.find((form) => PLURAL_FIRST.test(first(form)))
      : wordsOf(reference).length > 1
        ? forms.find((form) => SINGULAR_ADJECTIVE.test(first(form)))
        : undefined) ??
    (plural ? lemma(word.slice(0, -1)) : undefined) ??
    reference;
  const quoted = /^«[^«»]*»$/.test(reference) && !chosen.startsWith('«');
  return quoted ? `«${chosen}»` : chosen;
}
export function buildOfficialDictionary(input: {
  language: string;
  fingerprint: string;
  now: Date;
  source: readonly LocaEntry[];
  target: readonly LocaEntry[];
  stats: readonly string[];
  lsx: readonly { folder: string; text: string }[];
}): OfficialDictionary {
  const source = byUid(input.source);
  const target = byUid(input.target);

  const handles = new Map<string, Set<TermKind>>();
  for (const text of input.stats) statsHandles(text, handles);
  for (const item of input.lsx) lsxHandles(item.folder, item.text, handles);

  // Тексты описаний: все строки, на которые ссылаются Stats и описания (не только имена).
  // Диалоги, книги и реплики сюда не попадают — на них Stats не ссылаются.
  const referenced = new Set<string>();
  for (const data of input.stats)
    for (const match of data.matchAll(STATS_TEXT)) referenced.add(match[1] ?? '');
  for (const item of input.lsx)
    for (const match of item.text.matchAll(LSX_TEXT)) referenced.add(match[1] ?? '');
  const seenTexts = new Set<string>();
  const texts: [string, string][] = [];
  for (const handle of [...referenced].sort()) {
    const from = source.get(handle)?.trim() ?? '';
    const to = target.get(handle)?.trim() ?? '';
    // Служебные строки разработчиков (`%%% EMPTY`, `DEBUG_DIRT`) — не тексты описаний.
    const service = from.startsWith('%') || !/\p{Ll}/u.test(from);
    if (from === '' || to === '' || from === to || service || seenTexts.has(from)) continue;
    seenTexts.add(from);
    texts.push([from, to]);
  }

  // Имена: одна запись на английское имя, перевод — самый частый.
  const grouped = new Map<
    string,
    { source: string; targets: Map<string, number>; kinds: Set<TermKind> }
  >();
  for (const [handle, kinds] of handles) {
    const from = source.get(handle)?.trim() ?? '';
    const to = target.get(handle)?.trim() ?? '';
    if (!usable(from) || !usable(to) || !/\p{Ll}/u.test(from)) continue;
    const key = from.toLowerCase();
    const group = grouped.get(key) ?? { source: from, targets: new Map(), kinds: new Set() };
    group.targets.set(to, (group.targets.get(to) ?? 0) + 1);
    for (const kind of kinds) group.kinds.add(kind);
    grouped.set(key, group);
  }
  const cases = midSentenceCase(target.values());
  const names: OfficialName[] = [...grouped.values()]
    .map((group) => {
      const to = mostFrequent(group.targets);
      const first = FIRST_WORD.exec(to)?.[0].toLowerCase() ?? '';
      const count = cases.get(first);
      return {
        source: group.source,
        target: to,
        kinds: [...group.kinds].sort(),
        lower: count === undefined ? true : count.lower >= count.upper,
      };
    })
    .sort((a, b) => a.source.localeCompare(b.source, 'en'));

  // Слова в тегах: пара, только если подсказка встречается в обоих текстах ровно один раз.
  const forms = new Map<string, Map<string, Map<string, number>>>();
  for (const [uid, from] of source) {
    if (!from.includes('<LSTag')) continue;
    const to = target.get(uid);
    if (to === undefined) continue;
    const fromSpans = bg3TaggedSpans(from);
    const toSpans = bg3TaggedSpans(to);
    for (const span of fromSpans) {
      const word = span.text.trim().toLowerCase();
      if (word === '' || !/\p{L}/u.test(word)) continue;
      const sameFrom = fromSpans.filter((item) => item.key === span.key);
      const sameTo = toSpans.filter((item) => item.key === span.key);
      const translated = sameTo[0]?.text.trim().toLowerCase() ?? '';
      if (sameFrom.length !== 1 || sameTo.length !== 1 || !/\p{L}/u.test(translated)) continue;
      const byWord = forms.get(span.key) ?? new Map<string, Map<string, number>>();
      const counts = byWord.get(word) ?? new Map<string, number>();
      counts.set(translated, (counts.get(translated) ?? 0) + 1);
      byWord.set(word, counts);
      forms.set(span.key, byWord);
    }
  }
  // Целые короткие строки без разметки: перевод по английскому и все такие переводы.
  const standalone = new Map<string, Map<string, number>>();
  const alone = new Set<string>();
  for (const [uid, from] of source) {
    const to = target.get(uid);
    if (to === undefined || /[<>[\]{}]/.test(from) || /[<>[\]{}]/.test(to)) continue;
    const en = normalize(from);
    const ru = normalize(to);
    if (en === '' || ru === '' || !/\p{L}/u.test(ru)) continue;
    if (wordsOf(en).length > STANDALONE_WORDS || wordsOf(ru).length > STANDALONE_WORDS) continue;
    const counts = standalone.get(en) ?? new Map<string, number>();
    counts.set(ru, (counts.get(ru) ?? 0) + 1);
    standalone.set(en, counts);
    alone.add(ru);
  }
  const tags: Record<string, Record<string, string>> = {};
  for (const [key, byWord] of [...forms].sort(([a], [b]) => a.localeCompare(b, 'en'))) {
    tags[key] = Object.fromEntries(
      [...byWord].map(([word, counts]) => [word, baseForm(word, counts, standalone, alone)]),
    );
  }

  return {
    version: OFFICIAL_DICTIONARY_VERSION,
    language: input.language,
    builtAt: input.now.toISOString(),
    fingerprint: input.fingerprint,
    names,
    tags,
    texts,
  };
}

async function fingerprint(gamePath: string, language: string): Promise<string> {
  const files = officialFiles(gamePath, language);
  const parts = await Promise.all(
    [files.source, files.target, ...files.data].map(async (path) => {
      try {
        const info = await stat(path);
        return `${basename(path)}:${info.size}:${Math.round(info.mtimeMs)}`;
      } catch {
        return `${basename(path)}:-`;
      }
    }),
  );
  return createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 32);
}

const firstLoca = async (dir: string): Promise<string | null> =>
  (await walk(dir)).find((path) => path.toLowerCase().endsWith('.loca')) ?? null;

export const bg3OfficialDictionary: OfficialDictionarySource = {
  languages: OFFICIAL_LANGUAGES,
  fingerprint,
  taggedSpans: bg3TaggedSpans,

  async build(gamePath, language, context) {
    const files = officialFiles(gamePath, language);
    if (!(await exists(files.source)) || !(await exists(files.target))) {
      throw new AppError('NOT_FOUND', 'Official localization of the game is not found', {
        reason: 'no-localization',
      });
    }
    const divine = createDivine(await context.resolveTool(DIVINE.id));
    const dataPaks = (
      await Promise.all(files.data.map(async (path) => ((await exists(path)) ? path : null)))
    ).filter((path): path is string => path !== null);
    const steps = 3 + dataPaks.length;
    let step = 0;
    const next = (phase: string) => {
      throwIfAborted(context.signal);
      context.progress(phase, step, steps);
      step += 1;
    };

    const sourceDir = join(context.tempDir, 'source');
    const targetDir = join(context.tempDir, 'target');
    const dataDir = join(context.tempDir, 'data');
    next('extract');
    await divine.extract(
      files.source,
      sourceDir,
      `(?i)^Localization/${SOURCE_LANGUAGE_FOLDER}/${SOURCE_LANGUAGE_FOLDER}\\.loca$`,
      context.signal,
    );
    await divine.extract(
      files.target,
      targetDir,
      `(?i)^Localization/${files.folder}/${files.folder}\\.loca$`,
      context.signal,
    );
    for (const pak of dataPaks) {
      next('extract');
      await divine.extract(pak, dataDir, DATA_EXPRESSION, context.signal);
    }

    next('convert');
    const sourceLoca = await firstLoca(sourceDir);
    const targetLoca = await firstLoca(targetDir);
    if (sourceLoca === null || targetLoca === null) {
      throw new AppError('NOT_FOUND', 'Official localization of the game is not found', {
        reason: 'no-localization',
      });
    }
    const sourceXml = join(context.tempDir, 'source.xml');
    const targetXml = join(context.tempDir, 'target.xml');
    await divine.convertLoca(sourceLoca, sourceXml, context.signal);
    await divine.convertLoca(targetLoca, targetXml, context.signal);

    next('terms');
    const stats: string[] = [];
    const lsx: { folder: string; text: string }[] = [];
    for (const path of await walk(dataDir)) {
      const lower = path.toLowerCase();
      if (lower.endsWith('.txt')) stats.push(await readFile(path, 'utf8'));
      else if (lower.endsWith('.lsx')) {
        lsx.push({ folder: basename(dirname(path)), text: await readFile(path, 'utf8') });
      }
    }
    const dictionary = buildOfficialDictionary({
      language,
      fingerprint: await fingerprint(gamePath, language),
      now: new Date(),
      source: parseLocaXml(await readFile(sourceXml, 'utf8')),
      target: parseLocaXml(await readFile(targetXml, 'utf8')),
      stats,
      lsx,
    });
    context.progress('terms', steps, steps);
    return dictionary;
  },
};
