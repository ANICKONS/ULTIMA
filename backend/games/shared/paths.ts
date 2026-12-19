import { stat } from 'node:fs/promises';
import { join } from 'node:path';

/** Есть ли в папке хотя бы один из файлов (относительные пути). */
export async function hasAnyFile(root: string, candidates: readonly string[]): Promise<boolean> {
  for (const candidate of candidates) {
    try {
      if ((await stat(join(root, candidate))).isFile()) return true;
    } catch {
      // Нет файла — проверяем следующий.
    }
  }
  return false;
}
