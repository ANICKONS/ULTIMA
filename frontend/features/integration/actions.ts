// Действия интеграции с уведомлениями: одна точка для панели, карточки подготовки и
// будущих окон (в 1.x логика установки патчера была скопирована в три места).
import type { GameId } from '@shared/games';
import { toast, toastError } from '../../app/toasts';
import { useT } from '../../locales/i18n';
import { call, IpcError, isErrorCode } from '../../platform/ipc';
import { subjectVisible, type ActivitySubject } from '../activity/activity-store';
import { integration } from './integration-store';

export function useIntegrationActions(gameId: GameId) {
  const t = useT();
  // Строки установки нет на экране — итог показывает панелька в углу, тост был бы вторым.
  const success = (subject: ActivitySubject, title: string) => {
    if (subjectVisible(subject)) toast({ tone: 'success', title });
  };
  const guard = async (task: () => Promise<unknown>) => {
    try {
      await task();
    } catch (error) {
      if (isErrorCode(error, 'ABORTED')) return;
      if (isErrorCode(error, 'FILE_LOCKED')) {
        const running = error instanceof IpcError && error.details?.reason === 'game-running';
        toast({
          tone: 'warning',
          title: running ? t.integration.gameRunning : t.integration.fileLocked,
          message: running ? t.integration.gameRunningText : t.integration.fileLockedText,
        });
        return;
      }
      if (isErrorCode(error, 'NOT_FOUND')) {
        toast({ tone: 'warning', title: t.errors.NOT_FOUND, message: t.integration.notFound });
        return;
      }
      toastError(error, t);
    }
  };
  return {
    detect: () => guard(() => integration.detectGamePath(gameId)),
    pick: () => guard(() => integration.pickGamePath(gameId)),
    clear: () => guard(() => integration.clearGamePath(gameId)),
    /** `homepage` — для среды: если winget нет или установка не прошла, предложить страницу. */
    install: (toolId: string, name: string, homepage?: string) =>
      guard(async () => {
        try {
          await integration.installTool(gameId, toolId);
        } catch (error) {
          const reason = error instanceof IpcError ? error.details?.reason : undefined;
          if (homepage === undefined || (reason !== 'no-winget' && reason !== 'install-failed')) {
            throw error;
          }
          toast({
            tone: reason === 'no-winget' ? 'warning' : 'danger',
            title:
              reason === 'no-winget' ? t.integration.noWinget : t.integration.runtimeFailed(name),
            message:
              reason === 'no-winget' ? t.integration.noWingetText : t.integration.runtimeFailedText,
            action: {
              label: t.integration.downloadPage,
              run: () => void call('app:openExternal', { url: homepage }).catch(() => undefined),
            },
          });
          return;
        }
        success({ kind: 'tool', gameId, toolId }, t.integration.installed(name));
      }),
    cancel: (toolId: string) => guard(() => integration.cancelInstall(gameId, toolId)),
    remove: (toolId: string) => guard(() => integration.removeTool(gameId, toolId)),
    installComponent: (componentId: string, name: string) =>
      guard(async () => {
        await integration.installComponent(gameId, componentId);
        success({ kind: 'component', gameId, componentId }, t.integration.componentInstalled(name));
      }),
    removeComponent: (componentId: string, name: string) =>
      guard(async () => {
        await integration.removeComponent(gameId, componentId);
        toast({ tone: 'info', title: t.integration.componentRemoved(name) });
      }),
  };
}
