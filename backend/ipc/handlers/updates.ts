import type { UpdateService } from '../../services/updates/update-service';
import type { IpcRouter } from '../router';

/** Обновления ULTIMA: состояние, проверка, скачивание и установка. */
export function registerUpdateHandlers(router: IpcRouter, deps: { updates: UpdateService }): void {
  router.handle('updates:status', () => deps.updates.status());
  router.handle('updates:check', () => deps.updates.check());
  router.handle('updates:download', () => deps.updates.download());
  router.handle('updates:install', () => {
    deps.updates.install();
    return {};
  });
}
