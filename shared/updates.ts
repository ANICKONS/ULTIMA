// Обновления ULTIMA (этап 8): выпуски из GitHub `ANICKONS/ULTIMA` через electron-updater.
// Состояние ведёт main; окно показывает его и просит проверить, скачать или установить.
import { z } from 'zod';

export const UpdateStateSchema = z.enum([
  /** Разработка: обновляется только установленная ULTIMA. */
  'unsupported',
  /** Ещё не проверяли. */
  'idle',
  'checking',
  /** Установлена последняя версия. */
  'latest',
  /** Есть новая версия, не скачана. */
  'available',
  'downloading',
  /** Скачана и проверена: установится после перезапуска. */
  'ready',
  /** Проверка не удалась. */
  'error',
]);
export type UpdateState = z.infer<typeof UpdateStateSchema>;

export const UpdateStatusSchema = z.strictObject({
  state: UpdateStateSchema,
  /** Установленная версия. */
  current: z.string().max(64),
  /** Новая версия: есть, скачивается или скачана. */
  version: z.string().max(64).nullable(),
  /** «Что нового»: текст выпуска без разметки. */
  notes: z.string().max(8000).nullable(),
  /** Скачивание, байты. */
  progress: z
    .strictObject({ done: z.number().nonnegative(), total: z.number().nonnegative() })
    .nullable(),
  /** Когда последний раз проверяли. */
  checkedAt: z.iso.datetime().nullable(),
  /** Ошибка последней проверки или скачивания: `network` — нет связи с GitHub. */
  error: z.enum(['network', 'failed']).nullable(),
});
export type UpdateStatus = z.infer<typeof UpdateStatusSchema>;
