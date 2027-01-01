// Задача авто-перевода (architecture.md §5): одинаковые строки переводятся один раз →
// маскирование разметки → пачки по лимитам движка → движок → восстановление по меткам →
// проверки → результат пачкой. Сбой связи — повтор с паузой; если сервис так и не ответил,
// задача останавливается, а уже переведённое остаётся. Строка, которую не удалось перевести,
// остаётся пустой: оригинал вместо перевода не пишется никогда (в 1.x так терялся хвост задачи).
import type {
  TranslationFailure,
  TranslationResult,
  TranslationMemoryUnit,
  TranslationStop,
  TranslationUnit,
} from '@shared/translation';
import type { Logger } from '../core/log-types';
import { redactText } from '../core/redact';
import { MAX_TERMS } from './glossary';
import { createNameIndex, isNameLike } from './names';
import { dropAddedQuotes } from './quotes';
import {
  createSimilarityIndex,
  createTranslationMemory,
  paragraphs,
  similarityText,
  SIMILAR,
} from './memory';
import {
  EngineError,
  type EngineItem,
  type EngineTerm,
  type Glossary,
  type MaskedText,
  type SoftWarning,
  type TranslationEngine,
  type TranslationProfile,
} from './types';

/** Пауза задачи: новые пачки не уходят, начатые доходят до конца. */
export interface PauseGate {
  readonly paused: boolean;
  pause(): void;
  resume(): void;
  /** Ждать снятия паузы; отмена задачи прерывает ожидание. */
  wait(signal: AbortSignal): Promise<void>;
  onChange(listener: (paused: boolean) => void): () => void;
}

