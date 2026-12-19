import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { createBridge, type IpcRendererLike } from './bridge';

function fakeIpcRenderer() {
  const emitter = new EventEmitter();
  const invoke = vi.fn((_channel: string, ..._args: unknown[]) =>
    Promise.resolve({ ok: true, data: {} }),
  );
  const ipc: IpcRendererLike = {
    invoke,
    on: (channel, listener) => emitter.on(channel, listener),
    removeListener: (channel, listener) => emitter.removeListener(channel, listener),
  };
  return { ipc, emitter, invoke };
}

describe('мост window.ultima', () => {
  // SEC-8, SEC-9: наружу только три функции, без ipcRenderer и сырых событий.
  it('содержит только invoke, subscribe и getPathForFile и заморожен', () => {
    const bridge = createBridge(fakeIpcRenderer().ipc, () => '');
    expect(Object.keys(bridge).sort()).toEqual(['getPathForFile', 'invoke', 'subscribe']);
    expect(Object.isFrozen(bridge)).toBe(true);
  });

  it('вызывает только каналы из контракта', async () => {
    const { ipc, invoke } = fakeIpcRenderer();
    const bridge = createBridge(ipc, () => '');

    await bridge.invoke('app:info', {});
    expect(invoke).toHaveBeenCalledWith('app:info', {});

    const forged = await (bridge.invoke as (channel: string, input: unknown) => Promise<unknown>)(
      'fs:deleteEverything',
      {},
    );
    expect(forged).toEqual({ ok: false, error: { code: 'FORBIDDEN', message: 'Unknown channel' } });
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it('слушатель получает только данные события, без объекта IpcRendererEvent', () => {
    const { ipc, emitter } = fakeIpcRenderer();
    const bridge = createBridge(ipc, () => '');
    const listener = vi.fn();

    const unsubscribe = bridge.subscribe('op:progress', listener);
    const rawEvent = { sender: { send: vi.fn() }, ports: [] };
    const payload = { opId: 'x', phase: 'p', done: 1, total: 2 };
    emitter.emit('op:progress', rawEvent, payload);

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(payload);

    unsubscribe();
    emitter.emit('op:progress', rawEvent, payload);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('подписка на неизвестное событие запрещена', () => {
    const bridge = createBridge(fakeIpcRenderer().ipc, () => '');
    expect(() => {
      (bridge.subscribe as (event: string, listener: () => void) => void)(
        'secret:event',
        () => undefined,
      );
    }).toThrow(TypeError);
  });
});
