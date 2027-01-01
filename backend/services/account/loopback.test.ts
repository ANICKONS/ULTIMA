import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { startLoopback } from './loopback';

const busy: Server[] = [];
afterEach(() => {
  for (const server of busy.splice(0)) server.close();
});

/** Занять свободный порт, как это сделала бы другая программа. */
async function occupy(): Promise<number> {
  const server = createServer();
  busy.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return (server.address() as AddressInfo).port;
}

const start = (ports: readonly number[]) =>
  startLoopback({
    state: 'the-state',
    path: '/callback',
    signal: new AbortController().signal,
    timeoutMs: 10_000,
    ports,
  });

describe('возврат из браузера на 127.0.0.1', () => {
  it('порты по очереди: занятый пропускается, адрес возврата — с портом, на котором слушаем', async () => {
    const taken = await occupy();
    const free = await occupy();
    busy.pop()?.close();
    await new Promise((resolve) => setTimeout(resolve, 20));
    const callback = await start([taken, free]);
    expect(callback.redirectUri).toBe(`http://127.0.0.1:${free}/callback`);
    const response = await fetch(`${callback.redirectUri}?code=abc&state=the-state`);
    expect(response.status).toBe(200);
    await expect(callback.code).resolves.toBe('abc');
  });

  it('все порты заняты — ошибка, а не вход без адреса', async () => {
    const taken = await occupy();
    await expect(start([taken])).rejects.toMatchObject({ code: 'EADDRINUSE' });
  });
});
