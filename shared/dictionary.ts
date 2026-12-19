// Словарь игры (этап 7, вторая часть): официальные термины из файлов самой игры и термины
// пользователя. Решения владельца: свой словарь, собранный из официальных данных игры (пока
// английский → русский); термин пользователя побеждает официальный.
import { z } from 'zod';

/** Что это за термин в игре: из какого раздела данных он пришёл. */
export const TermKindSchema = z.enum([
  'spell',
  'status',
  'passive',
  'interrupt',
  'class',
  'feat',
  'feature',
  'resource',
]);
export type TermKind = z.infer<typeof TermKindSchema>;

export const TermOriginSchema = z.enum(['official', 'user']);
export type TermOrigin = z.infer<typeof TermOriginSchema>;

/** Официальный термин: имя из данных игры (DisplayName заклинаний, состояний, классов…). */
export const OfficialNameSchema = z.strictObject({
  source: z.string().min(1),
  target: z.string().min(1),
  kinds: z.array(TermKindSchema),
  /**
   * В середине предложения официальный перевод пишет термин со строчной буквы
   * («получаете устойчивость»), по счёту в текстах игры.
   */
  lower: z.boolean(),
});
export type OfficialName = z.infer<typeof OfficialNameSchema>;

/**
 * 2 — добавлены тексты описаний игры (`texts`); 3 — слова в тегах в начальной форме.
 * Словари прежних версий читаются, но устарели и собираются заново.
 */
export const OFFICIAL_DICTIONARY_VERSION = 3;

/** Официальный словарь, собранный из файлов игры на этом компьютере. */
export const OfficialDictionarySchema = z.strictObject({
  version: z.union([z.literal(1), z.literal(2), z.literal(OFFICIAL_DICTIONARY_VERSION)]),
  language: z.string(),
  builtAt: z.iso.datetime(),
  /** Размеры и время изменения файлов игры: изменились — словарь устарел. */
  fingerprint: z.string(),
  names: z.array(OfficialNameSchema),
  /**
   * Слова внутри тегов по ключу тега (BG3 — Tooltip у LSTag) и их перевод в официальном
   * тексте, в начальной форме: `LongRest` → `long rest` → «долгий отдых» (модель склоняет его
   * по предложению). Причастия и прилагательные — в форме из текста: `blinded` → «ослеплен».
   */
  tags: z.record(z.string(), z.record(z.string(), z.string())),
  /**
   * Тексты описаний игры (заклинания, состояния, умения, черты, подсказки — то, на что
   * ссылаются Stats и описания классов): `[английский, перевод]`. Память переводов берёт их
   * образцом — одинаковые с игрой предложения переводятся как в игре. Диалогов здесь нет.
   */
  texts: z.array(z.tuple([z.string(), z.string()])).default([]),
  /**
   * Откуда словарь: собран из игры на этом компьютере или импортирован из файла (у кого игры
   * нет). Импортированный не устаревает и сам не пересобирается.
   */
  origin: z.enum(['game', 'import']).optional(),
});
export type OfficialDictionary = z.infer<typeof OfficialDictionarySchema>;

const TermText = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((value) => !/[<>\r\n]/.test(value), 'No markup or line breaks');

export const UserTermSchema = z.strictObject({
  id: z.uuid(),
  source: TermText,
  target: TermText,
  note: z.string().trim().max(500),
  updatedAt: z.iso.datetime(),
});
export type UserTerm = z.infer<typeof UserTermSchema>;

export const UserTermInputSchema = z.strictObject({
  /** Нет — новый термин. */
  id: z.uuid().optional(),
  source: TermText,
  target: TermText,
  note: z.string().trim().max(500).default(''),
});
export type UserTermInput = z.input<typeof UserTermInputSchema>;

export const UserDictionarySchema = z.strictObject({
  version: z.literal(1),
  terms: z.array(UserTermSchema),
});
export type UserDictionary = z.infer<typeof UserDictionarySchema>;

