import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  startHttpsServer,
  serveBuffer,
  type TestHttpsServer,
} from '../../../tests/helpers/https-server';
import { createMemoryLogger, createTempDir } from '../../../tests/helpers/temp';
import { createDownloader, type HttpTransport } from './download';

const payload = Buffer.from('ULTIMA tool binary '.repeat(4096));
const sha256 = createHash('sha256').update(payload).digest('hex');

let temp: Awaited<ReturnType<typeof createTempDir>>;
let server: TestHttpsServer;

beforeEach(async () => {
  temp = await createTempDir();
  server = await startHttpsServer({
    '/tool.bin': serveBuffer(payload),
    '/wrong.bin': serveBuffer(Buffer.from(payload).fill(0x41, 0, 10)),
    '/short-header.bin': (_request, response) => {
      response.writeHead(200, { 'content-length': payload.length - 1 });
      response.end(payload.subarray(0, payload.length - 1));
    },
    '/oversized.bin': (_request, response) => {
      response.writeHead(200);
      response.end(Buffer.concat([payload, Buffer.from('extra')]));
    },
    '/drop.bin': (_request, response) => {
      response.writeHead(200, { 'content-length': payload.length });
      response.write(payload.subarray(0, 1000));
      setTimeout(() => response.socket?.destroy(), 50);
    },
    '/stall.bin': (_request, response) => {
      response.writeHead(200, { 'content-length': payload.length });
      response.write(payload.subarray(0, 1000));
    },
    '/missing.bin': (_request, response) => {
      response.writeHead(404).end();
    },
    '/slow.bin': (_request, response) => {
      response.writeHead(200, { 'content-length': payload.length });
      let offset = 0;
      const timer = setInterval(() => {
        response.write(payload.subarray(offset, offset + 4096));
        offset += 4096;
        if (offset >= payload.length) {
          clearInterval(timer);
          response.end();
        }
      }, 20);
      response.on('close', () => {
        clearInterval(timer);
      });
    },
  });
});

afterEach(async () => {
  await server.close();
  await temp.cleanup();
});

function downloader(options: { idleTimeoutMs?: number; transport?: HttpTransport } = {}) {
  return createDownloader({
    transport: options.transport ?? server.transport,
    log: createMemoryLogger(),
    idleTimeoutMs: options.idleTimeoutMs ?? 5000,
  });
}

const destination = (): string => join(temp.dir, 'tools', 'tool.bin');
const request = (path: string) => ({
  url: server.url(path),
  destination: destination(),
  sha256,
  sizeBytes: payload.length,
});

describe('download', () => {
  it('скачивает файл, проверяет SHA-256 и сообщает прогресс', async () => {
    const progress: number[] = [];
    await downloader().download({
      ...request('/tool.bin'),
      onProgress: (received) => progress.push(received),
    });

    expect(await readFile(destination())).toEqual(payload);
    expect(progress.at(-1)).toBe(payload.length);
    expect(await readdir(join(temp.dir, 'tools'))).toEqual(['tool.bin']);
  });

  it('неверный хэш — INTEGRITY, на месте ничего нет и .part удалён', async () => {
    await expect(downloader().download(request('/wrong.bin'))).rejects.toMatchObject({
      code: 'INTEGRITY',
    });
    expect(await readdir(join(temp.dir, 'tools'))).toEqual([]);
  });

  it('размер в заголовке не совпадает с манифестом — INTEGRITY до чтения тела', async () => {
    await expect(downloader().download(request('/short-header.bin'))).rejects.toMatchObject({
      code: 'INTEGRITY',
    });
  });

  it('тело больше ожидаемого — INTEGRITY', async () => {
    await expect(downloader().download(request('/oversized.bin'))).rejects.toMatchObject({
      code: 'INTEGRITY',
    });
  });

  // MSC-4: в 1.x обрыв соединения оставлял загрузку висеть навсегда.
  it('обрыв соединения — NETWORK, без зависания', async () => {
    await expect(downloader().download(request('/drop.bin'))).rejects.toMatchObject({
      code: 'NETWORK',
    });
    expect(await readdir(join(temp.dir, 'tools'))).toEqual([]);
  });

  it('сервер замолчал — NETWORK по таймауту простоя', async () => {
    const started = Date.now();
    await expect(
      downloader({ idleTimeoutMs: 300 }).download(request('/stall.bin')),
    ).rejects.toMatchObject({
      code: 'NETWORK',
      message: 'Download stalled',
    });
    expect(Date.now() - started).toBeLessThan(3000);
  });

  it('HTTP 404 — NETWORK с кодом ответа', async () => {
    await expect(downloader().download(request('/missing.bin'))).rejects.toMatchObject({
      code: 'NETWORK',
      details: { status: 404 },
    });
  });

  it('отмена посреди загрузки — ABORTED, .part удалён', async () => {
    const controller = new AbortController();
    const run = downloader().download({
      ...request('/slow.bin'),
      signal: controller.signal,
      onProgress: (received) => {
        if (received > 8192) controller.abort();
      },
    });
    await expect(run).rejects.toMatchObject({ code: 'ABORTED' });
    expect(await readdir(join(temp.dir, 'tools'))).toEqual([]);
  });

  it('только https: http-адрес отклоняется без запроса', async () => {
    await expect(
      downloader().download({
        ...request('/tool.bin'),
        url: server.url('/tool.bin').replace('https:', 'http:'),
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(server.hits('/tool.bin')).toBe(0);
  });

  it('перенаправление на http — INTEGRITY', async () => {
    const insecure: HttpTransport = async (url, init) => {
      const response = await server.transport(url, init);
      return {
        status: response.status,
        headers: response.headers,
        body: response.body,
        url: 'http://evil.example/tool.bin',
      };
    };
    await expect(
      downloader({ transport: insecure }).download(request('/tool.bin')),
    ).rejects.toMatchObject({
      code: 'INTEGRITY',
    });
  });

  it('два запроса одного файла — одна загрузка', async () => {
    const instance = downloader();
    await Promise.all([
      instance.download(request('/slow.bin')),
      instance.download(request('/slow.bin')),
    ]);
    expect(server.hits('/slow.bin')).toBe(1);
  });

  it('другой хэш для того же файла во время загрузки — CONFLICT', async () => {
    const instance = downloader();
    const first = instance.download(request('/slow.bin'));
    await expect(
      instance.download({ ...request('/slow.bin'), sha256: 'a'.repeat(64) }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await first;
  });
});
