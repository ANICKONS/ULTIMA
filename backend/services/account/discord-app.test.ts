import { randomUUID } from 'node:crypto';
import { createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DISCORD } from './discord';
import { createDiscordApp } from './discord-app';

const pipePath = () =>
  process.platform === 'win32'
    ? `\\\\?\\pipe\\ultima-test-${randomUUID()}`
    : join(tmpdir(), `ultima-test-${randomUUID()}.sock`);

function frame(op: number, payload: unknown): Buffer {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  const header = Buffer.alloc(8);
  header.writeInt32LE(op, 0);
  header.writeInt32LE(body.length, 4);
  return Buffer.concat([header, body]);
}

interface Received {
  op: number;
  payload: { cmd?: string; nonce?: string; args?: Record<string, unknown> } & Record<
    string,
    unknown
  >;
}

/** Канал «Discord»: принимает кадры и отвечает по сценарию. */
async function fakeDiscord(
  answer: (message: Received, socket: Socket) => void,
): Promise<{ path: string; received: Received[]; server: Server }> {
  const path = pipePath();
  const received: Received[] = [];
  const server = createServer((socket) => {
    let buffer = Buffer.alloc(0);
    socket.on('data', (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length >= 8) {
        const length = buffer.readInt32LE(4);
        if (buffer.length < 8 + length) return;
        const message: Received = {
          op: buffer.readInt32LE(0),
          payload: JSON.parse(
            buffer.subarray(8, 8 + length).toString('utf8'),
          ) as Received['payload'],
        };
        buffer = buffer.subarray(8 + length);
        received.push(message);
        answer(message, socket);
      }
    });
    socket.on('error', () => undefined);
  });
  await new Promise<void>((resolve) => server.listen(path, resolve));
  servers.push(server);
  return { path, received, server };
}

const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(
    servers
      .splice(0)
      .map((server) => new Promise<void>((resolve) => server.close(() => resolve()))),
  );
});

const ready = (socket: Socket) =>
  socket.write(frame(1, { cmd: 'DISPATCH', evt: 'READY', data: { v: 1 } }));

/** Рукопожатие → READY, AUTHORIZE → ответ `reply`. */
const scenario =
  (reply: (nonce: string) => unknown) =>
  (message: Received, socket: Socket): void => {
    if (message.op === 0) ready(socket);
    else if (message.payload.cmd === 'AUTHORIZE') {
      socket.write(frame(1, reply(message.payload.nonce ?? '')));
    }
  };

const authorize = (path: string, signal = new AbortController().signal) => {
  let shown = 0;
  const result = createDiscordApp([path]).authorize({
    challenge: 'the-challenge',
    signal,
    timeoutMs: 5000,
    onShown: () => {
      shown += 1;
    },
  });
  return { result, shown: () => shown };
};

describe('вход через приложение Discord (локальный IPC)', () => {
  it('Discord не запущен — «недоступно», без ошибки', async () => {
    await expect(authorize(pipePath()).result).resolves.toMatchObject({ kind: 'unavailable' });
  });

  it('рукопожатие и AUTHORIZE с PKCE — код из приложения', async () => {
    const discord = await fakeDiscord(
      scenario((nonce) => ({ cmd: 'AUTHORIZE', evt: null, nonce, data: { code: 'app-code' } })),
    );
    const { result, shown } = authorize(discord.path);
    await expect(result).resolves.toEqual({ kind: 'code', code: 'app-code' });
    expect(shown()).toBe(1);
    expect(discord.received[0]).toEqual({ op: 0, payload: { v: 1, client_id: DISCORD.clientId } });
    expect(discord.received[1]?.payload).toMatchObject({
      cmd: 'AUTHORIZE',
      args: {
        client_id: DISCORD.clientId,
        scopes: ['identify', 'guilds.members.read'],
        code_challenge: 'the-challenge',
        code_challenge_method: 'S256',
      },
    });
  });

  it('пользователь отказал в окне Discord — FORBIDDEN (denied)', async () => {
    const discord = await fakeDiscord(
      scenario((nonce) => ({
        cmd: 'AUTHORIZE',
        evt: 'ERROR',
        nonce,
        data: { code: 5000, message: 'OAuth2 Error: access_denied: The resource owner denied' },
      })),
    );
    await expect(authorize(discord.path).result).rejects.toMatchObject({
      code: 'FORBIDDEN',
      details: { reason: 'denied' },
    });
  });

  it('Discord отказал по другой причине или закрыл канал — «недоступно» (пойдём в браузер)', async () => {
    const refused = await fakeDiscord(
      scenario((nonce) => ({
        cmd: 'AUTHORIZE',
        evt: 'ERROR',
        nonce,
        data: { code: 5000, message: 'OAuth2 Error: invalid_scope' },
      })),
    );
    await expect(authorize(refused.path).result).resolves.toMatchObject({ kind: 'unavailable' });

    const closed = await fakeDiscord((message, socket) => {
      if (message.op === 0) socket.write(frame(2, { code: 4000, message: 'Invalid Client ID' }));
    });
    await expect(authorize(closed.path).result).resolves.toMatchObject({ kind: 'unavailable' });
  });

  it('отмена, пока окно открыто в Discord — ABORTED', async () => {
    const discord = await fakeDiscord((message, socket) => {
      if (message.op === 0) ready(socket); // на AUTHORIZE не отвечает: пользователь думает
    });
    const controller = new AbortController();
    const { result } = authorize(discord.path, controller.signal);
    setTimeout(() => controller.abort(), 100);
    await expect(result).rejects.toMatchObject({ code: 'ABORTED' });
  });
});
