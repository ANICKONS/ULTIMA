import type { IpcMainInvokeEvent } from 'electron';
import { describe, expect, it } from 'vitest';
import { createMemoryLogger } from '../../tests/helpers/temp';
import { AppError } from '../core/errors';
import { createIpcRouter, type IpcMainLike } from './router';

type Listener = (event: IpcMainInvokeEvent, ...args: unknown[]) => Promise<unknown>;

function fakeIpcMain() {
  const handlers = new Map<string, Listener>();
  const ipcMain: IpcMainLike = {
    handle: (channel, listener) => handlers.set(channel, listener),
    removeHandler: (channel) => handlers.delete(channel),
  };
  const invoke = (channel: string, input: unknown, senderId = 1): Promise<unknown> => {
    const handler = handlers.get(channel);
    if (handler === undefined) throw new Error(`no handler for ${channel}`);
    const event = {
      sender: { id: senderId },
      senderFrame: { url: 'app://ultima/index.html' },
    } as unknown as IpcMainInvokeEvent;
    return handler(event, input);
  };
  return { ipcMain, handlers, invoke };
}

function setup(options: { trusted?: boolean; validateOutput?: boolean } = {}) {
  const ipc = fakeIpcMain();
  const log = createMemoryLogger();
  const router = createIpcRouter({
    ipcMain: ipc.ipcMain,
    log,
    isTrustedSender: () => options.trusted ?? true,
    validateOutput: options.validateOutput ?? true,
    newLogId: () => 'log-1',
  });
  return { ...ipc, router, log };
}

describe('IPC router', () => {
  it('успешный вызов — { ok: true, data }', async () => {
    const { router, invoke } = setup();
    router.handle('op:cancel', () => ({ cancelled: true }));
    await expect(
      invoke('op:cancel', { opId: 'b3f1c3a2-5e1d-4c55-9c1e-2f0c1e6f6a11' }),
    ).resolves.toEqual({
      ok: true,
      data: { cancelled: true },
    });
  });

  it('передаёт обработчику проверенный вход', async () => {
    const { router, invoke } = setup();
    let received: unknown;
    router.handle('projects:list', (input) => {
      received = input;
      return [];
    });
    await invoke('projects:list', { gameId: 'bg3' });
    expect(received).toEqual({ gameId: 'bg3' });
  });

  it('неверный вход — VALIDATION с путями полей, обработчик не вызывается', async () => {
    const { router, invoke } = setup();
    let called = false;
    router.handle('op:cancel', () => {
      called = true;
      return { cancelled: true };
    });

    const result = await invoke('op:cancel', { opId: '../../victim', extra: 1 });
    expect(result).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(JSON.stringify(result)).toContain('opId');
    expect(called).toBe(false);
  });

  it('недоверенный отправитель — FORBIDDEN, обработчик не вызывается', async () => {
    const { router, invoke, log } = setup({ trusted: false });
    let called = false;
    router.handle('app:info', () => {
      called = true;
      return {
        name: '',
        version: '',
        electron: '',
        chrome: '',
        node: '',
        platform: '',
        packaged: false,
      };
    });
    await expect(invoke('app:info', {})).resolves.toMatchObject({
      ok: false,
      error: { code: 'FORBIDDEN' },
    });
    expect(called).toBe(false);
    expect(log.lines.some((line) => line.includes('untrusted sender'))).toBe(true);
  });

  it('AppError передаётся с кодом и деталями', async () => {
    const { router, invoke } = setup();
    router.handle('app:openExternal', () => {
      throw new AppError('FORBIDDEN', 'Link is not allowed', { host: 'evil.example' });
    });
    await expect(invoke('app:openExternal', { url: 'https://evil.example' })).resolves.toEqual({
      ok: false,
      error: {
        code: 'FORBIDDEN',
        message: 'Link is not allowed',
        details: { host: 'evil.example' },
      },
    });
  });

  it('неожиданная ошибка — INTERNAL с logId, подробности только в логе', async () => {
    const { router, invoke, log } = setup();
    router.handle('games:list', () => {
      throw new TypeError('secret internals at C:\\Users\\name');
    });
    const result = await invoke('games:list', {});
    expect(result).toEqual({
      ok: false,
      error: { code: 'INTERNAL', message: 'Unexpected error', logId: 'log-1' },
    });
    expect(
      log.lines.some((line) => line.includes('[log-1]') && line.includes('secret internals')),
    ).toBe(true);
  });

  it('ответ не по схеме — INTERNAL (в разработке)', async () => {
    const { router, invoke } = setup({ validateOutput: true });
    router.handle('op:cancel', () => ({ cancelled: 'yes' }) as unknown as { cancelled: boolean });
    await expect(
      invoke('op:cancel', { opId: 'b3f1c3a2-5e1d-4c55-9c1e-2f0c1e6f6a11' }),
    ).resolves.toMatchObject({
      ok: false,
      error: { code: 'INTERNAL' },
    });
  });

  it('assertComplete находит каналы без обработчиков, повторная регистрация запрещена', () => {
    const { router } = setup();
    router.handle('op:cancel', () => ({ cancelled: false }));
    expect(() => {
      router.assertComplete();
    }).toThrow(/app:info/);
    expect(() => {
      router.handle('op:cancel', () => ({ cancelled: false }));
    }).toThrow(/already registered/);
  });

  it('dispose снимает обработчики', () => {
    const { router, handlers } = setup();
    router.handle('op:cancel', () => ({ cancelled: false }));
    router.dispose();
    expect(handlers.size).toBe(0);
  });
});
