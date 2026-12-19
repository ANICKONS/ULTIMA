// Вход через приложение Discord на компьютере (как в 1.x было удобно владельцу): если Discord
// запущен, ULTIMA просит его показать окно «Авторизовать» — командой AUTHORIZE локального IPC
// Discord, так же входит Discord Social SDK на Windows. Приложения нет, оно не ответило или
// отказало не по воле пользователя — вход идёт в браузере, как раньше.
//
// Канал — именованный канал `\\?\pipe\discord-ipc-N` (N = 0…9). Кадр: op (int32 LE), длина
// (int32 LE) и JSON. PKCE тот же, что в браузере: перехваченный код без verifier бесполезен.
import { randomUUID } from 'node:crypto';
import { connect, type Socket } from 'node:net';
import { join } from 'node:path';
import { AppError } from '../../core/errors';
import { DISCORD } from './discord';

const OP = { handshake: 0, frame: 1, close: 2, ping: 3, pong: 4 } as const;
/** Больше кадр от Discord не бывает; защита от мусора в канале. */
const MAX_FRAME_BYTES = 1 << 20;
/** Discord отвечает на рукопожатие сразу; дольше — считаем, что приложения нет. */
const READY_TIMEOUT_MS = 3000;

export type AppAuthorization =
  { kind: 'code'; code: string } | { kind: 'unavailable'; reason: string };

export interface DiscordApp {
  /**
   * Попросить приложение Discord подтвердить вход. `unavailable` — идти в браузер; отказ
   * пользователя — FORBIDDEN (`denied`); отмена — ABORTED; время вышло — ABORTED (`timeout`).
   */
  authorize(options: {
    challenge: string;
    signal: AbortSignal;
    timeoutMs: number;
    /** Discord ответил: окно входа показано в приложении. */
    onShown: () => void;
  }): Promise<AppAuthorization>;
}

/** Адреса канала Discord: на Windows — именованные каналы, в других системах — сокеты. */
export function discordPipePaths(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  const indexes = Array.from({ length: 10 }, (_, index) => index);
  if (platform === 'win32') return indexes.map((index) => `\\\\?\\pipe\\discord-ipc-${index}`);
  const base = env.XDG_RUNTIME_DIR ?? env.TMPDIR ?? env.TMP ?? env.TEMP ?? '/tmp';
  return indexes.map((index) => join(base, `discord-ipc-${index}`));
}

function open(path: string): Promise<Socket | null> {
  return new Promise((resolve) => {
    const socket = connect(path);
    const fail = () => {
      socket.destroy();
      resolve(null);
    };
    socket.once('error', fail);
    socket.once('connect', () => {
      socket.off('error', fail);
      resolve(socket);
    });
  });
}

function frame(op: number, payload: unknown): Buffer {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  const header = Buffer.alloc(8);
  header.writeInt32LE(op, 0);
  header.writeInt32LE(body.length, 4);
  return Buffer.concat([header, body]);
}

/** Отказ пользователя в окне Discord, а не ошибка приложения. */
const DENIED = /access_denied|denied|cancel|closed/i;

export function createDiscordApp(paths: readonly string[] = discordPipePaths()): DiscordApp {
  return {
    async authorize(options) {
      if (options.signal.aborted) throw new AppError('ABORTED', 'Sign-in was cancelled');
      let socket: Socket | null = null;
      for (const path of paths) {
        socket = await open(path);
        if (socket !== null) break;
      }
      if (socket === null) return { kind: 'unavailable', reason: 'not running' };
      return talk(socket, options);
    },
  };
}

function talk(
  socket: Socket,
  options: Parameters<DiscordApp['authorize']>[0],
): Promise<AppAuthorization> {
  return new Promise((resolve, reject) => {
    const nonce = randomUUID();
    let stage: 'handshake' | 'authorize' = 'handshake';
    let buffer = Buffer.alloc(0);
    let done = false;
    let timer = setTimeout(() => unavailable('no answer to handshake'), READY_TIMEOUT_MS);

    function finish(action: () => void): void {
      if (done) return;
      done = true;
      clearTimeout(timer);
      options.signal.removeEventListener('abort', onAbort);
      socket.destroy();
      action();
    }
    const unavailable = (reason: string) => finish(() => resolve({ kind: 'unavailable', reason }));
    function onAbort(): void {
      finish(() => reject(new AppError('ABORTED', 'Sign-in was cancelled')));
    }
    options.signal.addEventListener('abort', onAbort, { once: true });

    function handle(op: number, message: unknown): void {
      if (op === OP.ping) {
        socket.write(frame(OP.pong, message));
        return;
      }
      if (op === OP.close) {
        const data = message as { code?: unknown; message?: unknown } | null;
        unavailable(`closed: ${String(data?.code ?? '')} ${String(data?.message ?? '')}`.trim());
        return;
      }
      if (op !== OP.frame || typeof message !== 'object' || message === null) return;
      const payload = message as { cmd?: unknown; evt?: unknown; nonce?: unknown; data?: unknown };
      if (stage === 'handshake') {
        if (payload.cmd !== 'DISPATCH' || payload.evt !== 'READY') return;
        stage = 'authorize';
        clearTimeout(timer);
        timer = setTimeout(() => {
          finish(() => reject(new AppError('ABORTED', 'Sign-in timed out', { reason: 'timeout' })));
        }, options.timeoutMs);
        socket.write(
          frame(OP.frame, {
            cmd: 'AUTHORIZE',
            nonce,
            args: {
              client_id: DISCORD.clientId,
              scopes: DISCORD.scopes,
              code_challenge: options.challenge,
              code_challenge_method: 'S256',
            },
          }),
        );
        options.onShown();
        return;
      }
      if (payload.nonce !== nonce) return;
      const data = (payload.data ?? {}) as { code?: unknown; message?: unknown };
      if (payload.evt === 'ERROR') {
        const text = String(data.message ?? '').slice(0, 200);
        if (DENIED.test(text)) {
          finish(() =>
            reject(new AppError('FORBIDDEN', 'Sign-in was declined', { reason: 'denied' })),
          );
        } else {
          unavailable(`error ${String(data.code ?? '')}: ${text}`);
        }
        return;
      }
      if (typeof data.code === 'string' && /^[\w-]{1,200}$/.test(data.code)) {
        const code = data.code;
        finish(() => resolve({ kind: 'code', code }));
      } else {
        unavailable('no code in the answer');
      }
    }

    socket.on('data', (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      while (!done && buffer.length >= 8) {
        const op = buffer.readInt32LE(0);
        const length = buffer.readInt32LE(4);
        if (length < 0 || length > MAX_FRAME_BYTES) {
          unavailable('frame too large');
          return;
        }
        if (buffer.length < 8 + length) return;
        const body = buffer.subarray(8, 8 + length).toString('utf8');
        buffer = buffer.subarray(8 + length);
        let message: unknown;
        try {
          message = JSON.parse(body);
        } catch {
          unavailable('not JSON');
          return;
        }
        handle(op, message);
      }
    });
    socket.on('error', (error) => unavailable(`pipe error: ${error.message}`));
    socket.on('close', () => unavailable('pipe closed'));

    socket.write(frame(OP.handshake, { v: 1, client_id: DISCORD.clientId }));
  });
}
