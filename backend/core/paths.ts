import { mkdir, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { AppError } from './errors';

/** Области данных, у которых есть подпапка на игру: `<область>\<GAME>`. */
export type GameArea = 'workspace' | 'cache' | 'tools' | 'backups' | 'dictionary';

/** Сегмент игры на диске, как в 1.x: `BG3`, `MSC`. */
const GAME_FOLDER = /^[A-Z0-9]{2,8}$/;

export interface AppPaths {
  readonly userData: string;
  readonly logs: string;
  /** Временные файлы приложения. Очищается при каждом запуске. */
  readonly temp: string;
  readonly cache: string;
  /** Скачанные инструменты: `Tools\<GAME>\<toolId>\<version>`. Имя папки как в 1.x. */
  readonly tools: string;
  /** Записи проектов: `workspace\<GAME>\<uuid>.json`, как в 1.x. */
  readonly workspace: string;
  readonly drafts: string;
  readonly backups: string;
  readonly deployments: string;
  readonly xml: string;
  /** Словари игр: `dictionary\<GAME>\official.<язык>.json` и `user.<язык>.json`. */
  readonly dictionary: string;
  forGame(area: GameArea, gameFolder: string): string;
}

export function createAppPaths(userData: string): AppPaths {
  const paths = {
    userData,
    logs: join(userData, 'logs'),
    temp: join(userData, 'tmp'),
    // Не `cache`: в Windows это та же папка, что `Cache` Chromium, а её он чистит сам.
    cache: join(userData, 'ultima-cache'),
    tools: join(userData, 'Tools'),
    workspace: join(userData, 'workspace'),
    drafts: join(userData, 'drafts'),
    backups: join(userData, 'backups'),
    deployments: join(userData, 'deployments'),
    xml: join(userData, 'xml'),
    dictionary: join(userData, 'dictionary'),
  };

  return {
    ...paths,
    forGame(area, gameFolder) {
      if (!GAME_FOLDER.test(gameFolder)) {
        throw new AppError('VALIDATION', 'Invalid game folder', { gameFolder });
      }
      return join(paths[area], gameFolder);
    },
  };
}

/** Создаёт папки данных и очищает временную папку от остатков прошлого запуска. */
export async function prepareAppDirectories(paths: AppPaths): Promise<void> {
  const dirs = [
    paths.logs,
    paths.temp,
    paths.cache,
    paths.tools,
    paths.workspace,
    paths.drafts,
    paths.backups,
    paths.deployments,
    paths.xml,
    paths.dictionary,
  ];
  await Promise.all(dirs.map((dir) => mkdir(dir, { recursive: true })));

  const leftovers = await readdir(paths.temp);
  await Promise.all(
    leftovers.map((name) =>
      rm(join(paths.temp, name), { recursive: true, force: true, maxRetries: 3 }),
    ),
  );
}
