// Исходник мода → файл мода. Пак или dll берутся как есть; из zip и rar распаковывается
// одна запись с нужным расширением. Если таких записей несколько, ULTIMA не выбирает
// молча первую (BG3-15, MSC-3), а возвращает список: выбор делает пользователь.
import { join } from 'node:path';
import type { SourceFormat } from '@shared/projects';
import { extractZip, listZip, type ArchiveEntry } from '../../core/archive';
import { AppError } from '../../core/errors';
import { extractRarEntry, listRar } from '../../core/rar';

export interface ModFile {
  /** Путь к файлу мода на диске (исходник или распакованная копия во временной папке). */
  path: string;
  /** Запись в архиве или `null`. */
  entry: string | null;
}

function pickEntry(
  entries: readonly ArchiveEntry[],
  extensions: readonly string[],
  wanted: string | null,
  sourcePath: string,
): string {
  const candidates = entries
    .map((entry) => entry.path)
    .filter((path) => extensions.some((extension) => path.toLowerCase().endsWith(extension)));
  if (wanted !== null) {
    if (!candidates.includes(wanted))
      throw new AppError('NOT_FOUND', 'Archive entry not found', { entry: wanted });
    return wanted;
  }
  if (candidates.length === 0) {
    throw new AppError('UNSUPPORTED_FORMAT', 'Archive has no mod file', {
      reason: 'no-mod-file',
      extensions,
    });
  }
  if (candidates.length > 1) {
    throw new AppError('ARCHIVE_AMBIGUOUS', 'Archive has several mod files', {
      path: sourcePath,
      entries: candidates.slice(0, 50),
    });
  }
  return candidates[0] ?? '';
}

export async function resolveModFile(input: {
  sourcePath: string;
  format: SourceFormat;
  entry: string | null;
  extensions: readonly string[];
  tempDir: string;
  signal?: AbortSignal;
}): Promise<ModFile> {
  const { sourcePath, format, extensions, tempDir } = input;
  if (format === 'zip') {
    const entry = pickEntry(await listZip(sourcePath), extensions, input.entry, sourcePath);
    const extension = extensions.find((item) => entry.toLowerCase().endsWith(item)) ?? '';
    const fileName = `mod${extension}`;
    const destination = join(tempDir, 'archive');
    await extractZip(sourcePath, destination, {
      select: (path) => (path === entry ? fileName : null),
      ...(input.signal === undefined ? {} : { signal: input.signal }),
    });
    return { path: join(destination, fileName), entry };
  }
  if (format === 'rar') {
    const entry = pickEntry(await listRar(sourcePath), extensions, input.entry, sourcePath);
    const extension = extensions.find((item) => entry.toLowerCase().endsWith(item)) ?? '';
    const path = await extractRarEntry(
      sourcePath,
      entry,
      join(tempDir, 'archive'),
      `mod${extension}`,
      input.signal,
    );
    return { path, entry };
  }
  return { path: sourcePath, entry: null };
}