export function createPauseGate(): PauseGate {
  let paused = false;
  const waiters = new Set<() => void>();
  const listeners = new Set<(paused: boolean) => void>();
  const notify = () => {
    for (const listener of listeners) listener(paused);
  };
  return {
    get paused() {
      return paused;
    },
    pause() {
      if (paused) return;
      paused = true;
      notify();
    },
    resume() {
      if (!paused) return;
      paused = false;
      for (const wake of waiters) wake();
      waiters.clear();
      notify();
    },
    wait(signal) {
      if (!paused || signal.aborted) return Promise.resolve();
      return new Promise((resolve) => {
        const wake = () => {
          signal.removeEventListener('abort', wake);
          waiters.delete(wake);
          resolve();
        };
        waiters.add(wake);
        signal.addEventListener('abort', wake, { once: true });
      });
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export interface JobUnitsEvent {
  translated: { key: string; text: string }[];
  failed: { key: string; reason: TranslationFailure }[];
}

export interface JobProgress {
  done: number;
  total: number;
  failed: number;
  paused: boolean;
}

export interface TranslationJob {
  engine: TranslationEngine;
  profile: TranslationProfile;
  target: string;
  units: readonly TranslationUnit[];
  /** Словарь игры для языка задачи; нет — переводим без терминов. */
  glossary?: Glossary | null;
  /** Уже переведённые строки проекта: похожие предложения переводятся так же. */
  memory?: readonly TranslationMemoryUnit[];
}

export interface JobControl {
  signal: AbortSignal;
  gate: PauseGate;
  onUnits(event: JobUnitsEvent): void;
  onProgress(progress: JobProgress): void;
}

export interface TranslationRunOptions {
  log: Logger;
  /** Пауза между повторами; в тестах — мгновенная. */
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  /** Прогресс не чаще, чем раз в столько мс (кроме последнего). */
  progressIntervalMs?: number;
  now?: () => number;
}

/** Попыток пачки при сбое связи: 1 + 3 повтора с паузой 1, 2, 4 с (или сколько скажет сервис). */
const ATTEMPTS = 4;
const BACKOFF_MS = 1000;
const MAX_WAIT_MS = 60_000;

// eslint-disable-next-line no-control-regex -- управляющие символы и есть то, что убираем (BG3-9)
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const LETTER = /\p{L}/u;
const plain = (text: string): string =>
  text
    .replace(/<[^<>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

function defaultSleep(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done, { once: true });
  });
}

interface Pending {
  id: string;
  source: string;
  masked: MaskedText;
  keys: string[];
  terms: readonly EngineTerm[];
  /** Прежний перевод строки — опора для модели (без тегов игры); нет — 
ull. */
  reference: EngineTerm | null;
  /** Термины, без которых перевод не принимается сразу: слово из тега игры и свои термины. */
  required: readonly EngineTerm[];
  /** Похожая строка раньше в задаче: эта ждёт её перевода (память переводов). */
  after: string | null;
  /**
   * Уже переведённые имена в строке (names.ts): ставятся перед запросом — к нему могли перевести
   * новые; уходят модели терминами, без них перевод не принимается сразу.
   */
  names: EngineTerm[];
}

type Outcome =
  | { ok: true; text: string; masked: string; warnings: readonly SoftWarning[] }
  | { ok: false; reason: TranslationFailure };

const WORDS = /\p{L}+/gu;
const noYo = (text: string): string => text.replace(/ё/g, 'е').replace(/Ё/g, 'Е');

/** Основа слова для падежей: без 1 буквы у коротких, без 2 — у остальных (не короче 4). */
const stemOf = (word: string): string =>
  word.length <= 4
    ? word.slice(0, Math.max(2, word.length - 1))
    : word.slice(0, Math.max(4, word.length - 2));

/**
 * Слово перевода — форма слова термина: начинается с его основы, длиннее не больше чем на 3
 * буквы (окончание), и окончание не с заглавной («ВесснелльЗМ» — не «Весснель»).
 */
function isFormOf(token: string, word: string): boolean {
  const stem = stemOf(word);
  if (!token.toLowerCase().startsWith(stem) || token.length - word.length > 3) return false;
  const tail = token.slice(stem.length);
  return tail === tail.toLowerCase();
}

/**
 * Термин есть в переводе: слова перевода термина (от 3 букв) стоят в том же порядке, в любом
 * падеже («долгий отдых» — и «долгого отдыха», «ослеплен» — и «ослепленным»), между ними — не
 * больше двух слов. До 2.1.3 хватало основы где угодно в строке, и проверка принимала перевод
 * без термина пользователя: «Нижнее белье ритуалов» вместо «Ритуальное нижнее бельё»,
 * «ВесснелльЗМ_Ф» вместо «Весснель».
 */
function hasTerm(text: string, target: string): boolean {
  const tokens = [...noYo(text).matchAll(WORDS)].map((match) => match[0]);
  const words = [...noYo(target).matchAll(WORDS)]
    .map((match) => match[0].toLowerCase())
    .filter((word) => word.length >= 3);
  if (words.length === 0) return true;
  for (let start = 0; start < tokens.length; start += 1) {
    let next = start;
    const found = words.every((word, index) => {
      const last = index === 0 ? start : Math.min(tokens.length - 1, next + 2);
      for (let at = next; at <= last; at += 1) {
        if (isFormOf(tokens[at] ?? '', word)) {
          next = at + 1;
          return true;
        }
      }
      return false;
    });
    if (found) return true;
  }
  return false;
}

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Метка разметки или плейсхолдер в маскированном тексте: внутри них термины не ищутся. */
const MASK_TOKEN = /(<[^<>]*>|\[\d+\]|\{\d+(?::[^{}]*)?\})/;

/**
 * Свои термины — метками `<xN/>`, которые вернутся переводом из словаря: для движка, который
 * терминов не принимает (Google). Без этого Google переводил строку как раньше, а проверка
 * термина его не ловила. Перевод термина встаёт в начальной форме.
 */
function withOwnTerms(masked: MaskedText, terms: readonly EngineTerm[]): MaskedText {
  const targets = new Map<string, string>();
  for (const term of terms) {
    const key = term.source.toLowerCase();
    if (!targets.has(key) && term.target.trim() !== '') targets.set(key, term.target);
  }
  if (targets.size === 0) return masked;
  const pattern = new RegExp(
    `(?<![\\p{L}\\p{M}])(?:${[...targets.keys()]
      .sort((a, b) => b.length - a.length)
      .map(escapeRegExp)
      .join('|')})(?![\\p{L}\\p{M}])`,
    'giu',
  );
  const atoms = [...masked.atoms];
  const text = masked.text
    .split(MASK_TOKEN)
    .map((part, index) =>
      index % 2 === 1
        ? part
        : part.replace(pattern, (found) => {
            atoms.push(targets.get(found.toLowerCase()) ?? found);
            return `<x${atoms.length}/>`;
          }),
    )
    .join('');
  if (atoms.length === masked.atoms.length) return masked;
  const rest = text
    .split(MASK_TOKEN)
    .filter((_, index) => index % 2 === 0)
    .join('');
  return { ...masked, text, atoms, hasText: LETTER.test(rest) };
}

/** Примеров из памяти на строку: больше подсказка вытеснит сам текст. */
const EXAMPLES = 2;

/**
 * Прежний перевод — подсказкой модели: без тегов игры (метки модель ставит по тексту строки,
 * а у прежнего перевода они могли потеряться), переносы и плейсхолдеры как есть. Перевод без
 * букв или повторяющий оригинал — не опора.
 */
function referenceFor(reference: TranslationUnit['reference'], source: string): EngineTerm | null {
  if (reference === undefined) return null;
  const bare = (text: string) =>
    text
      .split(/<br\s*\/?>/i)
      .map((part) => part.replace(/<\/?[A-Za-z][^<>]*>/g, ''))
      .join('<br>')
      .replace(/[ \t]+/g, ' ')
      .trim();
  const translation = bare(reference.translation);
  if (!LETTER.test(translation) || plain(translation) === plain(source)) return null;
  return { source: bare(reference.source), target: translation };
}

export async function runTranslationJob(
  job: TranslationJob,
  control: JobControl,
  options: TranslationRunOptions,
): Promise<TranslationResult> {
  const sleep = options.sleep ?? defaultSleep;
  const now = options.now ?? Date.now;
  const interval = options.progressIntervalMs ?? 250;
  const { engine, profile } = job;
  const { signal } = control;
  const contentRetries = engine.limits.contentRetries ?? 0;
  const useExamples = engine.limits.examples === true;

  // Память переводов: уже переведённые строки проекта, дальше — переводы этой задачи. Первый
  // перевод — образец, поэтому правки человека идут раньше непроверенных переводов ИИ.
  const memory = createTranslationMemory();
  const projectMemory = [...(job.memory ?? [])].sort(
    (a, b) => Number(a.machine === true) - Number(b.machine === true),
  );
  for (const unit of projectMemory) {
    const masked = profile.grammar.mask(unit.text);
    const target = profile.grammar.maskLike(masked, unit.translation);
    if (masked.hasText && target !== null) {
      memory.add(masked.text, target, { wholeOnly: unit.game === true });
    }
  }
  const fromProject = memory.size;
  // Имена, уже переведённые в проекте: правки человека и переводы модов раньше переводов ИИ
  // (порядок `projectMemory`); тексты игры — нет, их имена в словаре игры.
  const names = createNameIndex();
  for (const unit of projectMemory) if (unit.game !== true) names.add(unit.text, unit.translation);

  // Одинаковый текст — один запрос; результат расходится по всем ключам. С разными прежними
  // переводами — разные запросы: у каждого своя опора.
  const byText = new Map<
    string,
    { text: string; reference: TranslationUnit['reference']; keys: string[] }
  >();
  for (const unit of job.units) {
    const id = [unit.text, unit.reference?.source ?? '', unit.reference?.translation ?? ''].join(
      '\u0000',
    );
    const group = byText.get(id);
    if (group === undefined) {
      byText.set(id, { text: unit.text, reference: unit.reference, keys: [unit.key] });
    } else group.keys.push(unit.key);
  }

  const total = job.units.length;
  let done = 0;
  let failed = 0;
  let translatedCount = 0;
  let lastProgress = 0;
  const progress = (force: boolean) => {
    const at = now();
    if (!force && at - lastProgress < interval) return;
    lastProgress = at;
    control.onProgress({ done, total, failed, paused: control.gate.paused });
  };
  const stopGate = control.gate.onChange(() => progress(true));

  const emit = (event: JobUnitsEvent) => {
    if (event.translated.length === 0 && event.failed.length === 0) return;
    done += event.translated.length + event.failed.length;
    failed += event.failed.length;
    translatedCount += event.translated.length;
    control.onUnits(event);
    progress(false);
  };

  // Примеры, которые ушли в движок с каждой строкой: перевод не должен их повторять.
  const sentExamples = new Map<string, readonly EngineTerm[]>();
  /** Строки, которые переспрашиваются без примеров: модель переписала пример. */
  const withoutExamples = new Set<string>();
  const flat = (text: string) => text.replace(/\s+/g, ' ').trim().toLowerCase().replace(/ё/g, 'е');
  const copiesExample = (item: Pending, masked: string): boolean =>
    (sentExamples.get(item.id) ?? []).some(
      (example) =>
        flat(example.target) === flat(masked) && flat(example.source) !== flat(item.masked.text),
    );

  const finish = (item: Pending, translated: string | null): Outcome => {
    if (translated === null) return { ok: false, reason: 'engine' };
    // Кавычки вокруг терминов в тегах, которых нет в оригинале, — привычка моделей.
    const cleaned = dropAddedQuotes(item.masked.text, translated.replace(CONTROL_CHARS, ''));
    const styled = profile.style?.polish(job.target, cleaned) ?? cleaned;
    // Абзацы и предложения, которые в проекте уже переводились, — как в первый раз. Если так
    // разметка не сходится, остаётся перевод движка.
    const enforced = memory.enforce(item.masked.text, styled);
    const consistent = enforced === styled ? null : profile.grammar.unmask(item.masked, enforced);
    const polished = consistent?.ok === true ? enforced : styled;
    const restored =
      consistent?.ok === true ? consistent : profile.grammar.unmask(item.masked, styled);
    if (!restored.ok) return restored;
    if (!LETTER.test(plain(restored.text))) return { ok: false, reason: 'empty' };
    if (plain(restored.text) === plain(item.source)) return { ok: false, reason: 'untranslated' };
    return {
      ok: true,
      text: restored.text,
      masked: polished,
      warnings: [
        ...(profile.style?.warnings(job.target, item.source, restored.text) ?? []),
        ...(copiesExample(item, polished) ? (['copied'] as const) : []),
        ...([...item.required, ...item.names].some((term) => !hasTerm(restored.text, term.target))
          ? (['term'] as const)
          : []),
      ],
    };
  };

  // Строки без слов (`[1]`, иконка) переводить нечего: они переносятся как есть. Строка,
  // которая уже переведена в проекте (с другими номерами плейсхолдеров), или которая целиком —
  // термин словаря («Reckless Attack»), получает перевод без движка.
  const pending: Pending[] = [];
  const copied: JobUnitsEvent = { translated: [], failed: [] };
  let fromGlossary = 0;
  let fromMemory = 0;
  // Похожие строки в задаче: какая раньше похожа на эту (только для движков с примерами).
  const similar = createSimilarityIndex<string>();
  for (const { text: source, reference, keys } of byText.values()) {
    const masked = profile.grammar.mask(source);
    if (!masked.hasText) {
      for (const key of keys) copied.translated.push({ key, text: source });
      continue;
    }
    const remembered = memory.exact(masked.text);
    const outcome =
      remembered === null
        ? null
        : finish(
            {
              id: '',
              source,
              masked,
              keys,
              terms: [],
              reference: null,
              required: [],
              after: null,
              names: [],
            },
            remembered,
          );
    if (outcome?.ok === true) {
      fromMemory += 1;
      for (const key of keys) copied.translated.push({ key, text: outcome.text });
      continue;
    }
    const exact = job.glossary?.exact(source) ?? null;
    if (exact !== null) {
      fromGlossary += 1;
      for (const key of keys) copied.translated.push({ key, text: exact });
      continue;
    }
    const matches = job.glossary?.find(source) ?? [];
    const terms = matches.map(({ source: from, target }) => ({ source: from, target }));
    const required = matches
      .filter((match) => match.tagged || match.origin === 'user')
      .map(({ source: from, target }) => ({ source: from, target }));
    // Движок без терминов (Google): свои термины — метками, они вернутся переводом из словаря.
    const sent =
      engine.limits.terms === true
        ? masked
        : withOwnTerms(
            masked,
            matches.filter((match) => match.origin === 'user'),
          );
    if (!sent.hasText) {
      // Кроме своих терминов, переводить нечего («Vessnelle 21»): движок не нужен.
      const outcome = finish(
        {
          id: '',
          source,
          masked: sent,
          keys,
          terms: [],
          reference: null,
          required,
          after: null,
          names: [],
        },
        sent.text,
      );
      if (outcome.ok) {
        fromGlossary += 1;
        for (const key of keys) copied.translated.push({ key, text: outcome.text });
        continue;
      }
    }
    const id = String(pending.length);
    let after: string | null = null;
    if (useExamples) {
      const parts = [masked.text, ...paragraphs(masked.text)].map(similarityText);
      for (const part of parts) {
        const hit = similar.find(part, SIMILAR, 1)[0];
        if (hit !== undefined && (after === null || Number(hit.value) > Number(after)))
          after = hit.value;
      }
      for (const part of new Set(parts)) if (part.length >= 16) similar.add(part, id);
    }
    pending.push({
      id,
      source,
      masked: sent,
      keys,
      terms,
      reference: referenceFor(reference, source),
      required,
      after,
      names: [],
    });
  }
  progress(true);
  emit(copied);

  // Имена — первыми: их перевод нужен описаниям, где они встречаются (names.ts). Движку без
  // терминов (Google) порядок не важен.
  if (engine.limits.terms === true) {
    const named = new Set(pending.filter((item) => isNameLike(item.source)).map((item) => item.id));
    pending.sort((a, b) => Number(!named.has(a.id)) - Number(!named.has(b.id)));
  }

  // Пачки по лимитам движка.
  const batches: Pending[][] = [];
  let current: Pending[] = [];
  let chars = 0;
  for (const item of pending) {
    const size = item.masked.text.length;
    if (
      current.length > 0 &&
      (current.length >= engine.limits.maxItems || chars + size > engine.limits.maxChars)
    ) {
      batches.push(current);
      current = [];
      chars = 0;
    }
    current.push(item);
    chars += size;
  }
  if (current.length > 0) batches.push(current);

  let stop: TranslationStop | null = null;
  let stopMessage: string | null = null;

  /** Пачка с повторами при сбое связи. `null` — сервис так и не ответил. */
  async function request(
    items: readonly Pending[],
    contentAttempt = 0,
  ): Promise<Map<string, string | null> | null> {
    const engineItems: EngineItem[] = items.map((item) => {
      const examples =
        useExamples && !withoutExamples.has(item.id)
          ? memory
              .examples(item.masked.text, EXAMPLES)
              .map(({ source, target }) => ({ source, target }))
          : [];
      sentExamples.set(item.id, examples);
      // Прежний перевод — опора на всех заходах, кроме последнего: если модель держится за
      // него и теряет метки, последний заход — с чистого листа.
      const lastTry = contentRetries > 0 && contentAttempt >= contentRetries;
      // Уже переведённые имена — терминами (движку, который их берёт), в том числе переведённые
      // этой же задачей.
      item.names =
        engine.limits.terms === true
          ? names.find(
              item.source,
              item.terms.map((term) => term.source),
              MAX_TERMS - item.terms.length,
            )
          : [];
      const terms = [...item.terms, ...item.names];
      return {
        id: item.id,
        text: item.masked.text,
        ...(terms.length > 0 ? { terms } : {}),
        ...(examples.length > 0 ? { examples } : {}),
        ...(item.reference !== null && !lastTry ? { reference: item.reference } : {}),
      };
    });
    for (let attempt = 1; ; attempt += 1) {
      if (signal.aborted || stop !== null) return null;
      try {
        return await engine.translate({
          items: engineItems,
          source: profile.source,
          target: job.target,
          signal,
          attempt: contentAttempt,
        });
      } catch (error) {
        if (signal.aborted) return null;
        const engineError =
          error instanceof EngineError
            ? error
            : new EngineError('Engine failed', 'bad-response', false, null, { cause: error });
        if (!engineError.retryable || attempt >= ATTEMPTS) {
          if (stop === null) {
            stop = engineError.reason;
            stopMessage = engineError.message;
          }
          options.log.warn(`translation: ${engine.id} stopped`, {
            reason: engineError.reason,
            attempt,
            message: engineError.message,
          });
          return null;
        }
        const wait =
          engineError.retryAfterMs ??
          BACKOFF_MS * 2 ** (attempt - 1) + Math.floor(Math.random() * 250);
        await sleep(Math.min(wait, MAX_WAIT_MS), signal);
      }
    }
  }

  let softRetries = 0;
  async function processBatch(batch: readonly Pending[]): Promise<void> {
    const event: JobUnitsEvent = { translated: [], failed: [] };
    // Похожая строка уже переведена так же целиком (другие номера плейсхолдеров) — без движка.
    const items: Pending[] = [];
    for (const item of batch) {
      const remembered = memory.exact(item.masked.text);
      const outcome = remembered === null ? null : finish(item, remembered);
      if (outcome?.ok === true) {
        fromMemory += 1;
        settle(event, item, outcome);
      } else items.push(item);
    }
    const results = items.length === 0 ? new Map<string, string | null>() : await request(items);
    if (results === null) {
      emit(event);
      return;
    }
    const retry: { item: Pending; best: Outcome | null }[] = [];
    for (const item of items) {
      const outcome = finish(item, results.get(item.id) ?? null);
      // Сервис не вернул именно эту строку — ещё раз, отдельно (Google отклоняет по одной).
      if (!outcome.ok && outcome.reason === 'engine') retry.push({ item, best: null });
      else if (!outcome.ok && contentRetries > 0) retry.push({ item, best: null });
      // Замечание к стилю («ты» в описании) — ещё раз, но перевод уже есть.
      else if (outcome.ok && outcome.warnings.length > 0 && contentRetries > 0) {
        softRetries += 1;
        if (outcome.warnings.includes('copied')) withoutExamples.add(item.id);
        retry.push({ item, best: outcome });
      } else settle(event, item, outcome);
    }
    for (const { item, best: first } of retry) {
      // Строку, перевод которой не прошёл проверку, ИИ переспрашивается: номер захода
      // (`attempt`) выбирает у движка другой шаблон или температуру. Строку, которую сервис
      // не вернул, — один раз, как есть. С замечанием к стилю — лучший из заходов.
      let best = first;
      let outcome: Outcome = first ?? { ok: false, reason: 'engine' };
      const attempts = Math.max(1, contentRetries);
      for (let attempt = 1; attempt <= attempts; attempt += 1) {
        const again = await request([item], contentRetries > 0 ? attempt : 0);
        if (again === null) break;
        outcome = finish(item, again.get(item.id) ?? null);
        if (outcome.ok && outcome.warnings.length === 0) {
          best = outcome;
          break;
        }
        if (outcome.ok && best === null) best = outcome;
      }
      if (stop === null && !signal.aborted) settle(event, item, best ?? outcome);
    }
    emit(event);
  }

  const settled = new Set<string>();
  function settle(event: JobUnitsEvent, item: Pending, outcome: Outcome) {
    settled.add(item.id);
    if (outcome.ok) memory.add(item.masked.text, outcome.masked);
    // Своё имя ИИ дальше берёт так же.
    if (outcome.ok) names.add(item.source, outcome.text);
    for (const key of item.keys) {
      if (outcome.ok) event.translated.push({ key, text: outcome.text });
      else event.failed.push({ key, reason: outcome.reason });
    }
  }

  // Очередь: первая пачка, чьи похожие строки уже переведены. Ни одной — ждём, пока
  // закончится любая начатая пачка.
  const started = new Set<number>();
  const finished = new Set<number>();
  let wakeUp: (() => void)[] = [];
  const ready = (batch: Pending[]) =>
    batch.every(
      (item) =>
        item.after === null ||
        settled.has(item.after) ||
        batch.some((other) => other.id === item.after),
    );
  async function worker(): Promise<void> {
    for (;;) {
      await control.gate.wait(signal);
      if (signal.aborted || stop !== null) return;
      let at = -1;
      for (let index = 0; index < batches.length; index += 1) {
        if (started.has(index)) continue;
        const batch = batches[index];
        if (batch !== undefined && ready(batch)) {
          at = index;
          break;
        }
      }
      if (at === -1) {
        if (started.size === batches.length) return;
        // Все оставшиеся ждут похожих строк, которые сейчас переводятся.
        if (started.size === finished.size) {
          at = batches.findIndex((_, index) => !started.has(index));
        } else {
          await new Promise<void>((resolve) => wakeUp.push(resolve));
          continue;
        }
      }
      started.add(at);
      try {
        await processBatch(batches[at] ?? []);
      } finally {
        finished.add(at);
        const waiting = wakeUp;
        wakeUp = [];
        for (const wake of waiting) wake();
      }
    }
  }

  options.log.info(`translation: ${engine.id} started`, {
    units: total,
    unique: byText.size,
    batches: batches.length,
    target: job.target,
    glossary: job.glossary?.size ?? 0,
    fromGlossary,
    withTerms: pending.filter((item) => item.terms.length > 0).length,
    names: names.size,
    memory: fromProject,
    waitSimilar: pending.filter((item) => item.after !== null).length,
  });
  try {
    await Promise.all(
      Array.from({ length: Math.max(1, Math.min(engine.limits.concurrency, batches.length)) }, () =>
        worker(),
      ),
    );
  } finally {
    stopGate();
  }
  progress(true);
  const status = signal.aborted ? 'cancelled' : stop !== null ? 'stopped' : 'done';
  options.log.info(`translation: ${engine.id} ${status}`, {
    translated: translatedCount,
    failed,
    left: total - done,
    fromMemory,
    softRetries,
  });
  const stopped = status === 'stopped';
  return {
    status,
    translated: translatedCount,
    failed,
    stop: stopped ? stop : null,
    // Ответ сервиса — для тоста: по одной причине «отказал» не понять, что не так.
    detail: stopped && stopMessage !== null ? redactText(stopMessage).slice(0, 300) : null,
  };
}
