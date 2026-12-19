// Запуск внешних программ (Divine, MscLocTool, reg, dotnet): всегда без shell,
// с таймаутом, отменой и ограничением вывода. При отмене и таймауте убивается
// всё дерево процессов, чтобы не оставались зависшие дочерние процессы.

import { spawn, type ChildProcess } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { AppError, abortError, errnoCode } from './errors';

export interface RunProcessOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  /** По умолчанию 10 минут. */
  timeoutMs?: number;
  signal?: AbortSignal;
  /** Предел для stdout и для stderr по отдельности. По умолчанию 16 МБ. */
  maxOutputBytes?: number;
  input?: string;
  onSpawn?: (pid: number) => void;
  onStdout?: (text: string) => void;
}

export interface RunProcessResult {
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  durationMs: number;
}

const DEFAULT_TIMEOUT_MS = 10 * 60_000;
const DEFAULT_MAX_OUTPUT = 16 * 1024 * 1024;

export function runProcess(
  file: string,
  args: readonly string[],
  options: RunProcessOptions = {},
): Promise<RunProcessResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxOutput = options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT;

  return new Promise((resolvePromise, rejectPromise) => {
    if (options.signal?.aborted === true) {
      rejectPromise(abortError());
      return;
    }

    const started = Date.now();
    let child: ChildProcess;
    try {
      child = spawn(file, args, {
        cwd: options.cwd,
        env: options.env,
        shell: false,
        windowsHide: true,
        stdio: [options.input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
      });
    } catch (error) {
      rejectPromise(spawnError(file, error));
      return;
    }

    const stdout = collector(maxOutput);
    const stderr = collector(maxOutput);
    const stdoutDecoder = new StringDecoder('utf8');
    let failure: AppError | null = null;
    let settled = false;

    const stop = (reason: AppError): void => {
      if (failure !== null) return;
      failure = reason;
      void killProcessTree(child);
    };

    const timer = setTimeout(() => {
      stop(new AppError('TOOL_TIMEOUT', 'Process timed out', { file, timeoutMs }));
    }, timeoutMs);
    const onAbort = (): void => {
      stop(abortError());
    };
    options.signal?.addEventListener('abort', onAbort, { once: true });

    const finish = (settle: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
      settle();
    };

    child.once('spawn', () => {
      if (child.pid !== undefined) options.onSpawn?.(child.pid);
    });
    child.stdout?.on('data', (chunk: Buffer) => {
      if (!stdout.add(chunk)) {
        stop(new AppError('TOOL_FAILED', 'Process output is too large', { file }));
        return;
      }
      if (options.onStdout !== undefined) options.onStdout(stdoutDecoder.write(chunk));
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      if (!stderr.add(chunk)) {
        stop(new AppError('TOOL_FAILED', 'Process output is too large', { file }));
      }
    });

    child.once('error', (error) => {
      finish(() => {
        rejectPromise(failure ?? spawnError(file, error));
      });
    });
    child.once('close', (exitCode, exitSignal) => {
      finish(() => {
        if (failure !== null) {
          rejectPromise(failure);
          return;
        }
        resolvePromise({
          exitCode,
          signal: exitSignal,
          stdout: stdout.text(),
          stderr: stderr.text(),
          durationMs: Date.now() - started,
        });
      });
    });

    if (options.input !== undefined) child.stdin?.end(options.input);
  });
}

/** Завершает процесс вместе с дочерними. На Windows — `taskkill /T /F`. */
export async function killProcessTree(child: ChildProcess): Promise<void> {
  const pid = child.pid;
  if (pid === undefined || child.exitCode !== null) return;

  if (process.platform !== 'win32') {
    child.kill('SIGKILL');
    return;
  }

  await new Promise<void>((done) => {
    const killer = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], {
      shell: false,
      windowsHide: true,
      stdio: 'ignore',
    });
    killer.once('error', () => {
      child.kill();
      done();
    });
    killer.once('close', () => {
      done();
    });
  });
}

function collector(limit: number) {
  const chunks: Buffer[] = [];
  let bytes = 0;
  return {
    add(chunk: Buffer): boolean {
      bytes += chunk.length;
      if (bytes > limit) return false;
      chunks.push(chunk);
      return true;
    },
    text(): string {
      return Buffer.concat(chunks).toString('utf8');
    },
  };
}

function spawnError(file: string, error: unknown): AppError {
  if (errnoCode(error) === 'ENOENT') {
    return new AppError('TOOL_MISSING', 'Program not found', { file }, { cause: error });
  }
  return new AppError('TOOL_FAILED', 'Failed to start program', { file }, { cause: error });
}
