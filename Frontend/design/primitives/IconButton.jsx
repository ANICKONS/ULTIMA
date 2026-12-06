import { cx, ICON } from '../cx.js'
import { Tooltip } from './Tooltip.jsx'

const VARIANT = {
  ghost: 'text-fg-3 hover:bg-surface-3 hover:text-fg active:bg-surface-4',
  secondary: 'border border-line bg-surface-2 text-fg-2 hover:border-line-strong hover:bg-surface-3 hover:text-fg',
  danger: 'text-fg-3 hover:bg-danger/10 hover:text-danger',
}

const SIZE = { sm: 'h-7 w-7', md: 'h-8 w-8' }

/**
 * Square icon-only button. `label` is both the accessible name and the tooltip.
 * @param {object} props
 * @param {import('react').ComponentType<any>} props.icon
 * @param {string} props.label
 * @param {'ghost' | 'secondary' | 'danger'} [props.variant]
 * @param {'sm' | 'md'} [props.size]
 * @param {boolean} [props.active]           pressed look (e.g. an open menu)
 * @param {boolean} [props.tooltip]
 * @param {'top' | 'bottom' | 'left' | 'right'} [props.tooltipPlacement]
 */
export function IconButton({
  icon: Icon,
  label,
  variant = 'ghost',
  size = 'md',
  active = false,
  tooltip = true,
  tooltipPlacement = 'top',
  className,
  type = 'button',
  ...rest
}) {
  return (
    <Tooltip content={label} placement={tooltipPlacement} disabled={!tooltip}>
      <button
        type={type}
        aria-label={label}
        className={cx(
          'inline-flex shrink-0 items-center justify-center rounded-md transition-colors duration-fast',
          'disabled:pointer-events-none disabled:opacity-40',
          VARIANT[variant],
          SIZE[size],
          active && 'bg-surface-4 text-fg',
          className,
        )}
        {...rest}
      >
        <Icon {...ICON} aria-hidden />
      </button>
    </Tooltip>
  )
}
