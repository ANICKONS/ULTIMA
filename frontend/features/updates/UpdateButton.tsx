// Обновление в заголовке окна. Скачивается в фоне — капсула «↓ 34 %» (нажатие открывает
// «Обновления»); скачано — кнопка «Обновить» и один тост; оба открывают окно подтверждения.
import { ArrowDown, ArrowDownToLine } from 'lucide-react';
import { useEffect } from 'react';
import { toast } from '../../app/toasts';
import { openSettings, useUi } from '../../app/ui';
import { ICON_SM } from '../../design/cx';
import { Button } from '../../design/primitives/Button';
import { Tooltip } from '../../design/primitives/Tooltip';
import { useT } from '../../locales/i18n';
import { openUpdateWindow, useUpdates } from './update-store';

/** Версия, о которой уже сказали: тост — один на версию. */
let announced: string | null = null;

export function UpdateButton() {
  const t = useT();
  const status = useUpdates((state) => state);
  const settingsOpen = useUi((state) => state.settings.open);
  const ready = status?.state === 'ready' ? status.version : null;

  useEffect(() => {
    if (ready === null || announced === ready) return;
    announced = ready;
    // Скачивали из «Обновлений» — там всё видно и так.
    if (settingsOpen) return;
    toast({
      tone: 'success',
      title: t.updates.readyToast(ready),
      action: { label: t.updates.titlebar, run: () => openUpdateWindow(null) },
    });
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps -- тост — только при новой готовой версии

  if (status?.state === 'downloading') {
    const { done, total } = status.progress ?? { done: 0, total: 0 };
    const percent = total > 0 ? Math.min(100, Math.floor((done / total) * 100)) : 0;
    return (
      <Tooltip label={t.updates.downloading(status.version ?? '')}>
        <button
          type="button"
          className="update-pill"
          aria-label={`${t.updates.downloading(status.version ?? '')}: ${percent} %`}
          onClick={(event) => openSettings('updates', event.currentTarget)}
        >
          <ArrowDown size={13} strokeWidth={2.2} />
          {percent} %
          <span className="update-pill-bar" style={{ width: `${percent}%` }} aria-hidden />
        </button>
      </Tooltip>
    );
  }
  if (ready === null) return null;
  return (
    <Tooltip label={t.updates.titlebarHint(ready)}>
      <Button
        size="sm"
        variant="tinted"
        tone="success"
        className="update-ready"
        icon={<ArrowDownToLine {...ICON_SM} />}
        onClick={(event) => openUpdateWindow(event.currentTarget)}
      >
        {t.updates.titlebar}
      </Button>
    </Tooltip>
  );
}
