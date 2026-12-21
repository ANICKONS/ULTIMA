// Запуск авто-перевода из панели редактора: задача и итог одним тостом.
import type { CloudProviderId } from '@shared/cloud';
import type { GameId } from '@shared/games';
import type { TranslationEngineId } from '@shared/translation';
import { toast, toastError } from '../../app/toasts';
import { openSettings } from '../../app/ui';
import { useT } from '../../locales/i18n';
import type { Messages } from '../../locales/ru';
import { IpcError } from '../../platform/ipc';
import { startAutoTranslate, type AutoTranslateOutcome } from './auto-translate';
import type { EditorStore } from './editor-store';

/** Что выбрано в панели: движок, у локального ИИ — модель Ollama, у облачной — сервис и модель. */
export interface AutoTranslateChoice {
  engine: TranslationEngineId;
  model?: string;
  provider?: CloudProviderId;
}

export const engineName = (t: Messages, choice: AutoTranslateChoice): string =>
  choice.engine === 'cloud' && choice.provider !== undefined
    ? t.settings.cloud.providers[choice.provider]
    : { google: t.editor.auto.google, ollama: t.editor.auto.local, cloud: t.editor.auto.cloud }[
        choice.engine
      ];

function report(
  t: Messages,
  choice: AutoTranslateChoice,
  outcome: AutoTranslateOutcome,
  onShowChecks: () => void,
  onShowDrafts: () => void,
): void {
  const auto = t.editor.auto;
  if (outcome.saveError !== null) toastError(outcome.saveError, t, t.editor.saveFailed);
  if (outcome.status === 'cancelled') {
    toast({ tone: 'info', title: auto.cancelled, message: auto.cancelledText(outcome.applied) });
  } else if (outcome.status === 'stopped' && outcome.stop !== null) {
    // Ключ не подошёл или кончились средства — исправляется в настройках «Перевод».
    const fixable = outcome.stop === 'auth' || outcome.stop === 'quota';
    // Облачный сервис объясняет отказ сам («модель не поддерживает…») — показываем как есть.
    const said =
      choice.engine === 'cloud' && outcome.detail !== null
        ? ` ${auto.serviceSaid(outcome.detail)}`
        : '';
    toast({
      tone: 'warning',
      title: auto.stopped[outcome.stop](engineName(t, choice)),
      message: `${auto.stoppedText(outcome.applied)}${said}`,
      ...(fixable ? { action: { label: auto.setupOpen, run: () => openSettings('cloud') } } : {}),
    });
  } else if (outcome.failed > 0) {
    toast({
      tone: 'warning',
      title: auto.done(outcome.applied),
      message: auto.failedText(outcome.failed),
      action: { label: auto.show, run: onShowChecks },
    });
  } else {
    // Переведённое — черновики: тост ведёт к ним.
    toast({
      tone: 'success',
      title: auto.done(outcome.applied),
      message: outcome.saveError === null ? auto.savedDrafts : auto.drafts,
      ...(outcome.applied > 0 ? { action: { label: auto.showDrafts, run: onShowDrafts } } : {}),
    });
  }
}

/**
 * Движок не готов: нет Ollama или модели — тост ведёт в «Локальный ИИ»; нет ключа или
 * модели облачного сервиса — в «Перевод».
 */
export function reportSetup(t: Messages, choice: AutoTranslateChoice, error: unknown): boolean {
  const reason = error instanceof IpcError ? error.details?.reason : undefined;
  const auto = t.editor.auto;
  // Гостю (или без связи с Discord дольше 7 дней) авто-перевод закрыт — вход в «Аккаунте».
  if (error instanceof IpcError && error.code === 'TIER_REQUIRED') {
    toast({
      tone: 'warning',
      title: auto.needsLoginTitle,
      message: auto.needsLogin,
      action: { label: t.account.signIn, run: () => openSettings('account') },
    });
    return true;
  }
  if (choice.engine === 'cloud') {
    if (reason !== 'no-key' && reason !== 'no-model' && reason !== 'no-url' && reason !== 'bad-url')
      return false;
    toast({
      tone: 'warning',
      title:
        reason === 'no-key'
          ? auto.noKey
          : reason === 'no-model'
            ? auto.cloudNoModelTitle
            : auto.noUrl,
      message: auto.cloudSetupText,
      action: { label: auto.setupOpen, run: () => openSettings('cloud') },
    });
    return true;
  }
  if (reason !== 'no-ollama' && reason !== 'no-model') return false;
  toast({
    tone: 'warning',
    title: reason === 'no-ollama' ? auto.noOllama : auto.noModel,
    message: auto.setupText,
    action: { label: auto.setupOpen, run: () => openSettings('ai') },
  });
  return true;
}

/** Запуск перевода из панели: итог — один тост. `redo` — «Перевести заново» эти строки. */
export function useAutoTranslateStart(params: {
  gameId: GameId;
  projectId: string;
  store: EditorStore;
  language: string;
  onShowChecks: () => void;
  /** Показать черновики ИИ (фильтр «Черновики ИИ»). */
  onShowDrafts: () => void;
}): (
  choice: AutoTranslateChoice,
  redo?: readonly string[],
  /** Строки меню без кода перевода тоже (выбор в панели). */
  noHandle?: boolean,
) => void {
  const t = useT();
  return (choice, redo, noHandle) => {
    void (async () => {
      try {
        const outcome = await startAutoTranslate({
          gameId: params.gameId,
          projectId: params.projectId,
          store: params.store,
          engine: choice.engine,
          ...(choice.model === undefined ? {} : { model: choice.model }),
          ...(choice.provider === undefined ? {} : { provider: choice.provider }),
          target: params.language,
          ...(redo === undefined ? {} : { redo }),
          ...(noHandle === true ? { noHandle } : {}),
        });
        if (outcome === null) toast({ tone: 'info', title: t.editor.auto.nothing });
        else report(t, choice, outcome, params.onShowChecks, params.onShowDrafts);
      } catch (error) {
        if (!reportSetup(t, choice, error)) toastError(error, t);
      }
    })();
  };
}
