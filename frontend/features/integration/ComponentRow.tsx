// Строка компонента в папке игры (MSC: MSCLoc API): назначение, версия, папка модов, состояние
// и действие. Нет загрузчика — ссылка на него; во время установки — полоса загрузки.
import { Download, ExternalLink, RefreshCw, Trash2 } from 'lucide-react';
import type { ComponentDescriptor, ComponentStatus, GameId } from '@shared/games';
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

const STATE_TONE: Record<ComponentStatus['state'], Tone> = {
  installed: 'success',
  missing: 'warning',
  update: 'warning',
  foreign: 'info',
  blocked: 'danger',
  unavailable: 'neutral',
};

export function ComponentRow(props: {
  gameId: GameId;
  component: ComponentDescriptor;
  status: ComponentStatus | undefined;
  busy: boolean;
  progress: ToolProgress | undefined;
}) {
  const { t, language } = useLocale();
  const integration = t.integration;
  const actions = useIntegrationActions(props.gameId);
  const { component, status } = props;
  useActivityView({ kind: 'component', gameId: props.gameId, componentId: component.id });
  const state = status?.state ?? 'unavailable';
  const loader = component.requires;

  const meta = [
    status?.installedVersion ?? component.version,
    formatBytes(component.sizeBytes, language),
  ]
    .filter(Boolean)
    .join(' · ');
  const note =
    state === 'unavailable'
      ? integration.componentNoGame
      : state === 'blocked'
        ? status?.reason === 'loader-unsupported'
          ? integration.componentMelon
          : integration.componentNoLoader(loader?.name ?? '')
        : state === 'foreign'
          ? integration.componentForeign
          : status?.location != null
            ? integration.componentWhere(status.location)
            : null;
  const fraction =
    props.progress === undefined || props.progress.total === 0
      ? null
      : props.progress.done / props.progress.total;
  const install = () => void actions.installComponent(component.id, component.name);

  return (
    <div className="mat-plate mat-interactive rounded-plate p-3">
      <span className="frost-layer frost-blur" aria-hidden />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
        <div className="min-w-0 flex-[1_1_11rem]">
          <span className="block truncate text-body font-semibold text-fg">{component.name}</span>
          <p className="mt-0.5 font-mono text-caption text-fg-3">{meta}</p>
          <p className="text-caption text-fg-3">
            {integration.componentPurpose[component.id] ?? ''}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-3">
          {!props.busy && (
            <Badge tone={STATE_TONE[state]}>{integration.componentStates[state]}</Badge>
          )}
          {props.busy ? null : state === 'blocked' && loader !== null ? (
            <Button
              size="sm"
              variant="tinted"
              tone="info"
              icon={<ExternalLink {...ICON_SM} />}
              onClick={() => void call('app:openExternal', { url: loader.homepage })}
            >
              {integration.getLoader(loader.name)}
            </Button>
          ) : state === 'installed' ? (
            <IconButton
              size="sm"
              label={integration.remove}
              icon={<Trash2 {...ICON_SM} />}
              hoverTone
              tone="danger"
              onClick={() => void actions.removeComponent(component.id, component.name)}
            />
          ) : state === 'missing' || state === 'update' || state === 'foreign' ? (
            <Button
              size="sm"
              variant="tinted"
              tone={state === 'missing' ? 'success' : 'warning'}
              icon={state === 'missing' ? <Download {...ICON_SM} /> : <RefreshCw {...ICON_SM} />}
              onClick={install}
            >
              {state === 'missing'
                ? integration.install
                : state === 'update'
                  ? integration.update
                  : integration.replace}
            </Button>
          ) : null}
        </div>
      </div>
      {note !== null && !props.busy && (
        <p
          className={cx(
            'mt-2 truncate text-caption',
            state === 'blocked' ? 'text-warning' : 'text-fg-4',
          )}
          title={note}
        >
          {note}
        </p>
      )}
      {props.busy && (
        <div className="mt-3">
          <ProgressBar value={fraction} tone="success" label={component.name} />
        </div>
      )}
    </div>
  );
}
