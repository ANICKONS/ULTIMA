// Тосты справа под заголовком окна. Время жизни — CSS-анимация полоски внизу:
// пока мышь над тостом, она на паузе, а по её окончании тост закрывается сам.
import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-react';
import { useEffect, useState, type CSSProperties } from 'react';
import { ICON_SM } from '../../design/cx';
import { useT } from '../../locales/i18n';
import { useStore } from '../../shared/store';
import { dismissToast, removeToast, toastStore, type Toast, type ToastTone } from '../toasts';

const ICONS: Record<ToastTone, typeof Info> = {
  success: CircleCheck,
  info: Info,
  warning: TriangleAlert,
  danger: CircleAlert,
};

/** Тон свечения угла (1.x): тройки RGB. */
const TONE_VAR: Record<ToastTone, string> = {
  success: 'var(--success)',
  info: 'var(--info)',
  warning: 'var(--warning)',
  danger: 'var(--danger)',
};

export function ToastHost() {
  const toasts = useStore(toastStore);
  return (
    <div
      className="pointer-events-none fixed top-[calc(var(--titlebar-h)+12px)] right-4 z-[var(--z-toast)] flex w-[340px] flex-col gap-2.5"
      aria-live="polite"
    >
      {toasts.map((item) => (
        <ToastItem key={item.id} toast={item} />
      ))}
    </div>
  );
}

function ToastItem({ toast }: { toast: Toast }) {
  const t = useT();
  const [entered, setEntered] = useState(false);
  const Icon = ICONS[toast.tone];
  const state = toast.closing ? 'exit' : entered ? 'open' : 'enter';

  useEffect(() => {
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setEntered(true));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, []);

  useEffect(() => {
    if (!toast.closing) return undefined;
    const timer = setTimeout(() => removeToast(toast.id), 380);
    return () => clearTimeout(timer);
  }, [toast.closing, toast.id]);

  return (
    <div className="toast pointer-events-auto" data-state={state}>
      <div className="min-h-0">
        <div
          role="status"
          className="mat-popover relative overflow-hidden"
          style={{ '--tone': TONE_VAR[toast.tone], '--life': `${toast.lifeMs}ms` } as CSSProperties}
        >
          <span
            aria-hidden
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(ellipse at 100% 0%, rgb(var(--tone) / 0.22), transparent 62%)',
            }}
          />
          <div className="relative flex gap-3 p-3.5 pr-10">
            <Icon
              size={20}
              strokeWidth={1.8}
              className="mt-px flex-none"
              style={{ color: 'rgb(var(--tone))' }}
            />
            <div className="min-w-0">
              <p className="text-body font-semibold text-fg">{toast.title}</p>
              {toast.message !== undefined && (
                <p className="mt-0.5 line-clamp-3 text-label text-fg-2 select-text">
                  {toast.message}
                </p>
              )}
              {toast.action !== undefined && (
                <button
                  type="button"
                  className="mt-2 text-label font-semibold text-fg underline-offset-4 hover:underline"
                  onClick={() => {
                    toast.action?.run();
                    dismissToast(toast.id);
                  }}
                >
                  {toast.action.label}
                </button>
              )}
            </div>
          </div>
          <button
            type="button"
            aria-label={t.common.close}
            className="absolute top-2.5 right-2.5 grid size-6 place-items-center rounded-full text-fg-3 transition-colors hover:bg-white/10 hover:text-fg"
            onClick={() => dismissToast(toast.id)}
          >
            <X {...ICON_SM} />
          </button>
          <span
            aria-hidden
            className="toast-timer absolute inset-x-0 bottom-0 h-0.5"
            style={{ backgroundColor: 'rgb(var(--tone) / 0.7)' }}
            onAnimationEnd={() => dismissToast(toast.id)}
          />
        </div>
      </div>
    </div>
  );
}
