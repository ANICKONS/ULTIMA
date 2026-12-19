import { isAbsolute, join } from 'node:path';
import type { App } from 'electron';
import { APP_NAME } from '@shared/app';

export interface UserDataInput {
  /** `app.getPath('appData')`, то есть `%APPDATA%`. */
  appDataDir: string;
  isPackaged: boolean;
  /** Ключ запуска `--user-data-dir=<путь>`: явный выбор папки (проверка сборки, переносная копия). */
  commandLineDir: string | undefined;
  /** Переменная `ULTIMA_USER_DATA`: изолированная папка для e2e-тестов. Только в разработке. */
  envOverride: string | undefined;
}

const usable = (dir: string | undefined): dir is string =>
  dir !== undefined && dir !== '' && isAbsolute(dir);

/**
 * Папка данных приложения.
 *
 * 1. `--user-data-dir=<абсолютный путь>` — всегда, если задан явно при запуске.
 * 2. Установленная версия: `%APPDATA%\ULTIMA`, как в 1.x (проекты, словари, настройки).
 * 3. Разработка с `ULTIMA_USER_DATA`: указанная абсолютная папка.
 * 4. Разработка: `%APPDATA%\ULTIMA-dev`, чтобы dev-сборка не трогала настоящие данные
 *    и профиль Chromium, которым пользуется установленная 1.x.
 */
export function resolveUserDataDir(input: UserDataInput): string {
  if (usable(input.commandLineDir)) return input.commandLineDir;
  if (input.isPackaged) return join(input.appDataDir, APP_NAME);
  if (usable(input.envOverride)) return input.envOverride;
  return join(input.appDataDir, `${APP_NAME}-dev`);
}

/** Задаёт имя и папку данных. Вызывается первым, до логгера и `app.whenReady()`. */
export function configureUserData(app: App, env: NodeJS.ProcessEnv): string {
  app.setName(APP_NAME);
  const dir = resolveUserDataDir({
    appDataDir: app.getPath('appData'),
    isPackaged: app.isPackaged,
    commandLineDir: app.commandLine.getSwitchValue('user-data-dir'),
    envOverride: env.ULTIMA_USER_DATA,
  });
  app.setPath('userData', dir);
  return dir;
}
