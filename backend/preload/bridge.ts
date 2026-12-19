// Мост `window.ultima`. Каналы проверяются по allowlist из контракта: вызвать
// произвольный канал из frontend нельзя (SEC-9). Слушатели событий получают только
// данные события — объект IpcRendererEvent с доступом к ipcRenderer не передаётся (SEC-8).

import type { FileLike, UltimaBridge } from '@shared/bridge';
import { COMMAND_CHANNELS, EVENT_CHANNELS } from '@shared/ipc/channels';
import type { Result } from '@shared/ipc/result';

export interface IpcRendererLike {
  invoke(channel: string, ...args: unknown[]): Promise<unknown>;
  on(channel: string, listener: (event: unknown, ...args: unknown[]) => void): unknown;
  removeListener(channel: string, listener: (event: unknown, ...args: unknown[]) => void): unknown;
}

const commandSet: ReadonlySet<string> = new Set(COMMAND_CHANNELS);
const eventSet: ReadonlySet<string> = new Set(EVENT_CHANNELS);

export function createBridge(
  ipc: IpcRendererLike,
  getPathForFile: (file: FileLike) => string,
): UltimaBridge {
  const bridge: UltimaBridge = {
    invoke(channel, input) {
      if (!commandSet.has(channel)) {
        return Promise.resolve({
          ok: false,
          error: { code: 'FORBIDDEN', message: 'Unknown channel' },
        });
      }
      return ipc.invoke(channel, input) as Promise<Result<never>>;
    },
    subscribe(event, listener) {
      if (!eventSet.has(event)) throw new TypeError(`Unknown event: ${event}`);
      const forward = (_event: unknown, payload: unknown): void => {
        listener(payload as Parameters<typeof listener>[0]);
      };
      ipc.on(event, forward);
      return () => {
        ipc.removeListener(event, forward);
      };
    },
    getPathForFile(file) {
      return getPathForFile(file);
    },
  };
  return Object.freeze(bridge);
}
