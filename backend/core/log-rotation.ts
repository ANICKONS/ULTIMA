import { existsSync, renameSync, rmSync } from 'node:fs';
import { join, parse } from 'node:path';

/**
 * Ротация лога: main.log → main.1.log → … → main.{keep}.log, самый старый удаляется.
 *
 * electron-log вызывает эту функцию из своей записи и ждёт синхронного результата,
 * поэтому здесь синхронный ввод-вывод. Он выполняется раз в несколько мегабайт лога.
 */
export function rotateLogFile(filePath: string, keep: number): void {
  if (keep < 1) throw new RangeError('keep must be >= 1');

  const { dir, name, ext } = parse(filePath);
  const archived = (index: number): string => join(dir, `${name}.${index}${ext}`);

  // Синхронно: контракт archiveLogFn в electron-log синхронный.
  rmSync(archived(keep), { force: true });
  for (let index = keep - 1; index >= 1; index -= 1) {
    if (existsSync(archived(index))) renameSync(archived(index), archived(index + 1));
  }
  if (existsSync(filePath)) renameSync(filePath, archived(1));
}
