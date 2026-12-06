import { cx, ICON } from '../cx.js'

/**
 * Text field with optional leading icon and trailing slot.
 * @param {object} props
 * @param {import('react').ComponentType<any>} [props.icon]
 * @param {import('react').ReactNode} [props.trailing]
 * @param {string} [props.className]       wrapper classes (width etc.)
 */
export function Input({ icon: Icon, trailing, className, type = 'text', ...rest }) {
  return (
    <div
      className={cx(
        'flex h-8 items-center gap-2 rounded-md border border-line bg-surface-2 px-2.5 transition-colors duration-fast',
        'hover:border-line-strong focus-within:border-accent/70',
        'focus-within:outline focus-within:outline-2 focus-within:outline-offset-0 focus-within:outline-accent/20',
        className,
      )}
    >
      {Icon && <Icon {...ICON} aria-hidden className="shrink-0 text-fg-3" />}
      <input
        type={type}
        className="h-full min-w-0 flex-1 bg-transparent text-body text-fg placeholder:text-fg-3 focus-visible:outline-none"
        {...rest}
      />
      {trailing}
    </div>
  )
}
