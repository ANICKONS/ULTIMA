// Журнал переводов сборки: `journal.jsonl`, одна запись — строка JSON, только дописывается.
// Многочасовой перевод сохраняется пачка за пачкой: сбой или выход теряют не больше одной
// пачки, оборванная последняя строка при чтении пропускается. Действует последняя запись
// по contentuid. Перевод относится к хэшу английского текста (`hash`): текст изменился в
// новой ревизии сборки — перевод устарел, но остаётся образцом, а английский, под который он
// сделан (`source`), виден при проверке.
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { z } from 'zod';
import { TranslationFailureSchema } from '@shared/translation';
import { writeFileAtomic } from '../../core/atomic';
import { errnoCode } from '../../core/errors';

/**
 * `native` — человек оставил перевод мода, `reviewed` — проверил машинный перевод. Запись без
 * перевода и без причины неудачи (`f`) — человек вернул строку в очередь.
 */
export const JournalOriginSchema = z.enum([
  'official',
  'memory',
  'ai',
  'manual',
  'reviewed',
  'native',
]);
export type JournalOrigin = z.infer<typeof JournalOriginSchema>;

const RecordSchema = z.strictObject({
  /** contentuid. */
  k: z.string().min(1),
  /** Хэш английского текста, под который сделан перевод. */
  h: z.string(),
  /** Этот английский текст. */
  s: z.string(),
  /** Перевод; `null` — перевести не удалось (`f`). */
  t: z.string().nullable(),
  o: JournalOriginSchema,
  f: TranslationFailureSchema.optional(),
  /** Движок (`google`, имя модели). */
  e: z.string().max(200).optional(),
  /**
   * Перевод исправлен: `fix` — «Исправить» (без движка), `ai` — «Исправить с ИИ». Переносится,
   * когда человек оставляет черновик; его правка — уже не исправление.
   */
  r: z.enum(['fix', 'ai']).optional(),
  ts: z.number(),
});
export type JournalRecord = z.infer<typeof RecordSchema>;
/** `ts` — только для строк из паспорта перевода: их время сохраняется. */
export type JournalInput = Omit<JournalRecord, 'ts'> & { ts?: number };

export interface Journal {
  /** Последняя запись по каждому contentuid. */
  load(): Promise<ReadonlyMap<string, JournalRecord>>;
  /** Дописать записи (по очереди, одним вызовом записи на пачку). */
  append(records: readonly JournalInput[]): Promise<void>;
  /** Растёт с каждой записью: по нему кэш состояния строк узнаёт, что журнал изменился. */
  readonly revision: number;
}

/** Повторов в файле больше, чем записей, вдвое — файл переписывается без них. */
const COMPACT_RATIO = 2;
const COMPACT_MIN_LINES = 1_000;

export function createJournal(file: string, now: () => number = Date.now): Journal {
  let cache: Map<string, JournalRecord> | null = null;
  let revision = 0;
  let queue: Promise<unknown> = Promise.resolve();

  async function read(): Promise<Map<string, JournalRecord>> {
    let text: string;
    try {
      text = await readFile(file, 'utf8');
    } catch (error) {
      if (errnoCode(error) === 'ENOENT') return new Map();
      throw error;
    }
    const records = new Map<string, JournalRecord>();
    let lines = 0;
    for (const line of text.split('\n')) {
      if (line.trim() === '') continue;
      lines += 1;
      try {
        const parsed = RecordSchema.safeParse(JSON.parse(line));
        if (parsed.success) records.set(parsed.data.k, parsed.data);
      } catch {
        // Оборванная строка после сбоя.
      }
    }
    if (lines >= COMPACT_MIN_LINES && lines > records.size * COMPACT_RATIO) {
      await writeFileAtomic(file, serialize([...records.values()]));
    }
    return records;
  }

  const serialize = (records: readonly JournalRecord[]): string =>
    records.map((record) => `${JSON.stringify(record)}\n`).join('');

  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const next = queue.then(task);
    queue = next.catch(() => undefined);
    return next;
  };

  return {
    load: () =>
      serial(async () => {
        cache ??= await read();
        return cache;
      }),
    append: (inputs) =>
      serial(async () => {
        if (inputs.length === 0) return;
        cache ??= await read();
        const ts = now();
        const records = inputs.map((input) => ({ ...input, ts: input.ts ?? ts }));
        await mkdir(dirname(file), { recursive: true });
        await appendFile(file, serialize(records), 'utf8');
        for (const record of records) cache.set(record.k, record);
        revision += 1;
      }),
    get revision() {
      return revision;
    },
  };
}
