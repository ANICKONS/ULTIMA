// Чтение zip-архивов потоком (yauzl), без распаковки целиком в память.
// Защита: пути вида `../`, `C:\`, `/abs`, символические ссылки и «zip-бомбы»
// отклоняются до записи на диск (ARCHIVE_UNSAFE).

import { createWriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { open as openYauzl, type Entry, type ZipFile } from 'yauzl';
import { AppError, abortError, errnoCode, throwIfAborted } from './errors';
import { resolveInside } from './fs-safe';

export interface ArchiveEntry {
  /** Путь внутри архива с прямыми слэшами, без `.` и пустых сегментов. */
  path: string;
  size: number;
  compressedSize: number;
}

export interface ArchiveLimits {
  maxEntries: number;
  maxTotalBytes: number;
  maxEntryBytes: number;
}

export const DEFAULT_ARCHIVE_LIMITS: Readonly<ArchiveLimits> = {
  maxEntries: 20_000,
  maxTotalBytes: 4 * 1024 ** 3,
  maxEntryBytes: 2 * 1024 ** 3,
};

export interface ExtractOptions {
  /**
   * Выбор и переименование записей: путь внутри папки назначения или `null`,
   * чтобы пропустить запись. По умолчанию распаковывается всё как есть.
   */
  select?: (entryPath: string) => string | null;
  signal?: AbortSignal;
  limits?: Partial<ArchiveLimits>;
  /** После каждой записи и внутри больших записей — каждые `PROGRESS_STEP` байт. */
  onProgress?: (bytes: number, total: number) => void;
}

/** Шаг прогресса внутри записи: файл в сотни мегабайт не стоит на месте, а событий немного. */
const PROGRESS_STEP = 8 * 1024 * 1024;

export interface ExtractResult {
  /** Пути распакованных файлов относительно папки назначения. */
  files: string[];
  bytes: number;
}

const S_IFMT = 0o170000;
const S_IFLNK = 0o120000;

/**
 * Нормализует путь записи архива. `null` — путь опасен: абсолютный, с буквой диска,
 * с `..`, с управляющими символами или пустой.
 */
export function normalizeArchivePath(raw: string): string | null {
  const unified = raw.replace(/\\/g, '/');
  // eslint-disable-next-line no-control-regex -- управляющие символы в именах запрещены
  if (/[\u0000-\u001f]/.test(unified)) return null;
  if (unified.startsWith('/') || /^[a-zA-Z]:/.test(unified)) return null;

  const segments = unified.split('/').filter((segment) => segment !== '' && segment !== '.');
  if (segments.length === 0 || segments.includes('..')) return null;
  return segments.join('/');
}

export async function listZip(
  file: string,
  limits?: Partial<ArchiveLimits>,
): Promise<ArchiveEntry[]> {
  const effective = { ...DEFAULT_ARCHIVE_LIMITS, ...limits };
  const zip = await openZip(file);
  const entries: ArchiveEntry[] = [];
  let total = 0;
  try {
    for (let entry = await nextEntry(zip); entry !== null; entry = await nextEntry(zip)) {
      const item = describeEntry(entry);
      if (item === null) continue;
      entries.push(item);
      total += item.size;
      checkLimits(entries.length, item.size, total, effective);
    }
  } finally {
    zip.close();
  }
  return entries;
}

export async function extractZip(
  file: string,
  destination: string,
  options: ExtractOptions = {},
): Promise<ExtractResult> {
  const limits = { ...DEFAULT_ARCHIVE_LIMITS, ...options.limits };
  const select = options.select ?? ((path: string) => path);

  // Первый проход: проверка путей и объявленных размеров до записи на диск.
  const plan = (await listZip(file, limits))
    .map((entry) => ({ entry, target: select(entry.path) }))
    .filter((item): item is { entry: ArchiveEntry; target: string } => item.target !== null);
  const total = plan.reduce((sum, item) => sum + item.entry.size, 0);
  const targets = new Map(plan.map((item) => [item.entry.path, item.target]));

  throwIfAborted(options.signal);
  const zip = await openZip(file);
  const files: string[] = [];
  let bytes = 0;
  try {
    for (let entry = await nextEntry(zip); entry !== null; entry = await nextEntry(zip)) {
      throwIfAborted(options.signal);
      const item = describeEntry(entry);
      const relative = item === null ? undefined : targets.get(item.path);
      if (item === null || relative === undefined) continue;

      const target = resolveInside(destination, relative);
      await mkdir(dirname(target), { recursive: true });
      const source = await openReadStream(zip, entry);
      const before = bytes;
      let streamed = 0;
      let reported = 0;
      const counter = new Transform({
        transform(chunk: Buffer, _encoding, done) {
          streamed += chunk.length;
          if (streamed - reported >= PROGRESS_STEP) {
            reported = streamed;
            options.onProgress?.(before + Math.min(streamed, item.size), total);
          }
          done(null, chunk);
        },
      });
      try {
        await pipeline(
          source,
          counter,
          createWriteStream(target),
          ...(options.signal === undefined ? [] : [{ signal: options.signal }]),
        );
      } catch (error) {
        throwIfAborted(options.signal);
        throw new AppError(
          'UNSUPPORTED_FORMAT',
          'Archive entry is damaged',
          { entry: item.path },
          {
            cause: error,
          },
        );
      }
      files.push(relative);
      bytes += item.size;
      options.onProgress?.(bytes, total);
    }
  } finally {
    zip.close();
  }
  return { files, bytes };
}

function describeEntry(entry: Entry): ArchiveEntry | null {
  if (entry.fileName.endsWith('/') || entry.fileName.endsWith('\\')) return null;
  const path = normalizeArchivePath(entry.fileName);
  if (path === null) {
    throw new AppError('ARCHIVE_UNSAFE', 'Archive contains an unsafe path', {
      entry: entry.fileName,
    });
  }
  if (((entry.externalFileAttributes >>> 16) & S_IFMT) === S_IFLNK) {
    throw new AppError('ARCHIVE_UNSAFE', 'Archive contains a symbolic link', { entry: path });
  }
  return { path, size: entry.uncompressedSize, compressedSize: entry.compressedSize };
}

function checkLimits(count: number, size: number, total: number, limits: ArchiveLimits): void {
  if (count > limits.maxEntries) {
    throw new AppError('ARCHIVE_UNSAFE', 'Archive has too many entries', {
      limit: limits.maxEntries,
    });
  }
  if (size > limits.maxEntryBytes || total > limits.maxTotalBytes) {
    throw new AppError('ARCHIVE_UNSAFE', 'Archive is too large when unpacked', {
      limit: Math.min(limits.maxEntryBytes, limits.maxTotalBytes),
    });
  }
}

function openZip(file: string): Promise<ZipFile> {
  return new Promise((resolvePromise, rejectPromise) => {
    openYauzl(
      file,
      {
        lazyEntries: true,
        autoClose: false,
        decodeStrings: true,
        validateEntrySizes: true,
        strictFileNames: false,
      },
      (error, zip) => {
        if (error === null) resolvePromise(zip);
        else rejectPromise(zipError(file, error));
      },
    );
  });
}

function nextEntry(zip: ZipFile): Promise<Entry | null> {
  return new Promise((resolvePromise, rejectPromise) => {
    const cleanup = (): void => {
      zip.off('entry', onEntry);
      zip.off('end', onEnd);
      zip.off('error', onError);
    };
    const onEntry = (entry: Entry): void => {
      cleanup();
      resolvePromise(entry);
    };
    const onEnd = (): void => {
      cleanup();
      resolvePromise(null);
    };
    const onError = (error: Error): void => {
      cleanup();
      rejectPromise(zipError('', error));
    };
    zip.on('entry', onEntry);
    zip.on('end', onEnd);
    zip.on('error', onError);
    zip.readEntry();
  });
}

function openReadStream(zip: ZipFile, entry: Entry): Promise<Readable> {
  return new Promise((resolvePromise, rejectPromise) => {
    zip.openReadStream(entry, (error, stream) => {
      if (error === null) resolvePromise(stream);
      else rejectPromise(zipError('', error));
    });
  });
}

function zipError(file: string, error: Error): AppError {
  if (error instanceof AppError) return error;
  if (errnoCode(error) === 'ENOENT')
    return new AppError('NOT_FOUND', 'Archive not found', { file });
  if (/absolute path|invalid relative path|invalid characters in fileName/i.test(error.message)) {
    return new AppError('ARCHIVE_UNSAFE', 'Archive contains an unsafe path', {
      reason: error.message,
    });
  }
  if (error.name === 'AbortError') return abortError();
  return new AppError(
    'UNSUPPORTED_FORMAT',
    'Not a valid zip archive',
    { reason: error.message },
    {
      cause: error,
    },
  );
}
