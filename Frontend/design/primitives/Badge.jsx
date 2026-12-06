import { cx } from '../cx.js'

/** @typedef {'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'info'} Tone */

const TONE = {
  neutral: 'border-line bg-surface-3 text-fg-2',
  accent: 'border-accent/25 bg-accent/10 text-accent',
  success: 'border-success/25 bg-success/10 text-success',
  warning: 'border-warning/25 bg-warning/10 text-warning',
  danger: 'border-danger/25 bg-danger/10 text-danger',
  info: 'border-info/25 bg-info/10 text-info',
}

/**
 * @param {{ tone?: Tone, icon?: import('react').ComponentType<any>, mono?: boolean, className?: string, children: any }} props
 */
export function Badge({ tone = 'neutral', icon: Icon, mono = false, className, children }) {
  return (
    <span
      className={cx(
        'inline-flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-sm border px-1.5 text-caption',
        mono && 'font-mono',
        TONE[tone],
        className,
      )}
    >
      {Icon && <Icon size={12} strokeWidth={2} aria-hidden />}
      {children}
    </span>
  )
}
