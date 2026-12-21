// «Авто-перевод» — развитие панели 1.x: кнопка, панель и пилюля прогресса — один элемент.
// Нажатие: боковые линии втягиваются к кнопке, кнопка уходит вверх, и на её уровне
// раскрывается карточка (из центра вниз и в стороны; прогресс, поиск и таблица плавно
// сдвигаются вниз). Переход в настройки из карточки её не закрывает. «Начать
// перевод»: карточка сворачивается обратно, и из той же точки вырастает пилюля, а по линиям
// к ней бегут световые импульсы. Конец — пилюля снова становится кнопкой. При «меньше
// движения» всё появляется без анимации.
import {
  Check,
  ChevronUp,
  Cloud,
  Cpu,
  Info,
  Languages,
  Lock,
  Pause,
  Play,
  Sparkles,
  Square,
} from 'lucide-react';
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from 'react';
import { canAutoTranslate } from '@shared/account';
import type { TranslationEngineId } from '@shared/translation';
import { updateSettings, useSettings } from '../../app/settings';
import { toast } from '../../app/toasts';
import { openSettings, useUi } from '../../app/ui';
import { cx, ICON, ICON_SM } from '../../design/cx';
import { useModalOpen } from '../../design/layers/layers';
import { Button } from '../../design/primitives/Button';
import { IconButton } from '../../design/primitives/IconButton';
import { Switch } from '../../design/primitives/Controls';
import { Tooltip } from '../../design/primitives/Tooltip';
import { useLocale, useT } from '../../locales/i18n';
import { localReadiness, modelLabel, refreshAi, useAi } from '../ai/ai-store';
import { cloudReadiness, refreshCloud, useCloud } from '../cloud/cloud-store';
import { useAccount } from '../account/account-store';
import { SignInWaiting } from '../account/SignInWaiting';
import { useSignIn } from '../account/use-sign-in';
import { DiscordIcon } from '../../shared/icons';
import {
  pauseAutoTranslate,
  resumeAutoTranslate,
  stopAutoTranslate,
  useAutoTranslate,
} from './auto-translate';
import type { EditorStore } from './editor-store';
import type { AutoTranslateChoice } from './use-auto-translate-start';
import { lessonAnchor } from '../lessons/anchors';

/**
 * Центр рабочей области: линии по бокам и кнопка (или пилюля, пока идёт перевод).
 * `open` — раскрыта панель: линии втянуты, кнопка ушла в панель.
 */
export function AutoTranslateSlot(props: {
  projectId: string;
  store: EditorStore;
  enabled: boolean;
  open: boolean;
  onOpen: () => void;
  triggerRef: RefObject<HTMLButtonElement | null>;
}) {
  const { projectId, store, enabled, open, onOpen, triggerRef } = props;
  const t = useT();
  const auto = t.editor.auto;
  const job = useAutoTranslate(projectId);
  // Анимация «вырастания» — только при смене кнопка ↔ пилюля, не при открытии редактора.
  const [morphed, setMorphed] = useState(false);
  const wasRunning = useRef(job !== null);
  useEffect(() => {
    if (wasRunning.current !== (job !== null)) setMorphed(true);
    wasRunning.current = job !== null;
  }, [job]);

  const onButton = () => {
    if (!enabled) {
      toast({ tone: 'info', title: t.common.soon, message: t.editor.autoTranslateSoon });
      return;
    }
    if (store.getUntranslated().length === 0) {
      toast({ tone: 'info', title: auto.nothing });
      return;
    }
    onOpen();
  };

  const state = job !== null ? 'running' : open ? 'open' : 'idle';
  const percent = job !== null && job.total > 0 ? Math.floor((job.done / job.total) * 100) : 0;
  return (
    <div
      className="atp-slot"
      data-state={state}
      data-paused={job?.paused === true || undefined}
      {...lessonAnchor('editor.auto')}
    >
      <span className="ai-line" aria-hidden />
      {job !== null ? (
        <div
          key="pill"
          className={cx('ai-run', morphed && 'atp-grow')}
          data-paused={job.paused || undefined}
          role="status"
          aria-live="polite"
          title={auto.progressTitle(job.done, job.total)}
        >
          <Sparkles {...ICON_SM} className="flex-none" />
          <span className="min-w-0 flex-1 truncate pl-1.5 text-label font-semibold tabular-nums">
            {job.stopping
              ? auto.stopping
              : job.paused
                ? auto.paused(percent)
                : auto.running(percent)}
          </span>
          <IconButton
            size="sm"
            label={job.paused ? auto.resume : auto.pause}
            icon={job.paused ? <Play {...ICON_SM} /> : <Pause {...ICON_SM} />}
            disabled={job.stopping}
            onClick={() => void (job.paused ? resumeAutoTranslate() : pauseAutoTranslate())}
          />
          <IconButton
            size="sm"
            label={auto.stop}
            icon={<Square {...ICON_SM} />}
            disabled={job.stopping}
            onClick={() => void stopAutoTranslate()}
          />
          <span className="ai-run-bar" style={{ width: `${percent}%` }} aria-hidden />
        </div>
      ) : (
        <Button
          key="button"
          ref={triggerRef}
          variant="tinted"
          tone="ai"
          className={cx('atp-trigger relative isolate h-11 flex-none px-6', morphed && 'atp-grow')}
          icon={<Sparkles {...ICON_SM} />}
          aria-expanded={enabled ? open : undefined}
          tabIndex={open ? -1 : undefined}
          onClick={onButton}
        >
          <span className="editor-frost" aria-hidden />
          {t.editor.autoTranslate}
        </Button>
      )}
      <span className="ai-line" data-side="right" aria-hidden />
    </div>
  );
}

