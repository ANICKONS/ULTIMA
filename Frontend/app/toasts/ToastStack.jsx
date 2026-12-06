import { createPortal } from 'react-dom'
import { CircleCheck, CircleX, Info, TriangleAlert, X } from 'lucide-react'
import { cx, ICON, IconButton } from '@design'
import { useLocale } from '@locales/LocaleContext.js'
import { useToasts } from '@shared/notifications/NotificationsContext.js'

const TONE = {
  info: { icon: Info, className: 'text-info' },
  success: { icon: CircleCheck, className: 'text-success' },
  warning: { icon: TriangleAlert, className: 'text-warning' },
  danger: { icon: CircleX, className: 'text-danger' },
}

/** Toasts in the top-right corner under the title bar, above modals. */
export function ToastStack() {
  const { t } = useLocale()
  const { toasts, dismiss } = useToasts()

  return createPortal(
    <section
      aria-label={t.toasts.region}
      aria-live="polite"
      className="pointer-events-none fixed right-3 top-[calc(var(--titlebar-h)+12px)] z-toast flex w-80 flex-col gap-2"
    >
      {toasts.map((toast) => {
        const { icon: Icon, className } = TONE[toast.tone]
        return (
          <div
            key={toast.id}
            role={toast.tone === 'danger' ? 'alert' : 'status'}
            className="pointer-events-auto flex animate-toast-in items-start gap-3 rounded-lg border border-line bg-surface-2 py-3 pl-3 pr-2 shadow-pop"
          >
            <Icon {...ICON} aria-hidden className={cx('mt-0.5 shrink-0', className)} />
            <div className="min-w-0 flex-1">
              <p className="text-body font-medium text-fg">{toast.title}</p>
              {toast.description && <p className="mt-0.5 text-label font-normal text-fg-2">{toast.description}</p>}
            </div>
            <IconButton icon={X} size="sm" label={t.toasts.dismiss} tooltip={false} className="-my-1 h-6 w-6" onClick={() => dismiss(toast.id)} />
          </div>
        )
      })}
    </section>,
    document.body,
  )
}
