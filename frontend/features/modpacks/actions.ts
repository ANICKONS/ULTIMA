// Действия перевода сборок с уведомлениями: одна точка для раздела, экрана сборки и панели
// интеграции.
import type { EngineChoice } from '@shared/engine-choice';
import type { GameId } from '@shared/games';
import type {
  ModpackDecision,
  ModpackPackSettings,
  ModpackScope,
  ModpackSummary,
  ModpackTarget,
} from '@shared/modpacks';
import { openSettings } from '../../app/ui';
import { toast, toastError } from '../../app/toasts';
import { useT } from '../../locales/i18n';
import { IpcError, isErrorCode } from '../../platform/ipc';
import { engineName, reportSetup } from '../editor/use-auto-translate-start';
import { requestIntegrationPanel } from '../integration/IntegrationButton';
import { modpacks } from './modpacks-store';

export function useModpackActions(gameId: GameId) {
  const t = useT();
  const guard = async (task: () => Promise<unknown>) => {
    try {
      await task();
    } catch (error) {
      if (isErrorCode(error, 'ABORTED')) return;
      if (isErrorCode(error, 'CONFLICT')) {
        toast({ tone: 'info', title: t.modpacks.busy });
        return;
      }
      const reason = error instanceof IpcError ? error.details?.reason : undefined;
      if (reason === 'not-mo2') {
        toast({ tone: 'warning', title: t.modpacks.notMo2, message: t.modpacks.notMo2Text });
        return;
      }
      if (reason === 'wrong-game' && error instanceof IpcError) {
        const name = typeof error.details?.gameName === 'string' ? error.details.gameName : '?';
        toast({
          tone: 'warning',
          title: t.modpacks.wrongGame,
          message: t.modpacks.wrongGameText(name),
        });
        return;
      }
      if (reason === 'no-paks' || reason === 'no-folder') {
        toast({
          tone: 'warning',
          title: reason === 'no-paks' ? t.modpacks.folder.noPaks : t.modpacks.folder.missing,
          message: t.modpacks.folder.noPaksText,
        });
        return;
      }
      if (reason === 'mo2-running' || reason === 'game-running') {
        const mo2 = reason === 'mo2-running';
        toast({
          tone: 'warning',
          title: mo2 ? t.modpacks.pack.mo2Running : t.modpacks.pack.gameRunning,
          message: mo2 ? t.modpacks.pack.mo2RunningText : t.modpacks.pack.gameRunningText,
        });
        return;
      }
      if (reason === 'pak-locked') {
        toast({ tone: 'warning', title: t.errors.FILE_LOCKED, message: t.projects.pakLocked });
        return;
      }
      if (isErrorCode(error, 'GAME_PATH_MISSING') || isErrorCode(error, 'TOOL_MISSING')) {
        const game = isErrorCode(error, 'GAME_PATH_MISSING');
        toast({
          tone: 'warning',
          title: game ? t.modpacks.noGame : t.modpacks.noTools,
          message: game ? t.modpacks.noGameText : t.modpacks.noToolsText,
        });
        requestIntegrationPanel();
        return;
      }
      toastError(error, t);
    }
  };
  const sanitized = (count: number) => {
    if (count > 0) toast({ tone: 'warning', title: t.projects.sanitized(count) });
  };
  /** Ошибки сборки пака с понятным текстом; остальное — в `guard`. */
  const packFailed = (error: unknown): void => {
    const pk = t.modpacks.pack;
    if (isErrorCode(error, 'NO_STRINGS')) {
      toast({ tone: 'info', title: pk.empty, message: pk.emptyText });
      return;
    }
    if (error instanceof IpcError && error.code === 'PACK_VERIFY_FAILED') {
      const owner = typeof error.details?.owner === 'string' ? error.details.owner : '';
      const reason = error.details?.reason;
      toast({
        tone: 'danger',
        title: t.errors.PACK_VERIFY_FAILED,
        message:
          reason === 'folder-taken'
            ? pk.folderTaken(owner)
            : reason === 'uuid-taken'
              ? pk.uuidTaken(owner)
              : reason === 'collides-game'
                ? pk.collidesGame
                : pk.verifyText,
      });
      return;
    }
    throw error;
  };
  /** Скан с итогом одним тостом; остановили — тоже тост. */
  const scanWith = (run: () => Promise<ModpackSummary>) =>
    guard(async () => {
      try {
        const project = await run();
        const continued = project.scan?.continued ?? null;
        const transferred = project.scan?.transferred ?? 0;
        toast({
          tone: 'success',
          title: t.modpacks.scanned,
          message: [
            t.modpacks.strings(project.scan?.strings ?? 0),
            ...(continued === null
              ? []
              : [
                  t.modpacks.continued(
                    continued.name,
                    continued.version,
                    continued.author,
                    continued.imported,
                  ),
                ]),
            ...(transferred > 0 ? [t.modpacks.transferred(transferred)] : []),
          ].join('. '),
        });
      } catch (error) {
        if (!isErrorCode(error, 'ABORTED')) throw error;
        toast({ tone: 'info', title: t.modpacks.scanStopped, message: t.modpacks.scanStoppedText });
      }
    });
  return {
    pick: () => guard(() => modpacks.pickSource(gameId)),
    clear: () => guard(() => modpacks.clearSource(gameId)),
    scan: (profile: string, language: string) =>
      scanWith(() => modpacks.scan(gameId, profile, language)),
    rescan: (project: ModpackSummary) => scanWith(() => modpacks.rescan(gameId, project)),
    addFolder: (language: string) => scanWith(() => modpacks.addFolder(gameId, language)),
    relocate: (modpackId: string) => scanWith(() => modpacks.relocate(gameId, modpackId)),
    cancelScan: (key: string) => guard(() => modpacks.cancelScan(gameId, key)),
    remove: (project: ModpackSummary) =>
      guard(async () => {
        await modpacks.remove(gameId, project.id);
        toast({ tone: 'info', title: t.modpacks.removed(project.name) });
      }),
    /** Авто-перевод сборки движком из настроек; итог — одним тостом. */
    translate: (modpackId: string, choice: EngineChoice, scope: ModpackScope) =>
      guard(async () => {
        const auto = t.editor.auto;
        let result;
        try {
          result = await modpacks.translate(gameId, modpackId, choice, scope);
        } catch (error) {
          if (reportSetup(t, choice, error)) return;
          throw error;
        }
        if (result.status === 'cancelled') {
          toast({
            tone: 'info',
            title: auto.cancelled,
            message: auto.cancelledText(result.translated),
          });
        } else if (result.status === 'stopped' && result.stop !== null) {
          const fixable = result.stop === 'auth' || result.stop === 'quota';
          const said =
            choice.engine === 'cloud' && result.detail !== null
              ? ` ${auto.serviceSaid(result.detail)}`
              : '';
          toast({
            tone: 'warning',
            title: auto.stopped[result.stop](engineName(t, choice)),
            message: `${auto.stoppedText(result.translated)}${said}`,
            ...(fixable
              ? { action: { label: auto.setupOpen, run: () => openSettings('cloud') } }
              : {}),
          });
        } else if (result.translated + result.failed === 0) {
          toast({ tone: 'info', title: t.modpacks.nothing });
        } else {
          toast({
            tone: result.failed > 0 ? 'warning' : 'success',
            title: auto.done(result.translated),
            ...(result.failed > 0 ? { message: t.modpacks.failedText(result.failed) } : {}),
          });
        }
      }),
    /** Решение по сверке; `then` — после записи (экран перечитывает строки). */
    decide: (
      modpackId: string,
      decision: ModpackDecision,
      target: ModpackTarget,
      then: () => void,
    ) =>
      guard(async () => {
        const changed = await modpacks.decide(gameId, modpackId, decision, target);
        then();
        // Для одной строки итог виден в панели; тост — только для выборки.
        if ('keys' in target && target.keys.length === 1 && changed === 1) return;
        toast({
          tone: changed > 0 ? 'success' : 'info',
          title: changed > 0 ? t.modpacks.ws.decide.done(changed) : t.modpacks.ws.decide.nothing,
        });
      }),
    /** Собрать пак перевода сборки; итог — тост с кнопкой «Показать в папке». */
    pack: (modpackId: string) =>
      guard(async () => {
        const pk = t.modpacks.pack;
        try {
          const report = await modpacks.pack(gameId, modpackId);
          toast({
            tone: 'success',
            title: pk.done(report.version),
            message: pk.stats(
              report.files,
              report.translated,
              report.fromGame,
              report.native,
              report.english,
            ),
            action: {
              label: t.projects.reveal,
              run: () => void modpacks.revealOutput(report.outputPath).catch(() => undefined),
            },
          });
          sanitized(report.sanitized);
        } catch (error) {
          packFailed(error);
        }
      }),
    /** Собрать пак и поставить модом в MO2. */
    install: (modpackId: string) =>
      guard(async () => {
        const pk = t.modpacks.pack;
        try {
          const { report, install } = await modpacks.install(gameId, modpackId);
          toast({
            tone: 'success',
            title: pk.installed(install.mod, report.version),
            message:
              install.disabled.length > 0
                ? `${pk.installedText} ${pk.disabled(install.disabled.join(', '))}`
                : pk.installedText,
            action: {
              label: pk.revealMod,
              run: () => void modpacks.revealOutput(install.pakPath).catch(() => undefined),
            },
          });
          sanitized(report.sanitized);
        } catch (error) {
          packFailed(error);
        }
      }),
    cancelPack: (modpackId: string) => guard(() => modpacks.cancelPack(gameId, modpackId)),
    configure: (modpackId: string, settings: ModpackPackSettings) =>
      guard(() => modpacks.configure(gameId, modpackId, settings)),
    pause: (modpackId: string) => guard(() => modpacks.pause(gameId, modpackId)),
    resume: (modpackId: string) => guard(() => modpacks.resume(gameId, modpackId)),
    stop: (modpackId: string) => guard(() => modpacks.stop(gameId, modpackId)),
  };
}
