// Локальный HTTPS-сервер с тестовым сертификатом (tests/fixtures/tls, только для тестов)
// и транспорт для загрузчика, который доверяет этому сертификату.

import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:https';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { Agent, fetch } from 'undici';
import type { HttpTransport } from '../../backend/core/net/download';

const fixtures = join(import.meta.dirname, '..', 'fixtures', 'tls');
const key = readFileSync(join(fixtures, 'test-key.pem'));
const cert = readFileSync(join(fixtures, 'test-cert.pem'));

export type Handler = (request: IncomingMessage, response: ServerResponse) => void;

export interface TestHttpsServer {
  url(path: string): string;
  transport: HttpTransport;
  /** Сколько запросов пришло на путь. */
  hits(path: string): number;
  close(): Promise<void>;
}

export async function startHttpsServer(routes: Record<string, Handler>): Promise<TestHttpsServer> {
  const hits = new Map<string, number>();
  const server: Server = createServer({ key, cert }, (request, response) => {
    const path = new URL(request.url ?? '/', 'https://127.0.0.1').pathname;
    hits.set(path, (hits.get(path) ?? 0) + 1);
    const handler = routes[path];
    if (handler === undefined) {
      response.writeHead(404).end();
      return;
    }
    handler(request, response);
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  const agent = new Agent({ connect: { ca: cert } });

  return {
    url: (path) => `https://127.0.0.1:${port}${path}`,
    transport: async (url, init) => await fetch(url, { signal: init.signal, dispatcher: agent }),
    hits: (path) => hits.get(path) ?? 0,
    async close() {
      server.closeAllConnections();
      await new Promise<void>((done) =>
        server.close(() => {
          done();
        }),
      );
      await agent.close();
    },
  };
}

/** Отдаёт тело целиком с правильным Content-Length. */
export function serveBuffer(body: Buffer): Handler {
  return (_request, response) => {
    response.writeHead(200, {
      'content-length': body.length,
      'content-type': 'application/octet-stream',
    });
    response.end(body);
  };
}
