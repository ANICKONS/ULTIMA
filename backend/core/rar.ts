// Чтение RAR (node-unrar-js, WebAssembly, без внешних программ). Только список и
// распаковка одной выбранной записи: под собственным безопасным именем, а не по пути
// из архива, поэтому `../` и абсолютные пути внутри RAR ничего не дают.
import { mkdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type * as UnrarModule from 'node-unrar-js';
import { AppError, errnoCode, throwIfAborted } from './errors';
import { normalizeArchivePath, type ArchiveEntry } from './archive';
import { assertSafeSegment } from './fs-safe';

/** Модуль с WebAssembly загружается только при первом открытии RAR. */
async function load(): Promise<typeof UnrarModule> {
  return import('node-unrar-js');
}

function rarError(error: unknown, file: string): AppError {
  if (error instanceof AppError) return error;
  if (errnoCode(error) === 'ENOENT')
    return new AppError('NOT_FOUND', 'Archive not found', { file });
  const reason = error instanceof Error ? error.message : String(error);
  if (/password/i.test(reason)) {
    return new AppError('UNSUPPORTED_FORMAT', 'Archive is password protected', {
      reason: 'encrypted',
    });
  }
  return new AppError(
    'UNSUPPORTED_FORMAT',
    'Not a valid rar archive',
    { reason },
    { cause: error },
  );
}

export async function listRar(file: string): Promise<ArchiveEntry[]> {
  const { createExtractorFromFile } = await load();
  try {
    const extractor = await createExtractorFromFile({ filepath: file });
    const entries: ArchiveEntry[] = [];
    for (const header of extractor.getFileList().fileHeaders) {
      if (header.flags.directory) continue;
      const path = normalizeArchivePath(header.name);
      if (path === null) {
        throw new AppError('ARCHIVE_UNSAFE', 'Archive contains an unsafe path', {
          entry: header.name,
        });
      }
      if (header.flags.encrypted) {
        throw new AppError('UNSUPPORTED_FORMAT', 'Archive is password protected', {
          reason: 'encrypted',
        });
      }
      entries.push({ path, size: header.unpSize, compressedSize: header.packSize });
    }
    return entries;
  } catch (error) {
    throw rarError(error, file);
  }
}

/**
 * Распаковывает одну запись `entryPath` в `destinationDir` под именем `fileName`.
 * Возвращает путь к файлу.
 */
export async function extractRarEntry(
  file: string,
  entryPath: string,
  destinationDir: string,
  fileName: string,
  signal?: AbortSignal,
): Promise<string> {
  assertSafeSegment(fileName, 'fileName');
  throwIfAborted(signal);
  await mkdir(destinationDir, { recursive: true });
  const { createExtractorFromFile } = await load();
  try {
    const extractor = await createExtractorFromFile({
      filepath: file,
      targetPath: destinationDir,
      filenameTransform: () => fileName,
    });
    const extracted = extractor.extract({
      files: (header) => normalizeArchivePath(header.name) === entryPath,
    });
    let count = 0;
    for (const item of extracted.files) {
      throwIfAborted(signal);
      if (!item.fileHeader.flags.directory) count += 1;
    }
    const target = join(destinationDir, fileName);
    if (count !== 1 || !(await stat(target)).isFile()) {
      throw new AppError('NOT_FOUND', 'Archive entry not found', { entry: entryPath });
    }
    return target;
  } catch (error) {
    throw rarError(error, file);
  }
}
