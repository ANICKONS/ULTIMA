// Авто-перевод (этап 7): задача, её прогресс и итог. Строки присылает редактор (только пустые
// и не скрытые), результаты возвращаются ему событиями: он применяет их как обычные правки,
// и правка человека побеждает. Ошибка никогда не записывает оригинал как перевод.
import { z } from 'zod';

/** Движки перевода: бесплатный Google, локальный ИИ (Ollama) и облачная модель по ключу. */
export const TranslationEngineIdSchema = z.enum(['google', 'ollama', 'cloud']);
export type TranslationEngineId = z.infer<typeof TranslationEngineIdSchema>;

/** Почему строка не переведена: она остаётся пустой и попадает в «Проверку». */
export const TranslationFailureSchema = z.enum([
  /** Разметка (теги, иконки, переносы, плейсхолдеры) не сошлась после перевода. */
  'markup',
  /**
   * Слово выпало из тега: в оригинале внутри LSTag текст, в переводе — пусто или знак
   * («ослепить нападающего <LSTag …>.</LSTag>»).
   */
  'tag-empty',
  /** Сервис вернул текст без перевода. */
  'untranslated',
  /** Пустой ответ. */
  'empty',
  /** Сервис не перевёл именно эту строку. */
  'engine',
]);
export type TranslationFailure = z.infer<typeof TranslationFailureSchema>;

/**
 * Почему задача остановилась раньше времени: сервис перестал отвечать (`network`), ограничил
 * запросы, отказал, ответил непонятно; у облачных моделей ещё — ключ не подошёл (`auth`) и
 * закончились средства или лимит (`quota`).
 */
export const TranslationStopSchema = z.enum([
  'network',
  'rate-limit',
  'rejected',
  'bad-response',
  'auth',
  'quota',
]);
export type TranslationStop = z.infer<typeof TranslationStopSchema>;

/** Одна задача — не больше строк, чем бывает в моде; одна строка — не больше 20 тыс. символов. */
export const MAX_TRANSLATION_UNITS = 100_000;
export const MAX_UNIT_CHARS = 20_000;

export const TranslationUnitSchema = z.strictObject({
  key: z.string().min(1).max(512),
  text: z.string().min(1).max(MAX_UNIT_CHARS),
  /**
   * Прежний перевод строки — опора для ИИ: 	ranslation сделан для source (прежний английский
   * или тот же, если прежний неизвестен). Модель сохраняет его формулировки, переводит то, что
   * изменилось, и ставит разметку по 	ext. Переводчик без подсказок (Google) его не читает.
   */
  reference: z
    .strictObject({
      source: z.string().min(1).max(MAX_UNIT_CHARS),
      translation: z.string().min(1).max(MAX_UNIT_CHARS),
    })
    .optional(),
});
export type TranslationUnit = z.infer<typeof TranslationUnitSchema>;

/** Уже переведённая строка проекта: оригинал и перевод (память переводов). */
export const TranslationMemoryUnitSchema = z.strictObject({
  text: z.string().min(1).max(MAX_UNIT_CHARS),
  translation: z.string().min(1).max(MAX_UNIT_CHARS),
  /** Перевод вставил ИИ и человек его не проверял: образец слабее правки человека. */
  machine: z.boolean().optional(),
  /**
   * Текст самой игры. Дословно он годится только целиком: переводчики игры дописывают в
   * предложение то, что ясно из контекста («Allergic to magic.» → «Гремишка страдает от аллергии
   * на магию.»), поэтому его абзацы и предложения — только примеры для модели.
   */
  game: z.boolean().optional(),
});
export type TranslationMemoryUnit = z.infer<typeof TranslationMemoryUnitSchema>;

export const TranslationResultSchema = z.strictObject({
  status: z.enum(['done', 'cancelled', 'stopped']),
  /** Строк с готовым переводом. */
  translated: z.number().int().nonnegative(),
  /** Строк, которые не удалось перевести. */
  failed: z.number().int().nonnegative(),
  /** У `stopped` — причина. */
  stop: TranslationStopSchema.nullable(),
  /**
   * У `stopped` — что ответил сервис, как есть (обычно по-английски, без секретов): «Thinking
   * level MINIMAL is not supported for this model».
   */
  detail: z.string().max(300).nullable(),
});
export type TranslationResult = z.infer<typeof TranslationResultSchema>;

export const TranslationProgressSchema = z.strictObject({
  jobId: z.uuid(),
  done: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  paused: z.boolean(),
});
export type TranslationProgress = z.infer<typeof TranslationProgressSchema>;

/** Готовые строки пачкой: переводы и строки, которые не удалось перевести. */
export const TranslationUnitsEventSchema = z.strictObject({
  jobId: z.uuid(),
  translated: z.array(z.strictObject({ key: z.string(), text: z.string() })),
  failed: z.array(z.strictObject({ key: z.string(), reason: TranslationFailureSchema })),
});
export type TranslationUnitsEvent = z.infer<typeof TranslationUnitsEventSchema>;
