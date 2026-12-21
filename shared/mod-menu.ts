// Меню настроек мода (BG3: MCM, Mod Configuration Menu): где в нём строка. По этому строки
// меню показываются отдельно от текстов мода, в порядке самого меню и с подписью, что это за
// поле (название настройки, подсказка, вариант списка).
import { z } from 'zod';

/** Элемент меню: сам мод (его описание), вкладка, раздел или настройка. */
export const MenuItemKindSchema = z.enum(['mod', 'tab', 'section', 'setting']);
export type MenuItemKind = z.infer<typeof MenuItemKindSchema>;

/**
 * Поле элемента: имя, описание, подсказка, вариант списка, подпись кнопки и окно подтверждения
 * у кнопки (заголовок, текст, «да» и «нет»).
 */
export const MenuFieldSchema = z.enum([
  'name',
  'description',
  'tooltip',
  'choice',
  'label',
  'confirm-title',
  'confirm-message',
  'confirm-ok',
  'confirm-cancel',
]);
export type MenuField = z.infer<typeof MenuFieldSchema>;

export const MenuPlaceSchema = z.strictObject({
  kind: MenuItemKindSchema,
  /** Ключ элемента: у полей одной настройки (вкладки, раздела) он один. */
  item: z.string().min(1),
  /** Имя элемента в оригинале; у мода — `null`. */
  name: z.string().nullable(),
  /** Вкладки и разделы над элементом, по порядку (имена в оригинале). */
  path: z.array(z.string()),
  /**
   * Что каждое из `path` — вкладка или раздел (тот же порядок). Нет — данные старше этого поля:
   * подпись без вида.
   */
  pathKinds: z.array(z.enum(['tab', 'section'])).optional(),
  field: MenuFieldSchema,
  /** Вариант списка: номер с 1 и сколько их всего. */
  choice: z
    .strictObject({ index: z.number().int().positive(), count: z.number().int().positive() })
    .optional(),
  /** Номер поля в порядке меню. */
  order: z.number().int().nonnegative(),
  /**
   * В файле меню мода у поля нет хэндла (кода перевода): перевести его можно, только положив в
   * пак свой файл меню, а такой пак игра в списке модов не показывает. Хэндл может добавить
   * автор мода (`MenuAuthorRequest`).
   */
  noHandle: z.literal(true).optional(),
});
export type MenuPlace = z.infer<typeof MenuPlaceSchema>;

/**
 * Просьба к автору мода добавить хэндлы в файл меню: письмо (по-английски) и сколько строк
 * без хэндла. Сам исправленный файл сохраняется отдельно (`projects:saveMenuFile`).
 */
export const MenuAuthorRequestSchema = z.strictObject({
  /** Папка мода (`Mods/<папка>/`): по ней сохраняется его файл меню. */
  owner: z.string().min(1),
  /** Имя мода. */
  mod: z.string(),
  /** Строк меню без хэндла. */
  strings: z.number().int().positive(),
  letter: z.string(),
});
export type MenuAuthorRequest = z.infer<typeof MenuAuthorRequestSchema>;
