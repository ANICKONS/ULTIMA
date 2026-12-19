import type { CommandChannel, EventChannel } from './ipc/channels';
import type { CommandInput, CommandOutput, EventPayload } from './ipc/contract';
import type { Result } from './ipc/result';

/** Минимум от DOM `File`, который нужен мосту (shared не зависит от DOM). */
export interface FileLike {
  readonly name: string;
  readonly size: number;
}

/**
 * API, которое preload выставляет в `window.ultima`. Больше ничего из Electron
 * во frontend не попадает: ни `ipcRenderer`, ни объекты событий IPC.
 */
export interface UltimaBridge {
  invoke<C extends CommandChannel>(
    channel: C,
    input: CommandInput<C>,
  ): Promise<Result<CommandOutput<C>>>;
  subscribe<E extends EventChannel>(
    event: E,
    listener: (payload: EventPayload<E>) => void,
  ): () => void;
  /** Путь к перетащенному в окно файлу (Electron `webUtils.getPathForFile`). */
  getPathForFile(file: FileLike): string;
}
