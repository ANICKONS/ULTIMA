// Пробные моды из комплекта программы (`resources/samples`): открываются как обычный мод, чтобы
// потренироваться в обучении. Перевод пробного мода в игру не ставится: оригинала там нет, и
// в папке модов остался бы лишний пак.
import { stat } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { AppError } from '../../core/errors';
import type { GameModule } from '../../games/contract';

export interface Samples {
  /** Путь к пробному моду игры. NOT_SUPPORTED — у игры его нет, NOT_FOUND — файла нет. */
  pathOf(game: GameModule): Promise<string>;
  /** Исходник проекта — пробный мод из комплекта. */
  isSample(path: string): boolean;
}

/** `dir` — папка пробных модов; `null` — их нет (тесты). */
export function createSamples(dir: string | null): Samples {
  const prefix = dir === null ? null : `${dir.replace(/[\\/]+$/, '')}${sep}`.toLowerCase();
  return {
    async pathOf(game) {
      if (dir === null || game.sampleMod === undefined) {
        throw new AppError('NOT_SUPPORTED', 'This game has no sample mod', {
          reason: 'no-sample',
        });
      }
      const path = join(dir, ...game.sampleMod.split('/'));
      try {
        if ((await stat(path)).isFile()) return path;
      } catch {
        // Ниже — общая ошибка.
      }
      throw new AppError('NOT_FOUND', 'Sample mod is missing', { reason: 'no-sample' });
    },
    isSample: (path) =>
      prefix !== null && path.replace(/\//g, '\\').toLowerCase().startsWith(prefix),
  };
}
