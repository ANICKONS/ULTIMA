// Возврат из браузера после входа (RFC 8252, «loopback redirect»): ULTIMA слушает
// 127.0.0.1, Discord переадресует браузер на `/callback?code=…&state=…`. Порты — по очереди
// (`ports`): занят или недоступен — следующий, `0` — любой свободный. Порт 80 — адрес возврата
// без порта (`http://127.0.0.1/callback`), ровно тот, что записан в приложении Discord.
// Принимается только GET `/callback` с тем же `state`; страница-ответ — без скриптов.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { AppError } from '../../core/errors';

export interface LoopbackCallback {
  redirectUri: string;
  /** Код из адреса возврата. Отказ пользователя — `FORBIDDEN` (`denied`), отмена — `ABORTED`. */
  code: Promise<string>;
}

const PAGE = (title: string, text: string) => `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><title>ULTIMA</title>
<style>body{margin:0;display:grid;place-items:center;height:100vh;background:#0b0b0d;color:#e8e8ea;font:16px system-ui,sans-serif}main{text-align:center;max-width:420px;padding:24px}h1{font-size:22px;margin:0 0 8px}p{color:#9a9aa2;margin:0}</style>
</head><body><main><h1>${title}</h1><p>${text}</p></main></body></html>`;

function reply(response: ServerResponse, status: number, html: string): void {
  response.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    Connection: 'close',
  });
  response.end(html);
}

/** Слушать первый доступный из портов; не вышло ни с одним — ошибка последнего. */
async function listenOn(
  ports: readonly number[],
  handler: Parameters<typeof createServer>[1],
): Promise<{ server: Server; port: number }> {
  let failure: unknown = new Error('No port to listen on');
  for (const candidate of ports) {
    const server = createServer(handler);
    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(candidate, '127.0.0.1', () => {
          server.off('error', reject);
          resolve();
        });
      });
      return { server, port: (server.address() as AddressInfo).port };
    } catch (error) {
      failure = error;
      server.close();
    }
  }
  throw failure;
}

export async function startLoopback(options: {
  state: string;
  path: string;
  signal: AbortSignal;
  timeoutMs: number;
  /** Порты по очереди; `0` — любой свободный. По умолчанию — любой свободный. */
  ports?: readonly number[];
}): Promise<LoopbackCallback> {
  let resolveCode: (code: string) => void = () => undefined;
  let rejectCode: (error: unknown) => void = () => undefined;
  const code = new Promise<string>((resolve, reject) => {
    resolveCode = resolve;
    rejectCode = reject;
  });
  // Ошибка, которую никто ещё не ждёт, не должна стать «необработанной».
  code.catch(() => undefined);

  let done = false;
  const handler = (request: IncomingMessage, response: ServerResponse) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    if (request.method !== 'GET' || url.pathname !== options.path || done) {
      reply(response, 404, PAGE('ULTIMA', 'Эта страница не нужна.'));
      return;
    }
    if (url.searchParams.get('state') !== options.state) {
      reply(
        response,
        400,
        PAGE('Вход не выполнен', 'Ссылка устарела. Начните вход в ULTIMA заново.'),
      );
      return;
    }
    const value = url.searchParams.get('code');
    finish();
    if (value === null || value === '') {
      reply(response, 200, PAGE('Вход отменён', 'Можно закрыть эту вкладку и вернуться в ULTIMA.'));
      rejectCode(new AppError('FORBIDDEN', 'Sign-in was declined', { reason: 'denied' }));
      return;
    }
    reply(response, 200, PAGE('Вход выполнен', 'Можно закрыть эту вкладку и вернуться в ULTIMA.'));
    resolveCode(value);
  };
  let server: Server | null = null;

  const timer = setTimeout(() => {
    finish();
    rejectCode(new AppError('ABORTED', 'Sign-in timed out', { reason: 'timeout' }));
  }, options.timeoutMs);
  timer.unref();
  const onAbort = () => {
    finish();
    rejectCode(new AppError('ABORTED', 'Sign-in was cancelled'));
  };
  options.signal.addEventListener('abort', onAbort, { once: true });

  function finish(): void {
    if (done) return;
    done = true;
    clearTimeout(timer);
    options.signal.removeEventListener('abort', onAbort);
    // Ответ уже ушёл: сервер закрывается после него.
    setImmediate(() => {
      server?.close();
      server?.closeIdleConnections();
    });
  }

  let port: number;
  try {
    const listening = await listenOn(options.ports ?? [0], handler);
    server = listening.server;
    port = listening.port;
  } catch (error) {
    clearTimeout(timer);
    options.signal.removeEventListener('abort', onAbort);
    throw error;
  }
  if (options.signal.aborted) onAbort();
  // Порт 80 в адресе не пишется: Discord сравнивает адрес с записанным строкой.
  const host = port === 80 ? '127.0.0.1' : `127.0.0.1:${port}`;
  return { redirectUri: `http://${host}${options.path}`, code };
}