type EngineCard = {
  id: TranslationEngineId;
  icon: ReactNode;
  title: string;
  text: string;
  available: boolean;
  /** Подпись — предупреждение (локальный ИИ не готов). */
  warn?: boolean;
};

/**
 * Панель под рядом прогресса: движок слева, что будет переведено и «Начать» справа. В режиме
 * `repair` («Исправить с ИИ» сборки) — исправление: справа «Исправление», что сделает ИИ по
 * пунктам и «Исправить»; у Google — что он прежний перевод не видит.
 */
export function AutoTranslatePanel(props: {
  open: boolean;
  /** Что делает панель: перевод (по умолчанию) или исправление с опорой на прежний перевод. */
  mode?: 'translate' | 'repair';
  /** Сколько строк будет переведено. */
  count: number;
  /** Подпись к числу (по умолчанию — «строк без перевода»). */
  countLabel?: (count: number) => string;
  /** Подсказка, что не переводится (по умолчанию — для редактора). */
  note?: string;
  /** Строка под числом: что именно переводится (мод, категория). */
  caption?: string;
  /**
   * Строки меню без кода перевода в очереди: переводить ли и их (с их переводом пак не виден в
   * списке модов игры). Нет — таких строк нет.
   */
  noHandle?: { count: number; checked: boolean; onChange: (checked: boolean) => void };
  onClose: (reason: 'dismiss' | 'start') => void;
  onStart: (choice: AutoTranslateChoice) => void;
}) {
  const { t, language } = useLocale();
  const auto = t.editor.auto;
  const modalOpen = useModalOpen();
  const settings = useSettings();
  const [engine, setEngine] = useState<TranslationEngineId>(settings.translation.engine);
  const aiStatus = useAi((state) => state.status);
  const local = localReadiness(aiStatus, settings.translation.localModel);
  const cloudStatus = useCloud((state) => state.status);
  const cloud = cloudReadiness(cloudStatus, settings);
  const providerName = t.settings.cloud.providers;
  // Авто-перевод — участникам: гостю карточка под замком, вход — прямо здесь (проверка — в main).
  const tier = useAccount((state) => state.tier);
  const guest = !canAutoTranslate(tier);
  const signingIn = useAccount((state) => state.pending);
  const signIn = useSignIn();
  const panel = useRef<HTMLDivElement>(null);
  const count = props.count;
  const repair = props.mode === 'repair';
  const fix = auto.repair;

  // Состояние Ollama — при каждом раскрытии и после окна настроек: её могли запустить,
  // остановить или скачать модель.
  const settingsOpen = useUi((state) => state.settings.open);
  useEffect(() => {
    if (!props.open || settingsOpen) return;
    void refreshAi().catch(() => undefined);
    void refreshCloud().catch(() => undefined);
  }, [props.open, settingsOpen]);

  const choose = (next: TranslationEngineId) => {
    setEngine(next);
    if (next !== settings.translation.engine) {
      void updateSettings({ translation: { engine: next } }).catch(() => undefined);
    }
  };
  // Панель остаётся открытой: после настроек можно сразу начать перевод.
  const openAiSettings = (origin: HTMLElement) => openSettings('ai', origin);
  const openCloudSettings = (origin: HTMLElement) => openSettings('cloud', origin);

  const engines: EngineCard[] = [
    {
      id: 'google',
      icon: <Languages {...ICON} />,
      title: auto.google,
      // Исправлению Google не помогает: прежний перевод он не видит.
      text: repair ? fix.googleText : auto.googleText,
      available: true,
      ...(repair ? { warn: true } : {}),
    },
    {
      id: 'ollama',
      icon: <Cpu {...ICON} />,
      title: auto.local,
      text:
        local.state === 'ready' && local.model !== null
          ? auto.localModel(modelLabel(local.model))
          : {
              checking: auto.localChecking,
              missing: auto.localMissing,
              stopped: auto.localStopped,
              'no-model': auto.localNoModel,
              ready: auto.localChecking,
            }[local.state],
      available: true,
      warn: local.state !== 'ready' && local.state !== 'checking',
    },
    {
      id: 'cloud',
      icon: <Cloud {...ICON} />,
      title: auto.cloud,
      text:
        cloud.state === 'checking'
          ? auto.cloudChecking
          : cloud.state === 'ready'
            ? auto.cloudModel(providerName[cloud.provider], cloud.model)
            : cloud.state === 'no-url'
              ? auto.cloudNoUrl(providerName[cloud.provider])
              : cloud.state === 'no-key'
                ? auto.cloudNoKey(providerName[cloud.provider])
                : auto.cloudNoModel(providerName[cloud.provider]),
      available: true,
      warn: cloud.state !== 'checking' && cloud.state !== 'ready',
    },
  ];
  const needsSetup =
    (engine === 'ollama' && local.state !== 'ready') ||
    (engine === 'cloud' && cloud.state !== 'ready');

  // Фокус — на выбранный движок, когда карточка начала раскрываться.
  useEffect(() => {
    if (!props.open) return undefined;
    const frame = requestAnimationFrame(() => {
      panel.current
        ?.querySelector<HTMLButtonElement>(guest ? '.atp-lock-button' : '[aria-checked="true"]')
        ?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [props.open, guest]);

  // Esc сворачивает панель (если поверх не открыто окно).
  useEffect(() => {
    if (!props.open || modalOpen) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      props.onClose('dismiss');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [props, modalOpen]);

  return (
    <div
      ref={panel}
      className="atp"
      data-open={props.open || undefined}
      aria-hidden={!props.open}
      inert={!props.open}
    >
      <div className="atp-clip">
        <div
          className="atp-card"
          data-locked={guest || undefined}
          {...lessonAnchor('editor.autoCard')}
        >
          <div className="atp-body" inert={guest} aria-hidden={guest || undefined}>
            <fieldset
              className="tool-group atp-group atp-rise"
              style={{ '--i': 0 } as CSSProperties}
              {...lessonAnchor('editor.autoEngines')}
            >
              <legend className="tool-group-label">{auto.panelEngine}</legend>
              <div role="radiogroup" aria-label={auto.panelEngine} className="atp-engines">
                {engines.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={item.id === engine}
                    disabled={!item.available}
                    className="atp-engine"
                    onClick={() => choose(item.id)}
                  >
                    <span className="atp-engine-icon">{item.icon}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-body font-semibold text-fg">
                        {item.title}
                      </span>
                      <span
                        className={cx(
                          'block truncate text-caption',
                          item.warn === true ? 'text-warning' : 'text-fg-3',
                        )}
                      >
                        {item.warn === true && <span className="atp-warn-dot" aria-hidden />}
                        {item.text}
                      </span>
                    </span>
                    <span className="atp-radio" aria-hidden />
                  </button>
                ))}
              </div>
            </fieldset>
            <fieldset
              className="tool-group atp-group atp-group-translate atp-rise"
              style={{ '--i': 1 } as CSSProperties}
              data-mode={repair ? 'repair' : undefined}
              {...lessonAnchor('editor.autoStart')}
            >
              <legend className="tool-group-label">
                {repair ? fix.title : auto.panelTranslate}
              </legend>
              <div className="flex items-baseline gap-2 pt-1">
                <span className="atp-count">{count.toLocaleString(language)}</span>
                <span className="text-label text-fg-2">
                  {(props.countLabel ?? auto.countLabel)(count)}
                </span>
                <Tooltip label={props.note ?? auto.skipNote}>
                  <span
                    className="ml-auto self-center text-fg-4 transition-colors hover:text-fg-2"
                    tabIndex={0}
                    aria-label={props.note ?? auto.skipNote}
                  >
                    <Info {...ICON_SM} />
                  </span>
                </Tooltip>
              </div>
              {props.caption !== undefined && (
                <p className="mt-1 truncate text-caption text-fg-3" title={props.caption}>
                  {props.caption}
                </p>
              )}
              {/* Строки меню без кода перевода: по умолчанию не переводятся — пак остаётся виден в
                  списке модов игры. Включили — подпись янтарная. */}
              {props.noHandle !== undefined && (
                <div className="atp-option" data-on={props.noHandle.checked || undefined}>
                  <span className="min-w-0 flex-1">
                    <span className="block text-label text-fg-2">
                      {auto.noHandle(props.noHandle.count)}
                    </span>
                    <span className="atp-option-hint block text-caption">{auto.noHandleHint}</span>
                  </span>
                  <Switch
                    checked={props.noHandle.checked}
                    onChange={props.noHandle.onChange}
                    label={auto.noHandle(props.noHandle.count)}
                  />
                </div>
              )}
              {/* Исправление — что сделает ИИ, по пунктам: видно сразу, не в подсказке. */}
              {repair && (
                <ul className="atp-points">
                  {fix.points.map((point) => (
                    <li key={point}>
                      <Check size={12} strokeWidth={2.4} className="flex-none" aria-hidden />
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>
              )}
              {repair && engine === 'google' && (
                <p className="mt-2 text-caption text-warning">{fix.googleHint}</p>
              )}
              <span className="flex-1" />
              {((engine === 'ollama' && local.state === 'ready') ||
                (engine === 'cloud' && cloud.state === 'ready')) && (
                <button
                  type="button"
                  className="atp-link mt-3 self-start"
                  onClick={(event) =>
                    engine === 'cloud'
                      ? openCloudSettings(event.currentTarget)
                      : openAiSettings(event.currentTarget)
                  }
                >
                  {auto.change}
                </button>
              )}
              {needsSetup && engine === 'cloud' ? (
                <Button
                  variant="tinted"
                  tone="ai"
                  className="mt-3 h-10 w-full"
                  icon={<Cloud {...ICON_SM} />}
                  disabled={cloud.state === 'checking'}
                  onClick={(event) => openCloudSettings(event.currentTarget)}
                >
                  {auto.cloudSetup}
                </Button>
              ) : needsSetup ? (
                <Button
                  variant="tinted"
                  tone="ai"
                  className="mt-3 h-10 w-full"
                  icon={<Cpu {...ICON_SM} />}
                  disabled={local.state === 'checking'}
                  onClick={(event) => openAiSettings(event.currentTarget)}
                >
                  {auto.localSetup}
                </Button>
              ) : (
                <Button
                  variant="tinted"
                  tone={repair ? 'ai' : 'success'}
                  className="atp-start mt-3 h-10 w-full"
                  icon={repair ? <Sparkles {...ICON_SM} /> : <Play {...ICON_SM} />}
                  disabled={count === 0}
                  onClick={() => {
                    props.onClose('start');
                    props.onStart(
                      engine === 'ollama' && local.model !== null
                        ? { engine, model: local.model }
                        : engine === 'cloud' && cloud.state === 'ready'
                          ? { engine, model: cloud.model, provider: cloud.provider }
                          : { engine },
                    );
                  }}
                >
                  {repair ? fix.start : auto.start}
                </Button>
              )}
            </fieldset>
          </div>
          {guest && (
            <div className="atp-lock">
              <div className="atp-rise max-w-sm" style={{ '--i': 0 } as CSSProperties}>
                <span className="atp-lock-icon">
                  <Lock size={20} strokeWidth={1.75} />
                </span>
                <p className="text-title font-semibold text-fg">{auto.lockTitle}</p>
                <p className="mt-1 text-label text-fg-2">{auto.lockText}</p>
                <Button
                  variant="solid"
                  tone="discord"
                  className="atp-lock-button mx-auto mt-4 h-10 px-6"
                  icon={<DiscordIcon size={16} />}
                  loading={signingIn}
                  onClick={() => signIn()}
                >
                  {t.account.signIn}
                </Button>
                {signingIn && (
                  <p className="mt-2 text-caption text-fg-3">
                    <SignInWaiting />
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
        <div className="atp-tab-row">
          <button
            type="button"
            className="atp-tab"
            aria-label={auto.collapse}
            title={auto.collapse}
            onClick={() => props.onClose('dismiss')}
          >
            <ChevronUp size={12} strokeWidth={2} />
          </button>
        </div>
      </div>
    </div>
  );
}
