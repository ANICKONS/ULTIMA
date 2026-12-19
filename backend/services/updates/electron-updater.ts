// electron-updater для сервиса обновлений. Адрес выпусков — из сборки (`publish` в
// electron-builder.yml → app-update.yml рядом с программой): GitHub `ANICKONS/ULTIMA`.
// Скачанный установщик проверяется по SHA-512 из `latest.yml` того же выпуска.
//
// Только для проверки в разработке: `ULTIMA_UPDATE_FEED=http://127.0.0.1:…/` — свой сервер
// с `latest.yml` (провайдер generic) и свой кэш `ultima-dev-updater`, чтобы не трогать кэш
// установленной программы. В сборке переменная не читается.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { autoUpdater, type ProgressInfo } from 'electron-updater';
import type { Logger } from '../../core/log-types';
import type { Updater } from './update-service';

export function createElectronUpdater(options: {
  log: Logger;
  /** Разработка: адрес своего сервера и папка для его настроек. */
  dev?: { feedUrl: string; tempDir: string };
}): Updater {
  autoUpdater.logger = options.log;
  // Скачивание и установку ведёт сервис: установщик просит права администратора, и окно
  // UAC не должно появляться само при выходе из программы.
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowDowngrade = false;
  if (options.dev !== undefined) {
    const config = join(options.dev.tempDir, 'dev-app-update.yml');
    writeFileSync(
      config,
      `provider: generic\nurl: ${JSON.stringify(options.dev.feedUrl)}\nupdaterCacheDirName: ultima-dev-updater\n`,
    );
    autoUpdater.forceDevUpdateConfig = true;
    autoUpdater.updateConfigPath = config;
  }

  return {
    async check() {
      const result = await autoUpdater.checkForUpdates();
      if (result === null) throw new Error('Updater is not active');
      return {
        available: result.isUpdateAvailable,
        info: { version: result.updateInfo.version, releaseNotes: result.updateInfo.releaseNotes },
      };
    },

    async download(onProgress) {
      const listener = (info: ProgressInfo) => onProgress(info.transferred, info.total);
      autoUpdater.on('download-progress', listener);
      try {
        await autoUpdater.downloadUpdate();
      } finally {
        autoUpdater.off('download-progress', listener);
      }
    },

    install() {
      // Не тихо: после закрытия ULTIMA виден ход установки; потом программа откроется сама.
      autoUpdater.quitAndInstall(false, true);
    },
  };
}