/** Состояние официального словаря. */
export const OfficialStateSchema = z.enum([
  /** Собран и совпадает с файлами игры. */
  'ready',
  /** Игра или ULTIMA обновились после сборки: стоит собрать заново. */
  'outdated',
  /** Ещё не собран, но собрать можно. */
  'missing',
  /** Собрать нельзя: нет папки игры или Divine. */
  'unavailable',
]);
export type OfficialState = z.infer<typeof OfficialStateSchema>;

export const DictionaryStatusSchema = z.strictObject({
  language: z.string(),
  /** Игра даёт официальный перевод на этот язык. */
  supported: z.boolean(),
  official: z.strictObject({
    state: OfficialStateSchema,
    /** Почему собрать нельзя. */
    reason: z.enum(['no-game', 'no-tool']).nullable(),
    /** Словарь импортирован из файла, а не собран из игры. */
    imported: z.boolean().default(false),
    builtAt: z.iso.datetime().nullable(),
    names: z.number().int().nonnegative(),
    tags: z.number().int().nonnegative(),
    texts: z.number().int().nonnegative(),
  }),
  user: z.number().int().nonnegative(),
});
export type DictionaryStatus = z.infer<typeof DictionaryStatusSchema>;

/** Строка списка словаря. */
export const DictionaryEntrySchema = z.strictObject({
  source: z.string(),
  target: z.string(),
  origin: TermOriginSchema,
  kinds: z.array(TermKindSchema),
  /** Термин пользователя: id и заметка. */
  id: z.string().nullable(),
  note: z.string(),
  /** У термина пользователя: официальный перевод, который он заменяет. */
  replaces: z.string().nullable(),
});
export type DictionaryEntry = z.infer<typeof DictionaryEntrySchema>;

/** Термин, найденный в строке. */
export const TermMatchSchema = z.strictObject({
  /** Как термин записан в строке. */
  source: z.string(),
  /** Перевод, обычно в начальной форме: модель склоняет его по предложению. */
  target: z.string(),
  origin: TermOriginSchema,
  /** Термин стоит внутри тега игры (LSTag): перевод — слово из того же тега в официальном тексте. */
  tagged: z.boolean(),
});
export type TermMatch = z.infer<typeof TermMatchSchema>;

/** Файл словаря, которым делятся переводчики (решение владельца: без текстов описаний игры). */
export const DICTIONARY_FILE_FORMAT = 'ultima-dictionary';
export const DictionaryFileSchema = z.strictObject({
  format: z.literal(DICTIONARY_FILE_FORMAT),
  version: z.literal(1),
  /** Игра и язык: словарь другой игры или языка не импортируется. */
  game: z.string(),
  language: z.string(),
  exportedAt: z.iso.datetime(),
  /** Термины пользователя. */
  terms: z
    .array(
      z.strictObject({
        source: TermText,
        target: TermText,
        note: z.string().trim().max(500).default(''),
      }),
    )
    .max(100_000),
  /** Официальные названия и слова тегов из игры (без текстов описаний); нет — `null`. */
  official: z
    .strictObject({
      names: z.array(OfficialNameSchema).max(200_000),
      tags: z.record(z.string(), z.record(z.string(), z.string())),
    })
    .nullable(),
});
export type DictionaryFile = z.infer<typeof DictionaryFileSchema>;

/** Итог импорта словаря. */
export const DictionaryImportResultSchema = z.strictObject({
  /** Новых терминов. */
  added: z.number().int().nonnegative(),
  /** Такие же уже были. */
  same: z.number().int().nonnegative(),
  /** У вас этот термин переведён иначе: оставлен ваш перевод. */
  kept: z.number().int().nonnegative(),
  /** Импортировано официальных названий (0 — их нет в файле или есть собранные из игры). */
  names: z.number().int().nonnegative(),
  /** Официальные названия в файле есть, но у вас словарь собран из своей игры: он главнее. */
  officialSkipped: z.boolean(),
});
export type DictionaryImportResult = z.infer<typeof DictionaryImportResultSchema>;
