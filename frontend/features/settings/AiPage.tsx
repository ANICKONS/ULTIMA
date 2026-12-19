// «Локальный ИИ»: Ollama (работает, установлена или нет; свою ULTIMA может удалить), видеокарта
// и каталог моделей. Пока Ollama не установлена (или статус ещё не проверен), моделей не видно:
// скачать их всё равно некуда.
// Модель выбирается здесь же — её возьмёт «Авто-перевод → Локальный ИИ». Скачанная модель
// работает без интернета, текст никуда не уходит.
import {
  Check,
  Cpu,
  Download,
  HardDrive,
  MemoryStick,
  MonitorCog,
  Play,
  RefreshCw,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { LOCAL_MODELS, recommendedModel, type AiStatus, type CatalogModel } from '@shared/ai';
import { settingsStore, updateSettings, useSettings } from '../../app/settings';
import { toast, toastError } from '../../app/toasts';
import { ICON, ICON_SM, ICON_XS } from '../../design/cx';
import { Button } from '../../design/primitives/Button';
import { FloatingWindow } from '../../design/layers/FloatingWindow';
import { Badge, MetaChip, ProgressBar, Switch } from '../../design/primitives/Controls';
import { IconButton } from '../../design/primitives/IconButton';
import { Spinner } from '../../design/primitives/Spinner';
import { useLocale } from '../../locales/i18n';
import { formatBytes } from '../../shared/format';
import {
  cancelPull,
  installAi,
  modelLabel,
  pullModel,
  refreshAi,
  removeModel,
  startAi,
  uninstallAi,
  useAi,
  type AiProgress,
} from '../ai/ai-store';
import { SettingRow } from './SettingRow';
import { useActivityView } from '../activity/activity-store';
import { lessonAnchor } from '../lessons/anchors';

export function AiPage() {
  const { t, language } = useLocale();
  const ai = t.settings.ai;
  const settings = useSettings();
  const status = useAi((state) => state.status);
  const checking = useAi((state) => state.checking);
  const starting = useAi((state) => state.starting);
  const installing = useAi((state) => state.installing);
  const uninstalling = useAi((state) => state.uninstalling);
  const [uninstallFrom, setUninstallFrom] = useState<HTMLElement | null>(null);
  const fail = (error: unknown) => toastError(error, t);
  // Установка Ollama видна здесь: её панелька в углу появится, когда уйдут из раздела.
  useActivityView({ kind: 'ollama' });

  useEffect(() => {
    // Установлена, но не запущена — запускаем сразу, как при переводе: без сервера не видно
    // скачанных моделей. Своя Ollama работает, только пока открыта ULTIMA.
    void refreshAi()
      .then((current) => (current.server === 'stopped' ? startAi() : current))
      .catch(fail);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- проверка при открытии раздела

  const selected = settings.translation.localModel;
  const select = (name: string) =>
    void updateSettings({ translation: { localModel: name, engine: 'ollama' } }).catch(fail);
  const recommended = recommendedModel(status?.gpu?.vramBytes ?? null);
  const others =
    status?.installed.filter((item) => !LOCAL_MODELS.some((model) => model.ollama === item.name)) ??
    [];
  const showModels = status !== null && status.server !== 'missing';

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <SettingRow
          icon={<Cpu {...ICON} />}
          title="Ollama"
          lesson="ai.server"
          hint={
            uninstalling
              ? ai.uninstalling
              : starting
                ? (ai.phases.start ?? ai.stopped)
                : serverHint(t.settings.ai, status, installing)
          }
        >
          <ServerAction
            status={status}
            checking={checking}
            starting={starting}
            installing={installing}
            uninstalling={uninstalling}
            onStart={() => void startAi().catch(fail)}
            onInstall={() => void installAi().catch(fail)}
            onRefresh={() => void refreshAi().catch(fail)}
            onUninstall={setUninstallFrom}
          />
        </SettingRow>
        {installing !== null && (
          <ProgressBar
            value={installing.total > 0 ? installing.done / installing.total : null}
            label={ai.installing}
          />
        )}
        <SettingRow
          icon={<MonitorCog {...ICON} />}
          title={ai.gpu}
          lesson="ai.gpu"
          hint={
            status?.gpu == null
              ? ai.gpuUnknown
              : `${status.gpu.name} · ${formatBytes(status.gpu.vramBytes, language)}`
          }
        >
          <span />
        </SettingRow>
      </section>

      {showModels && (
        <section {...lessonAnchor('ai.models')}>
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h4 className="text-overline font-semibold text-fg-2 uppercase">{ai.models}</h4>
            <p className="text-caption text-fg-3">{ai.modelsHint}</p>
          </div>
          <ul className="space-y-2.5">
            {LOCAL_MODELS.map((model) => (
              <ModelCard
                key={model.id}
                model={model}
                status={status}
                recommended={model.id === recommended.id}
                selected={selected === model.ollama}
                onSelect={() => select(model.ollama)}
              />
            ))}
          </ul>
          {others.length > 0 && (
            <>
              <h4 className="mt-6 mb-3 text-overline font-semibold text-fg-2 uppercase">
                {ai.others}
              </h4>
              <ul className="space-y-2.5">
                {others.map((item) => (
                  <li key={item.name} className="ai-model mat-plate rounded-plate">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-body font-semibold text-fg">
                        {modelLabel(item.name)}
                      </span>
                      <span className="mt-1 block text-label text-fg-2">{ai.othersHint}</span>
                      <span className="mt-2.5 flex">
                        <MetaChip icon={<HardDrive {...ICON_XS} />} title={ai.size}>
                          {formatBytes(item.sizeBytes, language)}
                        </MetaChip>
                      </span>
                    </span>
                    <InstalledActions
                      name={item.name}
                      selected={selected === item.name}
                      onSelect={() => select(item.name)}
                    />
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      <UninstallWindow
        origin={uninstallFrom}
        modelsBytes={status?.installed.reduce((sum, item) => sum + item.sizeBytes, 0) ?? 0}
        onClose={() => setUninstallFrom(null)}
        onConfirm={(models) => {
          setUninstallFrom(null);
          // Что было скачано — до удаления: после него список моделей пуст.
          const downloaded = status?.installed ?? [];
          const bytes = downloaded.reduce((sum, item) => sum + item.sizeBytes, 0);
          void uninstallAi(models)
            .then(() =>
              toast({
                tone: 'success',
                ...(downloaded.length === 0
                  ? { title: ai.uninstalled }
                  : models
                    ? {
                        title: ai.uninstalledWithModels,
                        message: ai.uninstalledModels(
                          downloaded.length,
                          formatBytes(bytes, language),
                        ),
                      }
                    : { title: ai.uninstalled, message: ai.modelsKept }),
              }),
            )
            .catch(fail);
        }}
      />
    </div>
  );
}

/** Подтверждение удаления Ollama: модели — по желанию (их удаление освобождает больше всего места). */
function UninstallWindow(props: {
  origin: HTMLElement | null;
  modelsBytes: number;
  onClose: () => void;
  onConfirm: (models: boolean) => void;
}) {
  const { t, language } = useLocale();
  const ai = t.settings.ai;
  const [models, setModels] = useState(false);
  return (
    <FloatingWindow
      open={props.origin !== null}
      onClose={props.onClose}
      origin={props.origin}
      size="sm"
      icon={<Trash2 size={20} strokeWidth={1.6} />}
      title={ai.uninstallTitle}
      footer={
        <>
          <Button onClick={props.onClose}>{t.common.cancel}</Button>
          <Button variant="tinted" tone="danger" onClick={() => props.onConfirm(models)}>
            {ai.uninstallConfirm}
          </Button>
        </>
      }
    >
      <p className="text-body text-fg-2">{ai.uninstallText}</p>
      <div className="mat-plate mt-4 flex items-center gap-3 rounded-plate px-4 py-3">
        <span className="min-w-0 flex-1">
          <span className="block text-body font-semibold text-fg">{ai.uninstallModels}</span>
          <span className="mt-0.5 block text-label text-fg-3">{ai.uninstallModelsHint}</span>
        </span>
        {props.modelsBytes > 0 && (
          <MetaChip icon={<HardDrive {...ICON_XS} />}>
            {formatBytes(props.modelsBytes, language)}
          </MetaChip>
        )}
        <Switch checked={models} onChange={setModels} label={ai.uninstallModels} />
      </div>
    </FloatingWindow>
  );
}

function serverHint(
  ai: ReturnType<typeof useLocale>['t']['settings']['ai'],
  status: AiStatus | null,
  installing: AiProgress | null,
): string {
  if (installing !== null) return ai.phases[installing.phase ?? 'download'] ?? ai.installing;
  if (status === null) return ai.checking;
  if (status.server === 'running') {
    const version = status.version === null ? '' : ` · ${status.version}`;
    return `${status.managed ? ai.runningOwn : ai.running}${version}`;
  }
  return status.server === 'stopped' ? ai.stopped : ai.missing;
}

function ServerAction(props: {
  status: AiStatus | null;
  checking: boolean;
  starting: boolean;
  installing: AiProgress | null;
  uninstalling: boolean;
  onStart: () => void;
  onInstall: () => void;
  onRefresh: () => void;
  onUninstall: (origin: HTMLElement) => void;
}) {
  const { t } = useLocale();
  const ai = t.settings.ai;
  if (props.status === null || props.uninstalling) return <Spinner size={16} />;
  // Удалить можно только Ollama, которую поставила ULTIMA.
  const uninstall = props.status.removable && (
    <IconButton
      size="sm"
      tone="danger"
      hoverTone
      label={ai.uninstall}
      icon={<Trash2 {...ICON_SM} />}
      onClick={(event) => props.onUninstall(event.currentTarget)}
    />
  );
  if (props.status.server === 'running') {
    return (
      <span className="flex items-center gap-2">
        <Badge tone="success">{ai.connected}</Badge>
        <IconButton
          size="sm"
          label={ai.refresh}
          icon={<RefreshCw {...ICON_SM} />}
          loading={props.checking}
          onClick={props.onRefresh}
        />
        {uninstall}
      </span>
    );
  }
  if (props.status.server === 'stopped') {
    return (
      <span className="flex items-center gap-2">
        <Button
          variant="tinted"
          tone="success"
          icon={<Play {...ICON_SM} />}
          loading={props.starting}
          onClick={props.onStart}
        >
          {ai.start}
        </Button>
        {uninstall}
      </span>
    );
  }
  return (
    <Button
      variant="tinted"
      tone="ai"
      icon={<Download {...ICON_SM} />}
      loading={props.installing !== null}
      onClick={props.onInstall}
    >
      {ai.install}
    </Button>
  );
}

function ModelCard(props: {
  model: CatalogModel;
  status: AiStatus | null;
  recommended: boolean;
  selected: boolean;
  onSelect: () => void;
}) {
  const { t, language } = useLocale();
  const ai = t.settings.ai;
  const { model, status } = props;
  useActivityView({ kind: 'model', modelId: model.id });
  const pull = useAi((state) => state.pulls[model.id]);
  const installed = status?.installed.some((item) => item.name === model.ollama) === true;
  const vram = status?.gpu?.vramBytes ?? null;
  const tooBig = vram !== null && model.vramBytes > vram;
  const serverReady = status?.server === 'running';
  return (
    <li
      className="ai-model mat-plate rounded-plate"
      data-selected={(installed && props.selected) || undefined}
    >
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-body font-semibold text-fg">{model.name}</span>
          <span className="text-caption text-fg-3">{model.maker}</span>
          {props.recommended && <Badge tone="success">{ai.recommended}</Badge>}
        </span>
        <span className="mt-1 block text-label text-fg-2">{ai.blurbs[model.blurb]}</span>
        <span className="mt-2.5 flex flex-wrap gap-1.5">
          <MetaChip icon={<HardDrive {...ICON_XS} />} title={ai.size}>
            {formatBytes(model.sizeBytes, language)}
          </MetaChip>
          <MetaChip
            icon={tooBig ? <TriangleAlert {...ICON_XS} /> : <MemoryStick {...ICON_XS} />}
            tone={tooBig ? 'warning' : undefined}
            title={tooBig ? ai.tooBig : undefined}
          >
            {ai.vram(formatBytes(model.vramBytes, language))}
          </MetaChip>
        </span>
        {pull !== undefined && (
          <ProgressBar
            className="mt-2"
            value={pull.total > 0 ? pull.done / pull.total : null}
            label={ai.downloading}
          />
        )}
      </span>
      {pull !== undefined ? (
        <span className="flex items-center gap-2">
          <span className="text-caption text-fg-2 tabular-nums">
            {pull.total > 0 ? `${Math.floor((pull.done / pull.total) * 100)} %` : ai.downloading}
          </span>
          <IconButton
            size="sm"
            label={ai.cancel}
            icon={<X {...ICON_SM} />}
            onClick={() => void cancelPull(model.id)}
          />
        </span>
      ) : installed ? (
        <InstalledActions name={model.ollama} selected={props.selected} onSelect={props.onSelect} />
      ) : (
        <Button
          size="sm"
          icon={<Download {...ICON_SM} />}
          disabled={!serverReady}
          title={serverReady ? undefined : ai.needServer}
          onClick={() =>
            void pullModel(model.id)
              .then((next) => {
                // Скачанная модель становится выбранной, только если выбранной ещё нет.
                const current = settingsStore.get()?.translation.localModel ?? null;
                if (current === null || !next.installed.some((item) => item.name === current)) {
                  props.onSelect();
                }
              })
              .catch((error: unknown) => {
                if ((error as { code?: string }).code !== 'ABORTED') toastError(error, t);
              })
          }
        >
          {ai.download}
        </Button>
      )}
    </li>
  );
}

/** Скачанная модель: выбрать для перевода и удалить (второе нажатие подтверждает). */
function InstalledActions(props: { name: string; selected: boolean; onSelect: () => void }) {
  const { t } = useLocale();
  const ai = t.settings.ai;
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    if (!confirm) return undefined;
    const timer = setTimeout(() => setConfirm(false), 3000);
    return () => clearTimeout(timer);
  }, [confirm]);
  return (
    <span className="flex items-center gap-2">
      <Button
        size="sm"
        variant={props.selected ? 'tinted' : 'secondary'}
        tone={props.selected ? 'ai' : 'neutral'}
        icon={props.selected ? <Check {...ICON_SM} /> : undefined}
        aria-pressed={props.selected}
        onClick={props.onSelect}
      >
        {props.selected ? ai.selected : ai.select}
      </Button>
      <IconButton
        size="sm"
        tone={confirm ? 'danger' : 'neutral'}
        label={confirm ? ai.removeConfirm : ai.remove}
        icon={<Trash2 {...ICON_SM} />}
        onClick={() => {
          if (!confirm) {
            setConfirm(true);
            return;
          }
          setConfirm(false);
          void removeModel(props.name).catch((error: unknown) => toastError(error, t));
        }}
      />
    </span>
  );
}
