import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Logger } from '../../backend/core/log-types';

/** Временная папка на тест; `cleanup` удаляет её. */
export async function createTempDir(
  prefix = 'ultima-test-',
): Promise<{ dir: string; cleanup(): Promise<void> }> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  return {
    dir,
    cleanup: () => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }),
  };
}

/** Логгер, который складывает строки в массив для проверок. */
export function createMemoryLogger(): Logger & { lines: string[] } {
  const lines: string[] = [];
  const write =
    (level: string) =>
    (...data: unknown[]): void => {
      lines.push(
        `${level}: ${data.map((item) => (item instanceof Error ? item.message : String(item))).join(' ')}`,
      );
    };
  return {
    lines,
    debug: write('debug'),
    info: write('info'),
    warn: write('warn'),
    error: write('error'),
  };
}
