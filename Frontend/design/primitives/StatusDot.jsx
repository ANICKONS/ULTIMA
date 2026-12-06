import { cx } from '../cx.js'

const TONE = {
  neutral: 'bg-fg-4',
  accent: 'bg-accent',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  info: 'bg-info',
}

/**
 * Small status indicator. With `label` it is announced as an image, otherwise decorative.
 * @param {{ tone?: keyof typeof TONE, pulse?: boolean, label?: string, className?: string }} props
 */
export function StatusDot({ tone = 'neutral', pulse = false, label, className }) {
  return (
    <span
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cx('inline-block h-2 w-2 shrink-0 rounded-full', TONE[tone], pulse && 'animate-pulse', className)}
    />
  )
}
