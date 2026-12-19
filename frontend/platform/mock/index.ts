// Заглушка моста для браузера. Реализует тот же IPC-контракт, что и backend: вход и выход
// каждого вызова проверяются схемами из shared/ipc/contract.ts, поэтому заглушка не может
// тихо разойтись с настоящим backend по форме данных.
//
// Флаги в адресе: ?mock=fresh — первый запуск (соглашение, приветствие), ?mock=ready — всё
// установлено, ?mock=empty — всё установлено и проектов нет. Состояние живёт в
// localStorage, ?mock=reset его очищает.
import type { UltimaBridge } from '@shared/bridge';
import type { AppErrorPayload } from '@shared/errors';
import { COMMAND_CHANNELS, EVENT_CHANNELS, type EventChannel } from '@shared/ipc/channels';
import { commands, type EventPayload } from '@shared/ipc/contract';
import { createHandlers, MockError } from './handlers';

const LATENCY_MS = 90;

export function createMockBridge(): UltimaBridge {
  const listeners = new Map<EventChannel, Set<(payload: unknown) => void>>();
  const emit = <E extends EventChannel>(event: E, payload: EventPayload<E>): void => {
    for (const listener of listeners.get(event) ?? []) listener(structuredClone(payload));
  };
  const handlers = createHandlers({ emit });
  const commandSet = new Set<string>(COMMAND_CHANNELS);
  const eventSet = new Set<string>(EVENT_CHANNELS);

  return {
    async invoke(channel, input) {
      await new Promise((resolve) => setTimeout(resolve, LATENCY_MS));
      if (!commandSet.has(channel))
        return failure({ code: 'FORBIDDEN', message: 'Unknown channel' });
      const spec = commands[channel];
      const parsed = spec.input.safeParse(input);
      if (!parsed.success) return failure({ code: 'VALIDATION', message: parsed.error.message });
      try {
        const handler = handlers[channel] as (value: unknown) => unknown;
        const data = spec.output.parse(await handler(parsed.data));
        return { ok: true, data: structuredClone(data) } as never;
      } catch (error) {
        if (error instanceof MockError) return failure(error.payload);
        // eslint-disable-next-line no-console -- заглушка работает только в браузере разработчика
        console.error(`[mock] ${channel}`, error);
        return failure({ code: 'INTERNAL', message: String(error) });
      }
    },
    subscribe(event, listener) {
      if (!eventSet.has(event)) throw new TypeError(`Unknown event: ${event}`);
      const set = listeners.get(event) ?? new Set();
      set.add(listener as (payload: unknown) => void);
      listeners.set(event, set);
      return () => {
        set.delete(listener as (payload: unknown) => void);
      };
    },
    getPathForFile(file) {
      return `C:\\Mods\\${file.name}`;
    },
  };
}

function failure(error: AppErrorPayload): never {
  return { ok: false, error } as never;
}
