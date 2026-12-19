import type { IpcMainInvokeEvent } from 'electron';
import { originOf } from '../app/navigation';

export interface SenderGuardOptions {
  /** Происхождение страницы приложения: `app://ultima` или адрес dev-сервера. */
  appOrigin: string;
  /** Принадлежит ли webContents окну приложения. */
  isAppWindow: (webContentsId: number) => boolean;
}

/**
 * Принимаем вызовы только из главного фрейма окна приложения со страницы приложения.
 * Чужая страница или iframe, даже если туда попал мост, получит FORBIDDEN.
 */
export function createSenderGuard(
  options: SenderGuardOptions,
): (event: IpcMainInvokeEvent) => boolean {
  return (event) => {
    const frame = event.senderFrame;
    // Нет фрейма (уже уничтожен) или это iframe — отказ.
    if (frame?.parent !== null) return false;
    if (!options.isAppWindow(event.sender.id)) return false;
    return originOf(frame.url) === options.appOrigin;
  };
}
