// Клиент IPC — единственное место во frontend, которое знает о мосте `window.ultima`.
// В браузере (`npm run dev:web`) вместо моста подключается заглушка с тем же контрактом.
// Ошибки backend приходят с кодом: интерфейс показывает текст по коду, а не по сообщению.
import type { FileLike, UltimaBridge } from '@shared/bridge';
import type { AppErrorPayload, ErrorCode } from '@shared/errors';
import type { CommandChannel, EventChannel } from '@shared/ipc/channels';
import type { CommandInput, CommandOutput, EventPayload } from '@shared/ipc/contract';

declare global {
  interface Window {
    /** Мост из preload. В браузере без Electron отсутствует. */
    readonly ultima?: UltimaBridge;
  }
}

export class IpcError extends Error {
  override readonly name = 'IpcError';
  readonly code: ErrorCode;
  readonly details: Record<string, unknown> | undefined;
  readonly logId: string | undefined;

  constructor(payload: AppErrorPayload) {
    super(payload.message);
    this.code = payload.code;
    this.details = payload.details;
    this.logId = payload.logId;
  }
}

let bridgePromise: Promise<UltimaBridge> | null = null;

function bridge(): Promise<UltimaBridge> {
  if (bridgePromise !== null) return bridgePromise;
  if (window.ultima !== undefined) {
    bridgePromise = Promise.resolve(window.ultima);
  } else if (__ULTIMA_WEB__) {
    bridgePromise = import('./mock').then((module) => module.createMockBridge());
  } else {
    bridgePromise = Promise.reject(
      new IpcError({ code: 'INTERNAL', message: 'ULTIMA bridge is not available' }),
    );
  }
  return bridgePromise;
}

export async function call<C extends CommandChannel>(
  channel: C,
  input: CommandInput<C>,
): Promise<CommandOutput<C>> {
  const result = await (await bridge()).invoke(channel, input);
  if (result.ok) return result.data;
  throw new IpcError(result.error);
}

/** Подписка на событие backend. Можно вызывать до готовности моста. */
export function subscribe<E extends EventChannel>(
  event: E,
  listener: (payload: EventPayload<E>) => void,
): () => void {
  let unsubscribe: (() => void) | null = null;
  let active = true;
  void bridge().then((value) => {
    if (active) unsubscribe = value.subscribe(event, listener);
  });
  return () => {
    active = false;
    unsubscribe?.();
  };
}

/** Путь к файлу, перетащенному в окно. */
export async function pathForFile(file: FileLike): Promise<string> {
  return (await bridge()).getPathForFile(file);
}

export function isErrorCode(error: unknown, code: ErrorCode): boolean {
  return error instanceof IpcError && error.code === code;
}

export const isBrowserPreview = (): boolean => window.ultima === undefined && __ULTIMA_WEB__;
