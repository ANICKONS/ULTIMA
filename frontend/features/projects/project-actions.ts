// Действия с проектами для интерфейса: операция + понятное уведомление по коду ошибки.
import type { GameId, PackMode } from '@shared/games';
import type { InstallResult, PackResult, ProjectSummary } from '@shared/projects';
import { useGame } from '../../app/games';
import { toast, toastError } from '../../app/toasts';
import { useT } from '../../locales/i18n';
import { IpcError, isErrorCode } from '../../platform/ipc';
import { requestIntegrationPanel } from '../integration/IntegrationButton';
import { openEditor } from '../../app/navigation';
import {
  askArchiveEntry,
  askProjectSetup,
  deleteProject,
  installProject,
  openMod,
  packProject,
  revealOutput,
} from './project-ops';

const reasonOf = (error: unknown): unknown =>
  error instanceof IpcError ? error.details?.reason : undefined;

export function useProjectActions(gameId: GameId) {
  const t = useT();
  const { descriptor } = useGame(gameId);

  /** Понятная подсказка по причине ошибки; 	itle нет — заголовок по коду ошибки. */
  const hintOf = (error: IpcError): { title?: string; message: string } | undefined => {
    const name = error.details?.name;
    switch (reasonOf(error)) {
      case 'source-missing':
        return { message: t.projects.sourceMissingPack };
      case 'no-mod-file':
        return { message: t.projects.noModInArchive };
      case 'same-language':
        return { message: t.projects.sameLanguage };
      case 'game-running':
        return {
          title: t.projects.gameRunning,
          message: t.projects.gameRunningText(descriptor.name),
        };
      case 'no-game-data':
        return { title: t.projects.noGameData, message: t.projects.noGameDataText };
      case 'folder-taken':
        return {
          title: t.projects.folderTaken,
          message: t.projects.folderTakenText(typeof name === 'string' ? name : ''),
        };
      case 'modsettings-format':
        return { message: t.projects.modsettingsFormat };
      case 'pak-locked':
        return { message: t.projects.pakLocked };
      default:
        return undefined;
    }
  };

  const fail = (error: unknown): void => {
    if (isErrorCode(error, 'ABORTED')) return;
    if (
      isErrorCode(error, 'TOOL_MISSING') ||
      isErrorCode(error, 'TOOL_OUTDATED') ||
      isErrorCode(error, 'RUNTIME_MISSING')
    ) {
      requestIntegrationPanel();
      toast({
        tone: 'warning',
        title:
          (error as IpcError).code === 'RUNTIME_MISSING'
            ? t.errors.RUNTIME_MISSING
            : t.errors.TOOL_MISSING,
        message: t.projects.toolsHint,
      });
      return;
    }
    if (error instanceof IpcError && error.code === 'ARCHIVE_AMBIGUOUS') {
      const path = error.details?.path;
      const entries = error.details?.entries;
      if (typeof path === 'string' && Array.isArray(entries)) {
        askArchiveEntry(
          gameId,
          path,
          entries.filter((item): item is string => typeof item === 'string'),
        );
        return;
      }
    }
    if (error instanceof IpcError) {
      const hint = hintOf(error);
      if (hint !== undefined) {
        toast({
          tone: 'warning',
          title: hint.title ?? t.errors[error.code],
          message: hint.message,
        });
        return;
      }
    }
    toastError(error, t);
  };

  return {
    /** Показать ошибку операции с проектом понятным уведомлением. */
    fail,
    /** Открыть мод: новый проект — быстрая настройка, уже знакомый мод — сразу редактор. */
    async open(input: { path?: string; entry?: string } = {}): Promise<void> {
      try {
        const { project, created } = await openMod(gameId, input);
        if (created) askProjectSetup(gameId, project.id);
        else openEditor(gameId, project.id);
      } catch (error) {
        fail(error);
      }
    },
    /** Собрать перевод; `null` — сборка не состоялась (отмена, ошибка — уже показана). */
    async pack(projectId: string, mode: PackMode | null = null): Promise<PackResult | null> {
      try {
        const report = await packProject(gameId, projectId, mode);
        toast({
          tone: 'success',
          title: t.projects.packed(report.name),
          message: t.projects.packedStats(report.translated, report.strings),
          action: { label: t.projects.reveal, run: () => void revealOutput(report.outputPath) },
        });
        if (report.sanitized > 0) {
          toast({ tone: 'warning', title: t.projects.sanitized(report.sanitized) });
        }
        if (report.menuFile === true) {
          toast({
            tone: 'info',
            title: t.menu.packedHidden,
            message: t.menu.packedHiddenText,
            lifeMs: 9000,
          });
        }
        return report;
      } catch (error) {
        fail(error);
        return null;
      }
    },
    /** Собрать перевод и поставить в игру сразу после оригинала; 
ull — не вышло. */
    async install(projectId: string): Promise<InstallResult | null> {
      try {
        const result = await installProject(gameId, projectId);
        const reveal = {
          label: t.projects.revealPak,
          run: () => void revealOutput(result.pakPath),
        };
        if (result.order === 'none') {
          toast({
            tone: 'success',
            title: t.projects.installed(result.name),
            message: t.projects.installedTable,
            action: reveal,
          });
        } else if (result.order === 'not-listed') {
          toast({
            tone: 'warning',
            title: t.projects.installedNotListed,
            message: t.projects.installedNotListedText(result.originalName),
            action: reveal,
          });
        } else {
          toast({
            tone: 'success',
            title: t.projects.installed(result.name),
            message: t.projects.installedText(result.originalName),
            action: reveal,
          });
        }
        if (result.sanitized > 0) {
          toast({ tone: 'warning', title: t.projects.sanitized(result.sanitized) });
        }
        if (result.menuFile === true) {
          toast({
            tone: 'info',
            title: t.menu.packedHidden,
            message: t.menu.packedHiddenText,
            lifeMs: 9000,
          });
        }
        return result;
      } catch (error) {
        if (isErrorCode(error, 'TOOL_MISSING') && reasonOf(error) === 'patcher-missing') {
          toast({
            tone: 'warning',
            title: t.projects.patcherMissing,
            message: t.projects.patcherMissingText,
            action: { label: t.integration.open, run: requestIntegrationPanel },
          });
          return null;
        }
        fail(error);
        return null;
      }
    },
    async remove(project: ProjectSummary): Promise<void> {
      try {
        await deleteProject(gameId, project.id);
        toast({ tone: 'info', title: t.projects.removed(project.name) });
      } catch (error) {
        fail(error);
      }
    },
  };
}
