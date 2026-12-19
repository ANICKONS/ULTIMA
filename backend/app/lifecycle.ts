import type { BrowserWindow } from 'electron';
import type { Logger } from '../core/logger';

/** Необработанные ошибки main-процесса попадают в лог, а не теряются в stdout. */
export function installProcessErrorHandlers(log: Logger): void {
  process.on('uncaughtException', (error) => {
    log.error('Uncaught exception', error);
  });
  process.on('unhandledRejection', (reason) => {
    log.error('Unhandled rejection', reason);
  });
}

/** Не больше трёх перезагрузок за минуту, иначе падающая страница уйдёт в бесконечный цикл. */
const MAX_RELOADS = 3;
const RELOAD_WINDOW_MS = 60_000;

/**
 * Восстанавливает главное окно после падения процесса страницы.
 *
 * В 1.x обработчик висел на всём `app` и перезагружал главное окно при падении
 * любого webContents, теряя несохранённое (DATA-11). Здесь — только своё окно и с лимитом.
 */
export function watchRendererCrashes(
  window: BrowserWindow,
  log: Logger,
  now: () => number = Date.now,
): void {
  const reloads: number[] = [];

  window.webContents.on('render-process-gone', (_event, details) => {
    log.error('Renderer process gone', details.reason, details.exitCode);
    if (details.reason === 'clean-exit' || window.isDestroyed()) return;

    const time = now();
    while (reloads.length > 0 && time - (reloads[0] ?? 0) > RELOAD_WINDOW_MS) reloads.shift();
    if (reloads.length >= MAX_RELOADS) {
      log.error('Renderer keeps crashing, reload limit reached');
      return;
    }
    reloads.push(time);
    window.webContents.reload();
  });

  window.webContents.on('unresponsive', () => {
    log.warn('Renderer is unresponsive');
  });
  window.webContents.on('responsive', () => {
    log.info('Renderer is responsive again');
  });
}
