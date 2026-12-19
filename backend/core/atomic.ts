// Атомарная запись: файл либо старый, либо новый целиком, без обрезанного JSON
// после сбоя. Повреждённый файл не перезаписывается молча, а уходит в карантин (DATA-6).

import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import type { z } from 'zod';
import { AppError, errnoCode } from './errors';

/** Антивирус и индексатор Windows ненадолго держат свежие файлы: повторяем rename. */
const RENAME_RETRY_CODES = new Set(['EPERM', 'EACCES', 'EBUSY']);
const RENAME_ATTEMPTS = 8;

export async function renameWithRetry(from: string, to: string): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      const code = errnoCode(error);
      if (code === undefined || !RENAME_RETRY_CODES.has(code)) throw error;
      if (attempt >= RENAME_ATTEMPTS) {
        throw new AppError(
          'FILE_LOCKED',
          'File is locked by another program',
          { path: to },
          {
            cause: error,
          },
        );
      }
      await new Promise((done) => setTimeout(done, attempt * 25));
    }
  }
}

export async function writeFileAtomic(target: string, data: string | Uint8Array): Promise<void> {
  const dir = dirname(target);
  await mkdir(dir, { recursive: true });
  const temp = join(dir, `.${basename(target)}.${randomUUID()}.tmp`);

  try {
    const handle = await open(temp, 'wx');
    try {
      await handle.writeFile(data);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await renameWithRetry(temp, target);
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
}

export async function writeJsonAtomic(target: string, value: unknown): Promise<void> {
  await writeFileAtomic(target, `${JSON.stringify(value, null, 2)}\n`);
}

export type RawJsonReadResult =
  | { status: 'ok'; value: unknown }
  | { status: 'missing' }
  | { status: 'corrupt'; quarantinedTo: string; reason: string };

/**
 * Читает JSON без проверки схемой. В карантин уходит только файл, который не разбирается
 * как JSON: запись старой или новой версии схемы остаётся на месте, её мигрирует вызывающий.
 */
export async function readJsonRaw(
  file: string,
  now: () => Date = () => new Date(),
): Promise<RawJsonReadResult> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if (errnoCode(error) === 'ENOENT') return { status: 'missing' };
    throw error;
  }
  try {
    return { status: 'ok', value: JSON.parse(text.replace(/^\uFEFF/, '')) as unknown };
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Invalid JSON';
    const quarantinedTo = quarantinePath(file, now());
    await renameWithRetry(file, quarantinedTo);
    return { status: 'corrupt', quarantinedTo, reason };
  }
}

function quarantinePath(file: string, date: Date): string {
  const stamp = date.toISOString().replace(/[:.]/g, '-');
  const extension = extname(file);
  return join(dirname(file), `${basename(file, extension)}.corrupt-${stamp}${extension}`);
}

export type JsonReadResult<T> =
  | { status: 'ok'; value: T }
  | { status: 'missing' }
  | { status: 'corrupt'; quarantinedTo: string; reason: string };

/**
 * Читает JSON и проверяет схемой. Файл, который не читается или не проходит схему,
 * переименовывается в `<имя>.corrupt-<время><расширение>` и остаётся для разбора.
 */
export async function readJsonFile<T>(
  file: string,
  schema: z.ZodType<T>,
  now: () => Date = () => new Date(),
): Promise<JsonReadResult<T>> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if (errnoCode(error) === 'ENOENT') return { status: 'missing' };
    throw error;
  }

  let reason: string;
  try {
    const parsed = schema.safeParse(JSON.parse(text.replace(/^\uFEFF/, '')));
    if (parsed.success) return { status: 'ok', value: parsed.data };
    reason = parsed.error.issues
      .slice(0, 5)
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ');
  } catch (error) {
    reason = error instanceof Error ? error.message : 'Invalid JSON';
  }

  const stamp = now().toISOString().replace(/[:.]/g, '-');
  const extension = extname(file);
  const quarantinedTo = join(
    dirname(file),
    `${basename(file, extension)}.corrupt-${stamp}${extension}`,
  );
  await renameWithRetry(file, quarantinedTo);
  return { status: 'corrupt', quarantinedTo, reason };
}
