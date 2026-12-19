import type { SettingsStore } from '../../services/settings/settings-store';
import type { IpcRouter } from '../router';

export function registerSettingsHandlers(
  router: IpcRouter,
  deps: { settings: SettingsStore },
): void {
  router.handle('settings:get', () => deps.settings.get());
  router.handle('settings:update', ({ patch }) => deps.settings.update(patch));
}
