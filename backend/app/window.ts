import { BrowserWindow, screen } from 'electron';
import type { Logger } from '../core/logger';
import { computeWindowBounds } from './window-bounds';

/** Фон до загрузки frontend: совпадает с `--bg` обеих тем, чтобы при старте не мигало. */
const INITIAL_BACKGROUND = '#0b0b0d';

export interface MainWindowOptions {
  preloadPath: string;
  /** Адрес frontend: dev-сервер или `app://ultima/index.html`. */
  url: string;
  devTools: boolean;
  log: Logger;
}

export function createMainWindow(options: MainWindowOptions): BrowserWindow {
  const bounds = computeWindowBounds(screen.getPrimaryDisplay().workAreaSize);
  const window = new BrowserWindow({
    ...bounds,
    show: false,
    backgroundColor: INITIAL_BACKGROUND,
    // Заголовок окна и его кнопки рисует frontend: в обеих темах он часть интерфейса.
    frame: false,
    webPreferences: {
      preload: options.preloadPath,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      navigateOnDragDrop: false,
      spellcheck: false,
      devTools: options.devTools,
    },
  });

  window.once('ready-to-show', () => {
    window.show();
  });

  options.log.info('Loading frontend', options.url);
  window.loadURL(options.url).catch((error: unknown) => {
    options.log.error('Failed to load frontend', error);
  });

  return window;
}

/**
 * Инструменты разработчика только тому, кому можно. Меню окна не видно, но сочетания меню
 * Electron работают, поэтому F12 и Ctrl+Shift+I перехватываются здесь, а открытые другим
 * путём сразу закрываются. Это удобство, а не граница безопасности: все проверки — в main,
 * у страницы есть только мост IPC.
 */
export function guardDevTools(window: BrowserWindow, allowed: () => boolean): void {
  const contents = window.webContents;
  contents.on('before-input-event', (event, input) => {
    const shortcut =
      input.type === 'keyDown' &&
      (input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i'));
    if (!shortcut) return;
    event.preventDefault();
    if (allowed()) contents.toggleDevTools();
  });
  contents.on('devtools-opened', () => {
    if (!allowed()) contents.closeDevTools();
  });
}
