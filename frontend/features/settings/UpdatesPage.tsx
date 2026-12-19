// «Обновления»: версия и состояние, одна кнопка по состоянию (проверить, скачать,
// перезапустить), «Что нового» и переключатель автообновления.
import { Download, RefreshCw, RotateCw } from 'lucide-react';
import type { UpdateStatus } from '@shared/updates';
import { updateSettings, useSettings } from '../../app/settings';
import { toastError } from '../../app/toasts';
import { Logo } from '../../app/shell/Logo';
import { cx, ICON, ICON_SM } from '../../design/cx';
import { Button } from '../../design/primitives/Button';
import { ProgressBar, Switch } from '../../design/primitives/Controls';
import { useLocale } from '../../locales/i18n';
import { relativeTime } from '../../shared/format';
import { checkUpdates, downloadUpdate, installUpdate, useUpdates } from '../updates/update-store';
import { SettingRow } from './SettingRow';

export function UpdatesPage() {
  const { t, language } = useLocale();
  const updates = t.updates;
  const settings = useSettings();
  const status = useUpdates((state) => state);
  const fail = (error: unknown) => toastError(error, t);
  const percent =
    status?.progress != null && status.progress.total > 0
      ? status.progress.done / status.progress.total
      : null;
  const showNotes =
    status !== null &&
    status.notes !== null &&
    status.version !== null &&
    (status.state === 'available' || status.state === 'downloading' || status.state === 'ready');

  return (
    <div className="space-y-6">
      <section className="mat-plate rounded-plate p-5">
        <div className="flex items-center gap-4">
          <Logo size={44} />
          <div className="min-w-0 flex-1">
            <p className="text-body-lg font-semibold text-fg">ULTIMA {status?.current ?? ''}</p>
            <p
              className={cx(
                'mt-0.5 text-label',
                status?.error != null ? 'text-warning' : 'text-fg-3',
              )}
            >
              {status === null ? updates.checking : statusText(t, language, status)}
            </p>
          </div>
          {status !== null && <Action status={status} percent={percent} onError={fail} />}
        </div>
        {status?.state === 'downloading' && (
          <ProgressBar className="mt-4" value={percent} tone="success" label={updates.download} />
        )}
      </section>

      {showNotes && (
        <section>
          <h4 className="mb-3 text-overline font-semibold text-fg-2 uppercase">
            {updates.notes(status.version ?? '')}
          </h4>
          {/* Прокрутка — внутри пластины: у самой пластины есть слои блика и кромки. */}
          <div className="mat-plate rounded-plate">
            <div className="max-h-72 overflow-y-auto px-5 py-4 text-body whitespace-pre-line text-fg-2 select-text">
              {status.notes}
            </div>
          </div>
        </section>
      )}

      <SettingRow icon={<RefreshCw {...ICON} />} title={updates.auto} hint={updates.autoHint}>
        <Switch
          label={updates.auto}
          checked={settings.updates.auto}
          onChange={(auto) => void updateSettings({ updates: { auto } }).catch(fail)}
        />
      </SettingRow>
    </div>
  );
}

function statusText(
  t: ReturnType<typeof useLocale>['t'],
  language: ReturnType<typeof useLocale>['language'],
  status: UpdateStatus,
): string {
  const updates = t.updates;
  const version = status.version ?? '';
  switch (status.state) {
    case 'unsupported':
      return updates.unsupported;
    case 'idle':
      return updates.idle;
    case 'checking':
      return updates.checking;
    case 'latest':
      return status.checkedAt === null
        ? updates.latest
        : updates.latestChecked(relativeTime(status.checkedAt, language));
    case 'available':
      return status.error === null ? updates.available(version) : updates.downloadFailed;
    case 'downloading':
      return updates.downloading(version);
    case 'ready':
      return updates.ready(version);
    case 'error':
      return status.error === 'network' ? updates.offline : updates.failed;
  }
}

/** Одна кнопка по состоянию. */
function Action(props: {
  status: UpdateStatus;
  percent: number | null;
  onError: (error: unknown) => void;
}) {
  const { t } = useLocale();
  const updates = t.updates;
  const { state } = props.status;
  if (state === 'unsupported') return null;
  if (state === 'downloading') {
    return (
      <span className="text-label text-fg-2 tabular-nums">
        {props.percent === null ? '…' : `${Math.floor(props.percent * 100)} %`}
      </span>
    );
  }
  if (state === 'available') {
    return (
      <Button
        variant="tinted"
        tone="success"
        icon={<Download {...ICON_SM} />}
        onClick={() => void downloadUpdate().catch(props.onError)}
      >
        {updates.download}
      </Button>
    );
  }
  if (state === 'ready') {
    return (
      <Button
        variant="tinted"
        tone="success"
        icon={<RotateCw {...ICON_SM} />}
        onClick={() => installUpdate(props.onError)}
      >
        {updates.install}
      </Button>
    );
  }
  return (
    <Button
      variant="secondary"
      icon={<RefreshCw {...ICON_SM} />}
      loading={state === 'checking'}
      onClick={() => void checkUpdates().catch(props.onError)}
    >
      {updates.check}
    </Button>
  );
}
