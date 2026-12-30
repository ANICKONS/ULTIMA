// Общие типы перевода (этап 7, architecture.md §5). Сервис не знает об играх, игры не знают о
// движках: разметку и проверки даёт профиль игры (`MarkupGrammar`), отправку текста — движок.
import type { TermMatch } from '@shared/dictionary';
import type { TranslationFailure } from '@shared/translation';

/** Текст для движка: разметка игры заменена метками, которые движок обязан сохранить. */
export interface MaskedText {
  /** `<gN>…</gN>` — парный тег, `<xN/>` — тег без пары (иконка), `<br>`, `[1]` как есть. */
  readonly text: string;
  /** Исходные теги по номеру метки: открывающий и закрывающий у `g`, сам тег у `x`. */
  readonly pairs: readonly { open: string; close: string }[];
  readonly atoms: readonly string[];
  /** Исходные переносы строк по порядку: `<br>` или `<br/>`. */
  readonly breaks: readonly string[];
  /** Плейсхолдеры `[1]`, `{0}` (мультимножество). */
  readonly placeholders: readonly string[];
  /** Есть ли что переводить: буквы вне разметки. */
  readonly hasText: boolean;
}

export type UnmaskResult =
  { ok: true; text: string; repaired: boolean } | { ok: false; reason: TranslationFailure };

/** Разметка игры: маскирование перед движком и строгое восстановление по меткам. */
export interface MarkupGrammar {
  mask(text: string): MaskedText;
  unmask(masked: MaskedText, translated: string): UnmaskResult;
  /** Готовый перевод — в метки оригинала (память переводов); не сходится — `null`. */
  maskLike(masked: MaskedText, translated: string): string | null;
  /**
   * Перенос разметки: слова английского те же, разметка другая (добавили или поменяли теги) —
   * готовый перевод получает разметку `source`. `previous` — английский, под который сделан
   * перевод (известен у своих переводов): его слова должны совпасть со словами `source`.
   * Однозначно перенести нельзя — `null`.
   */
  transfer(source: string, translation: string, previous: string | null): string | null;
}

/** Профиль перевода игры. Промпт, классификатор и свои проверки добавятся с ИИ-движками. */
/**
 * Мягкое замечание к переводу: строка переспрашивается, но в конце принимается как есть.
 * `informal` — «ты» в описании (стиль игры), `term` — нет термина из тега или своего термина.
 */
/**
 * Замечание, с которым перевод принимается, если заходы кончились: `informal` — «ты» в
 * описании, `term` — нет обязательного термина, `copied` — перевод слово в слово повторяет
 * пример из памяти, хотя оригинал другой (модель переписала «гремишку» вместо «существа»).
 */
export type SoftWarning = 'informal' | 'term' | 'copied';

/** Стиль перевода игры: как пишет официальная локализация (bg3/style.ts). */
export interface TranslationStyle {
  /** Привести готовый перевод к стилю игры (BG3, русский: «ё» → «е»). */
  polish(target: string, text: string): string;
  /** Замечания к стилю: строка переспрашивается, пока есть заходы. */
  warnings(target: string, source: string, text: string): readonly SoftWarning[];
}

export interface TranslationProfile {
  /** Язык исходника (BG3 — английский). */
  readonly source: string;
  readonly grammar: MarkupGrammar;
  readonly style?: TranslationStyle;
}

/** Термин для движка: как он записан в строке и как его переводить. */
export interface EngineTerm {
  readonly source: string;
  readonly target: string;
}

export interface EngineItem {
  readonly id: string;
  readonly text: string;
  /** Термины словаря в этой строке. Движок без поддержки словаря их не читает. */
  readonly terms?: readonly EngineTerm[];
  /**
   * Похожие предложения, уже переведённые в проекте (память переводов), в метках этой строки:
   * перевод должен повторять их формулировки.
   */
  readonly examples?: readonly EngineTerm[];
  /**
   * Прежний перевод этой строки (может быть сделан для прежнего текста или с потерянной
   * разметкой), без разметки игры: модель сохраняет удачные формулировки и ставит метки по
   * 	ext. Движок без подсказок его не читает.
   */
  readonly reference?: EngineTerm;
}

/** Словарь задачи: официальные термины игры и термины пользователя (glossary.ts). */
export interface Glossary {
  /** Термины строки: в той форме, что подходит месту в строке. */
  find(text: string): TermMatch[];
  /** Вся строка — термин (имя заклинания, состояния): готовый перевод без движка. */
  exact(text: string): string | null;
  readonly size: number;
}

export interface EngineLimits {
  /** Строк в одном запросе. */
  readonly maxItems: number;
  /** Символов в одном запросе. */
  readonly maxChars: number;
  /** Запросов одновременно. */
  readonly concurrency: number;
  /**
   * Сколько раз переспросить строку, перевод которой не прошёл проверку (разметка, ответ
   * без перевода). Google отвечает одинаково — 0; ИИ при другой температуре — нет.
   */
  readonly contentRetries?: number;
  /**
   * Движок читает примеры из памяти переводов (`EngineItem.examples`). Тогда похожие строки
   * переводятся по очереди: строка ждёт перевода похожей строки, которая стоит раньше.
   */
  readonly examples?: boolean;
  /**
   * Движок берёт термины словаря в запросе (`EngineItem.terms`). Нет (Google) — свои термины
   * пользователя уходят в строку метками и возвращаются переводом из словаря (service.ts).
   */
  readonly terms?: boolean;
}

export interface TranslationEngine {
  readonly id: string;
  readonly limits: EngineLimits;
  /** Перевод пачки: `null` у строки — движок её не перевёл. Сбой связи — `EngineError`. */
  translate(request: {
    items: readonly EngineItem[];
    source: string;
    target: string;
    signal: AbortSignal;
    /** 0 — первый заход; больше — повтор строки после неудачной проверки. */
    attempt?: number;
  }): Promise<Map<string, string | null>>;
}

/** Сбой запроса к движку. `retryable` — стоит повторить позже (429, 5xx, сеть). */
export class EngineError extends Error {
  override readonly name = 'EngineError';
  constructor(
    message: string,
    /** `auth` — ключ не подошёл, `quota` — закончились средства или лимит (облачные модели). */
    readonly reason: 'network' | 'rate-limit' | 'rejected' | 'bad-response' | 'auth' | 'quota',
    readonly retryable: boolean,
    readonly retryAfterMs: number | null = null,
    options?: { cause?: unknown },
  ) {
    super(message, options);
  }
}
