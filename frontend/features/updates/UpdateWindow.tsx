// «Обновление ULTIMA»: версии «было → станет», что нового и подтверждение установки.
// Открывается из кнопки «Обновить» в заголовке окна и из тоста «Обновление готово».
import { ArrowDownToLine, RotateCw } from 'lucide-react';
import { toastError } from '../../app/toasts';
import { ICON_SM } from '../../design/cx';
import { FloatingWindow } from '../../design/layers/FloatingWindow';
import { Button } from '../../design/primitives/Button';
import { useT } from '../../locales/i18n';
import { closeUpdateWindow, installUpdate, useUpdates, useUpdateWindow } from './update-store';

export function UpdateWindow() {
  const t = useT();
  const updates = t.updates;
  const { open, origin } = useUpdateWindow();
  const status = useUpdates((state) => state);
  const ready = status?.state === 'ready';
  return (
    <FloatingWindow
      open={open && ready}
      onClose={closeUpdateWindow}
      origin={origin}
      size="sm"
      icon={<ArrowDownToLine size={20} strokeWidth={1.6} />}
      title={updates.windowTitle}
      subtitle={`${status?.current ?? ''} → ${status?.version ?? ''}`}
      footer={
        <>
          <Button onClick={closeUpdateWindow}>{updates.later}</Button>
          <Button
            variant="tinted"
            tone="success"
            icon={<RotateCw {...ICON_SM} />}
            onClick={() => {
              closeUpdateWindow();
              installUpdate((error) => toastError(error, t));
            }}
          >
            {updates.install}
          </Button>
        </>
      }
    >
      {status?.notes != null && (
        <>
          <h4 className="mb-2 text-overline font-semibold text-fg-2 uppercase">
            {updates.whatsNew}
          </h4>
          {/* Прокрутка — внутри пластины: у самой пластины есть слои блика и кромки. */}
          <div className="mat-plate mb-4 rounded-plate">
            <div className="max-h-56 overflow-y-auto px-4 py-3 text-body whitespace-pre-line text-fg-2 select-text">
              {status.notes}
            </div>
          </div>
        </>
      )}
      <p className="text-label text-fg-3">{updates.windowHint}</p>
    </FloatingWindow>
  );
}
