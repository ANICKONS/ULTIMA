// Вход всех IPC-вызовов: проверка отправителя → проверка входа схемой контракта →
// обработчик → проверка выхода (в разработке) → конверт `{ ok, data } | { ok: false, error }`.
// Каждый вызов пишется в лог с длительностью и кодом результата.

import { randomUUID } from 'node:crypto';
import type { IpcMainInvokeEvent } from 'electron';
import { COMMAND_CHANNELS, type CommandChannel } from '@shared/ipc/channels';
import { commands, type CommandOutput, type ParsedCommandInput } from '@shared/ipc/contract';
import type { Result } from '@shared/ipc/result';
import { isAppError, toErrorPayload } from '../core/errors';
import type { Logger } from '../core/log-types';

export interface CommandContext {
  /** id webContents, из которого пришёл вызов. */
  readonly senderId: number;
}

export type CommandHandler<C extends CommandChannel> = (
  input: ParsedCommandInput<C>,
  context: CommandContext,
) => Promise<CommandOutput<C>> | CommandOutput<C>;

type InvokeListener = (event: IpcMainInvokeEvent, ...args: unknown[]) => Promise<unknown>;

export interface IpcMainLike {
  handle(channel: string, listener: InvokeListener): void;
  removeHandler(channel: string): void;
}

export interface IpcRouterOptions {
  ipcMain: IpcMainLike;
  log: Logger;
  isTrustedSender: (event: IpcMainInvokeEvent) => boolean;
  /** Проверять ответы схемой: включено в разработке и тестах. */
  validateOutput: boolean;
  newLogId?: () => string;
}

export interface IpcRouter {
  handle<C extends CommandChannel>(channel: C, handler: CommandHandler<C>): void;
  /** Бросает, если у какого-то канала контракта нет обработчика. */
  assertComplete(): void;
  dispose(): void;
}

export function createIpcRouter(options: IpcRouterOptions): IpcRouter {
  const registered = new Set<CommandChannel>();
  const newLogId = options.newLogId ?? (() => randomUUID().slice(0, 8));

  async function dispatch<C extends CommandChannel>(
    channel: C,
    handler: CommandHandler<C>,
    event: IpcMainInvokeEvent,
    raw: unknown,
  ): Promise<Result<CommandOutput<C>>> {
    if (!options.isTrustedSender(event)) {
      options.log.warn(
        'Rejected IPC call from untrusted sender',
        channel,
        event.senderFrame?.url ?? '',
      );
      return failure('FORBIDDEN', 'Sender is not allowed');
    }

    const spec = commands[channel];
    const input = spec.input.safeParse(raw);
    if (!input.success) {
      return {
        ok: false,
        error: {
          code: 'VALIDATION',
          message: 'Invalid input',
          details: {
            issues: input.error.issues.slice(0, 10).map((issue) => ({
              path: issue.path.join('.'),
              message: issue.message,
            })),
          },
        },
      };
    }

    try {
      const data = await handler(input.data as ParsedCommandInput<C>, {
        senderId: event.sender.id,
      });
      if (options.validateOutput) {
        const output = spec.output.safeParse(data);
        if (!output.success) {
          const logId = newLogId();
          options.log.error(
            `[${logId}] ${channel} returned invalid output`,
            output.error.issues.slice(0, 5),
          );
          return failure('INTERNAL', 'Unexpected error', logId);
        }
      }
      return { ok: true, data };
    } catch (error) {
      if (isAppError(error)) return { ok: false, error: toErrorPayload(error) };
      const logId = newLogId();
      options.log.error(`[${logId}] ${channel} failed`, error);
      return { ok: false, error: toErrorPayload(error, logId) };
    }
  }

  return {
    handle(channel, handler) {
      if (registered.has(channel))
        throw new Error(`IPC handler for ${channel} is already registered`);
      registered.add(channel);
      options.ipcMain.handle(channel, async (event, raw) => {
        const started = performance.now();
        const result = await dispatch(channel, handler, event, raw);
        const duration = Math.round(performance.now() - started);
        options.log.debug(channel, result.ok ? 'ok' : result.error.code, `${duration}ms`);
        return result;
      });
    },
    assertComplete() {
      const missing = COMMAND_CHANNELS.filter((channel) => !registered.has(channel));
      if (missing.length > 0) throw new Error(`IPC handlers are missing: ${missing.join(', ')}`);
    },
    dispose() {
      for (const channel of registered) options.ipcMain.removeHandler(channel);
      registered.clear();
    },
  };
}

function failure(
  code: 'FORBIDDEN' | 'INTERNAL',
  message: string,
  logId?: string,
): { ok: false; error: { code: typeof code; message: string; logId?: string } } {
  return { ok: false, error: { code, message, ...(logId === undefined ? {} : { logId }) } };
}
