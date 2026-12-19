// Загрузка инструментов: только https, таймаут простоя и общий таймаут, отмена,
// проверка размера и SHA-256 до того, как файл появится на месте. Пока файл
// не проверен, он лежит в `<имя>.part` и удаляется при любой ошибке (MSC-4, SEC-5).

import { createHash } from 'node:crypto';
import { mkdir, open, rm, type FileHandle } from 'node:fs/promises';
import { dirname } from 'node:path';
import { renameWithRetry } from '../atomic';
import { AppError, abortError, isAppError, throwIfAborted } from '../errors';
import type { Logger } from '../log-types';

/** То, что нужно загрузчику от ответа: совместимо с `Response` из fetch и `net.fetch`. */
export interface HttpResponse {
  readonly status: number;
  /** Адрес после всех перенаправлений. */
  readonly url: string;
  readonly headers: { get(name: string): string | null };
  readonly body: ReadableStream<Uint8Array> | null;
}

export type HttpTransport = (url: string, init: { signal: AbortSignal }) => Promise<HttpResponse>;

export interface DownloadRequest {
  url: string;
  destination: string;
  sha256: string;
  sizeBytes: number;
  signal?: AbortSignal;
  onProgress?: (received: number, total: number) => void;
  /** Предел на эту загрузку вместо общего: для файлов в гигабайты на медленной сети. */
  totalTimeoutMs?: number;
}

export interface DownloaderOptions {
  transport: HttpTransport;
  log: Logger;
  /** Сколько можно ждать следующий кусок данных. По умолчанию 30 с. */
  idleTimeoutMs?: number;
  /** Предел на всю загрузку. По умолчанию 30 минут. */
  totalTimeoutMs?: number;
}

export interface Downloader {
  download(request: DownloadRequest): Promise<void>;
}

const SHA256 = /^[0-9a-f]{64}$/i;

export function createDownloader(options: DownloaderOptions): Downloader {
  const idleTimeoutMs = options.idleTimeoutMs ?? 30_000;
  const totalTimeoutMs = options.totalTimeoutMs ?? 30 * 60_000;
  // Одна загрузка на файл: повторный запрос того же файла ждёт текущую загрузку.
  const inFlight = new Map<string, { sha256: string; promise: Promise<void> }>();

  async function run(request: DownloadRequest): Promise<void> {
    const url = validate(request);
    throwIfAborted(request.signal);

    const host = url.host;
    const controller = new AbortController();
    // Причина остановки хранится в объекте: её меняют таймеры и обработчик отмены.
    const state: { stopReason: AppError | null } = { stopReason: null };
    const stop = (reason: AppError): void => {
      if (state.stopReason !== null) return;
      state.stopReason = reason;
      controller.abort(reason);
    };
    const onExternalAbort = (): void => {
      stop(abortError());
    };
    request.signal?.addEventListener('abort', onExternalAbort, { once: true });

    let idleTimer: NodeJS.Timeout | undefined;
    const touch = (): void => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        stop(new AppError('NETWORK', 'Download stalled', { host }));
      }, idleTimeoutMs);
    };
    const totalTimer = setTimeout(() => {
      stop(new AppError('NETWORK', 'Download took too long', { host }));
    }, request.totalTimeoutMs ?? totalTimeoutMs);

    const part = `${request.destination}.part`;
    let handle: FileHandle | undefined;
    let completed = false;
    const fail = (error: unknown, fallback: string): AppError =>
      state.stopReason ??
      (isAppError(error) ? error : new AppError('NETWORK', fallback, { host }, { cause: error }));

    try {
      touch();
      let response: HttpResponse;
      try {
        response = await options.transport(url.href, { signal: controller.signal });
      } catch (error) {
        throw fail(error, 'Request failed');
      }

      if (response.status !== 200) {
        throw new AppError('NETWORK', `Server responded with HTTP ${response.status}`, {
          host,
          status: response.status,
        });
      }
      if (response.url !== '' && new URL(response.url).protocol !== 'https:') {
        throw new AppError('INTEGRITY', 'Download was redirected to an insecure address', { host });
      }
      const declared = response.headers.get('content-length');
      if (declared !== null && Number(declared) !== request.sizeBytes) {
        throw new AppError('INTEGRITY', 'Unexpected file size', {
          expected: request.sizeBytes,
          actual: Number(declared),
        });
      }
      if (response.body === null) throw new AppError('NETWORK', 'Empty response', { host });

      await mkdir(dirname(request.destination), { recursive: true });
      handle = await open(part, 'w');
      const hash = createHash('sha256');
      let received = 0;
      const reader = response.body.getReader();

      try {
        for (;;) {
          const chunk = await reader.read().catch((error: unknown) => {
            throw fail(error, 'Connection lost');
          });
          if (chunk.done) break;
          touch();
          received += chunk.value.byteLength;
          if (received > request.sizeBytes) {
            throw new AppError('INTEGRITY', 'File is larger than expected', {
              expected: request.sizeBytes,
            });
          }
          hash.update(chunk.value);
          await handle.write(chunk.value);
          request.onProgress?.(received, request.sizeBytes);
        }
      } finally {
        await reader.cancel().catch(() => undefined);
      }

      if (state.stopReason !== null) throw state.stopReason;
      await handle.sync();
      await handle.close();
      handle = undefined;

      if (received !== request.sizeBytes) {
        throw new AppError('INTEGRITY', 'Download is incomplete', {
          expected: request.sizeBytes,
          actual: received,
        });
      }
      const actual = hash.digest('hex');
      if (actual !== request.sha256.toLowerCase()) {
        throw new AppError('INTEGRITY', 'Checksum mismatch', {
          expected: request.sha256.toLowerCase(),
          actual,
        });
      }

      await renameWithRetry(part, request.destination);
      completed = true;
      options.log.info('Downloaded', host, request.sizeBytes, 'bytes');
    } catch (error) {
      const reason = fail(error, 'Download failed');
      options.log.warn('Download failed', host, reason.code, reason.message);
      throw reason;
    } finally {
      clearTimeout(idleTimer);
      clearTimeout(totalTimer);
      request.signal?.removeEventListener('abort', onExternalAbort);
      controller.abort();
      if (handle !== undefined) await handle.close().catch(() => undefined);
      if (!completed) await rm(part, { force: true });
    }
  }

  return {
    download(request) {
      const key = request.destination.toLowerCase();
      const current = inFlight.get(key);
      if (current !== undefined) {
        if (current.sha256 !== request.sha256.toLowerCase()) {
          return Promise.reject(
            new AppError('CONFLICT', 'Another download is writing the same file', {
              destination: request.destination,
            }),
          );
        }
        return current.promise;
      }
      const promise = run(request).finally(() => {
        inFlight.delete(key);
      });
      inFlight.set(key, { sha256: request.sha256.toLowerCase(), promise });
      return promise;
    },
  };
}

function validate(request: DownloadRequest): URL {
  if (!SHA256.test(request.sha256)) {
    throw new AppError('VALIDATION', 'Expected SHA-256 is invalid');
  }
  if (!Number.isSafeInteger(request.sizeBytes) || request.sizeBytes <= 0) {
    throw new AppError('VALIDATION', 'Expected size is invalid');
  }
  if (!URL.canParse(request.url)) throw new AppError('VALIDATION', 'Download URL is invalid');
  const url = new URL(request.url);
  if (url.protocol !== 'https:') {
    throw new AppError('VALIDATION', 'Only https downloads are allowed', { url: request.url });
  }
  return url;
}
