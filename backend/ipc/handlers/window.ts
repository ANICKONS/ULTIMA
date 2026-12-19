import type { BrowserWindow } from 'electron';
import { AppError } from '../../core/errors';
import type { IpcRouter } from '../router';

/** Кнопки окна рисует frontend (заголовок окна в стиле приложения), main только исполняет. */
export function registerWindowHandlers(
  router: IpcRouter,
  deps: {
    window: () => BrowserWindow | null;
    /** Можно открыть инструменты разработчика (разработка или уровень «разработчик»). */
    devToolsAllowed: () => boolean;
  },
): void {
  router.handle('window:devTools', () => {
    if (!deps.devToolsAllowed()) {
      throw new AppError('FORBIDDEN', 'Developer tools are for developers', { reason: 'tier' });
    }
    deps.window()?.webContents.toggleDevTools();
    return {};
  });
  const state = () => {
    const window = deps.window();
    return { maximized: window?.isMaximized() ?? false, focused: window?.isFocused() ?? false };
  };
  router.handle('window:minimize', () => {
    deps.window()?.minimize();
    return {};
  });
  router.handle('window:toggleMaximize', () => {
    const window = deps.window();
    if (window !== null) {
      if (window.isMaximized()) window.unmaximize();
      else window.maximize();
    }
    return state();
  });
  router.handle('window:close', () => {
    deps.window()?.close();
    return {};
  });
  router.handle('window:getState', state);
}
