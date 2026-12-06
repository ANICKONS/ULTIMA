import { cx, ICON } from '../cx.js'

/**
 * Single choice among a few options (radiogroup with roving focus).
 * @template {string} T
 * @param {object} props
 * @param {T} props.value
 * @param {(value: T) => void} props.onChange
 * @param {{ value: T, label: string, icon?: import('react').ComponentType<any> }[]} props.options
 * @param {string} props.label    accessible name of the group
 */
export function SegmentedControl({ value, onChange, options, label, className }) {
  const onKeyDown = (event) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
    if (!step) return
    event.preventDefault()
    const index = options.findIndex((option) => option.value === value)
    const next = options[(index + step + options.length) % options.length]
    onChange(next.value)
    event.currentTarget.querySelector(`[data-value="${next.value}"]`)?.focus()
  }

  return (
    <div
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={cx('inline-flex h-8 items-center gap-0.5 rounded-md border border-line bg-surface-2 p-0.5', className)}
    >
      {options.map(({ value: optionValue, label: optionLabel, icon: Icon }) => {
        const checked = optionValue === value
        return (
          <button
            key={optionValue}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            data-value={optionValue}
            onClick={() => onChange(optionValue)}
            className={cx(
              'inline-flex h-full items-center gap-1.5 whitespace-nowrap rounded-sm px-3 text-label transition-colors duration-fast',
              'focus-visible:outline-offset-0',
              checked ? 'bg-surface-4 text-fg' : 'text-fg-3 hover:text-fg',
            )}
          >
            {Icon && <Icon {...ICON} aria-hidden />}
            {optionLabel}
          </button>
        )
      })}
    </div>
  )
}
