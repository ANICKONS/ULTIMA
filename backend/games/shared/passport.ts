// Паспорт перевода сборки: файл внутри пака перевода, по которому любая ULTIMA продолжает этот
// перевод на своей сборке. Кто, под какую ревизию и под какой английский текст перевёл каждую
// строку: новая ревизия сборки сразу показывает, что изменилось, а обновление собирается тем же
// модом (UUID, папка, имя). Игра файл не читает.
import { z } from 'zod';
import { ModpackOriginSchema } from '@shared/modpacks';

export const PASSPORT_FORMAT = 'ultima-modpack-translation';
/** Путь внутри папки модуля: `Mods/<Folder>/ULTIMA/translation.json`. */
export const PASSPORT_FILE = 'ULTIMA/translation.json';

export const ModpackPassportSchema = z.strictObject({
  format: z.literal(PASSPORT_FORMAT),
  version: z.literal(1),
  /** Язык перевода (`ru`). */
  language: z.string().min(1).max(20),
  /** Сборка, для которой сделан перевод (имя профиля). */
  modpack: z.string().max(200),
  pack: z.strictObject({
    name: z.string().min(1).max(200),
    folder: z.string().min(1).max(200),
    uuid: z.uuid(),
    build: z.number().int().nonnegative(),
    /** Ревизия сборки (коллекции); `null` — не указана. */
    revision: z.number().int().min(0).max(0xffff).nullable(),
  }),
  author: z.string().max(200),
  createdAt: z.iso.datetime(),
  /** Движки перевода: строки ссылаются на них по номеру. */
  engines: z.array(z.string().max(200)),
  /**
   * Строки: contentuid, хэш английского текста, сам этот текст, перевод, источник перевода,
   * номер движка (`-1` — нет) и время перевода (мс).
   */
  entries: z.array(
    z.tuple([
      z.string().min(1),
      z.string(),
      z.string(),
      z.string(),
      ModpackOriginSchema,
      z.number().int().min(-1),
      z.number(),
    ]),
  ),
});
export type ModpackPassport = z.infer<typeof ModpackPassportSchema>;
export type PassportEntry = ModpackPassport['entries'][number];

/** Паспорт из текста файла; не паспорт или другой формат — `null`. */
export function parsePassport(text: string): ModpackPassport | null {
  try {
    const parsed = ModpackPassportSchema.safeParse(JSON.parse(text.replace(/^\uFEFF/, '')));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
