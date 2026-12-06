import { cx } from '../cx.js'

const TONE = { accent: 'bg-accent', success: 'bg-success', warning: 'bg-warning', danger: 'bg-danger' }

/**
 * @param {object} props
 * @param {number | null} [props.value]   0…1; null or undefined renders the indeterminate bar
 * @param {string} props.label            accessible name
 * @param {keyof typeof TONE} [props.tone]
 * @param {string} [props.className]
 */
export function ProgressBar({ value = null, label, tone = 'accent', className }) {
  const determinate = typeof value === 'number' && Number.isFinite(value)
  const ratio = determinate ? Math.min(1, Math.max(0, value)) : 0
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={determinate ? Math.round(ratio * 100) : undefined}
      className={cx('h-1 w-full overflow-hidden rounded-full bg-surface-4', className)}
    >
      {determinate ? (
        <div
          style={{ '--p': ratio }}
          className={cx(
            'h-full origin-left rounded-full transition-transform duration-base [transform:scaleX(var(--p))]',
            TONE[tone],
          )}
        />
      ) : (
        <div className={cx('h-full w-1/4 rounded-full animate-indeterminate', TONE[tone])} />
      )}
    </div>
  )
}
