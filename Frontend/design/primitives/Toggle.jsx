import { cx } from '../cx.js'

/**
 * Switch. Give it `label` (visible text is rendered by the caller) or `aria-labelledby`.
 * @param {object} props
 * @param {boolean} props.checked
 * @param {(checked: boolean) => void} props.onChange
 * @param {string} [props.label]
 * @param {boolean} [props.disabled]
 */
export function Toggle({ checked, onChange, label, disabled = false, className, ...rest }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        'inline-flex h-5 w-9 shrink-0 items-center rounded-full border p-0.5 transition-colors duration-base',
        'disabled:pointer-events-none disabled:opacity-50',
        checked ? 'border-accent bg-accent' : 'border-line bg-surface-4 hover:border-line-strong',
        className,
      )}
      {...rest}
    >
      <span
        aria-hidden
        className={cx(
          'h-3.5 w-3.5 rounded-full transition-transform duration-base ease-standard',
          checked ? 'translate-x-4 bg-accent-fg' : 'translate-x-0 bg-fg-2',
        )}
      />
    </button>
  )
}
