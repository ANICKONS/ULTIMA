// Строка инструмента: состояние, версия и размер, действие. Во время установки —
// полоса прогресса с этапом и кнопкой отмены.
import { Download, ExternalLink, RefreshCw, Trash2, X } from 'lucide-react';
import type { GameId, ToolDescriptor, ToolStatus } from '@shared/games';
import { cx, ICON_SM, type Tone } from '../../design/cx';
import { Button } from '../../design/primitives/Button';
import { Badge, ProgressBar } from '../../design/primitives/Controls';
import { IconButton } from '../../design/primitives/IconButton';
import { useLocale } from '../../locales/i18n';
import { call } from '../../platform/ipc';
import { formatBytes } from '../../shared/format';
import { useActivityView } from '../activity/activity-store';
import { useIntegrationActions } from './actions';
import type { ToolProgress } from './integration-store';

const STATE_TONE: Record<ToolStatus['state'], Tone> = {
  installed: 'success',
  missing: 'danger',
  update: 'warning',
  corrupt: 'danger',
};

export function ToolRow(props: {
  gameId: GameId;
  tool: ToolDescriptor;
  status: ToolStatus | undefined;
  busy: boolean;
  progress: ToolProgress | undefined;
  compact?: boolean;
}) {
  const { t, language } = useLocale();
  const actions = useIntegrationActions(props.gameId);
  const { tool, status } = props;
  // Строка на экране (панель или карточка подготовки) — панелька установки в углу не нужна.
  useActivityView({ kind: 'tool', gameId: props.gameId, toolId: tool.id });
  const state = status?.state ?? 'missing';
  const isRuntime = tool.kind === 'runtime';
  const viaWinget = isRuntime && tool.installVia === 'winget';
  const tone: Tone =
    state === 'missing' && tool.requiredFor === 'optional' ? 'neutral' : STATE_TONE[state];

  const meta = [
    status?.installedVersion ?? tool.version,
    !isRuntime && tool.sizeBytes > 0 ? formatBytes(tool.sizeBytes, language) : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const fraction =
    props.progress === undefined ||
    props.progress.total === 0 ||
    props.progress.phase !== 'download'
      ? null
      : props.progress.done / props.progress.total;

  return (
    <div className={cx('mat-plate mat-interactive rounded-plate', props.compact ? 'p-3' : 'p-3.5')}>
      <span className="frost-layer frost-blur" aria-hidden />
      {/* Состояние и действие переносятся под текст, когда строке не хватает ширины
          (узкая панель интеграции): текст тогда не дробится на три строки. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
        <div className="min-w-0 flex-[1_1_11rem]">
          <div className="flex items-center gap-2">
            <span className="truncate text-body font-semibold text-fg">{tool.name}</span>
            {isRuntime && <Badge>{t.integration.runtime}</Badge>}
          </div>
          {/* Версия и размер — первой строкой, назначение — всегда второй: так строка
              инструмента узкая и помещается в панель 380 px. */}
          <p className="mt-0.5 font-mono text-caption text-fg-3">{meta}</p>
          <p className="text-caption text-fg-4">
            {tool.requiredFor === 'open'
              ? t.integration.requiredOpen
              : tool.requiredFor === 'pack'
                ? t.integration.requiredPack
                : t.integration.optional}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-3">
          {!props.busy && <Badge tone={tone}>{t.integration.states[state]}</Badge>}
          {props.busy ? (
            // Установку среды (winget) не прерываем: остановленный установщик Windows хуже.
            !isRuntime && (
              <IconButton
                size="sm"
                label={t.common.cancel}
                icon={<X {...ICON_SM} />}
                onClick={() => void actions.cancel(tool.id)}
              />
            )
          ) : viaWinget && state !== 'installed' ? (
            <span className="flex items-center gap-1.5">
              {tool.homepage !== undefined && (
                <IconButton
                  size="sm"
                  label={t.integration.downloadPage}
                  icon={<ExternalLink {...ICON_SM} />}
                  onClick={() => void call('app:openExternal', { url: tool.homepage ?? '' })}
                />
              )}
              <Button
                size="sm"
                variant="tinted"
                tone="success"
                icon={<Download {...ICON_SM} />}
                onClick={() => void actions.install(tool.id, tool.name, tool.homepage)}
              >
                {t.integration.install}
              </Button>
            </span>
          ) : isRuntime ? (
            state !== 'installed' &&
            tool.homepage !== undefined && (
              <Button
                size="sm"
                variant="tinted"
                tone="info"
                icon={<ExternalLink {...ICON_SM} />}
                onClick={() => void call('app:openExternal', { url: tool.homepage ?? '' })}
              >
                {t.integration.download}
              </Button>
            )
          ) : state === 'installed' ? (
            <IconButton
              size="sm"
              label={t.integration.remove}
              icon={<Trash2 {...ICON_SM} />}
              hoverTone
              tone="danger"
              onClick={() => void actions.remove(tool.id)}
            />
          ) : (
            <Button
              size="sm"
              variant="tinted"
              tone={state === 'update' ? 'warning' : 'success'}
              icon={state === 'missing' ? <Download {...ICON_SM} /> : <RefreshCw {...ICON_SM} />}
              onClick={() => void actions.install(tool.id, tool.name)}
            >
              {state === 'missing'
                ? t.integration.install
                : state === 'update'
                  ? t.integration.update
                  : t.integration.reinstall}
            </Button>
          )}
        </div>
      </div>
      {props.busy && (
        <div className="mt-3">
          <div className="mb-1.5 flex justify-between text-caption text-fg-3">
            <span>
              {props.progress === undefined
                ? t.common.loading
                : (t.integration.phases[props.progress.phase as 'download'] ??
                  props.progress.phase)}
            </span>
            {fraction !== null && <span className="tabular">{Math.round(fraction * 100)}%</span>}
          </div>
          <ProgressBar value={fraction} tone="success" />
        </div>
      )}
      {isRuntime && state !== 'installed' && (!props.compact || viaWinget) && (
        <p className="mt-2 text-caption text-fg-4">
          {viaWinget ? t.integration.runtimeWingetHint : t.integration.runtimeHint}
        </p>
      )}
    </div>
  );
}
