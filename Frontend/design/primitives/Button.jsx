import { cx, ICON } from '../cx.js'
import { Spinner } from './Spinner.jsx'

const VARIANT = {
  primary: 'bg-accent font-medium text-accent-fg hover:bg-accent/90 active:bg-accent/80',
  secondary: 'border border-line bg-surface-2 text-fg hover:border-line-strong hover:bg-surface-3 active:bg-surface-4',
  ghost: 'text-fg-2 hover:bg-surface-3 hover:text-fg active:bg-surface-4',
  danger: 'border border-danger/25 bg-danger/10 text-danger hover:bg-danger/15 active:bg-danger/20',
}

const SIZE = {
  sm: 'h-7 gap-1.5 rounded-md px-2.5 text-label',
  md: 'h-8 gap-2 rounded-md px-3 text-body',
}

/**
 * @param {object} props
 * @param {'primary' | 'secondary' | 'ghost' | 'danger'} [props.variant]
 * @param {'sm' | 'md'} [props.size]
 * @param {import('react').ComponentType<any>} [props.icon]
 * @param {import('react').ComponentType<any>} [props.iconRight]
 * @param {boolean} [props.loading]
 * @param {boolean} [props.fullWidth]
 */
export function Button({
  variant = 'secondary',
  size = 'md',
  icon: Icon,
  iconRight: IconRight,
  loading = false,
  fullWidth = false,
  disabled,
  className,
  children,
  type = 'button',
  ...rest
}) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cx(
        'inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap transition-colors duration-fast',
        'disabled:pointer-events-none disabled:opacity-50',
        VARIANT[variant],
        SIZE[size],
        fullWidth && 'w-full',
        className,
      )}
      {...rest}
    >
      {loading ? <Spinner size={ICON.size} /> : Icon && <Icon {...ICON} aria-hidden />}
      {children && <span className="truncate">{children}</span>}
      {IconRight && <IconRight {...ICON} aria-hidden className="text-current opacity-70" />}
    </button>
  )
}
