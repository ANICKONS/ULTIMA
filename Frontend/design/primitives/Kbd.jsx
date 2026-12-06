import { cx } from '../cx.js'

export function Kbd({ className, children }) {
  return (
    <kbd
      className={cx(
        'inline-flex h-5 min-w-5 items-center justify-center rounded-sm border border-line bg-surface-3 px-1',
        'font-mono text-caption text-fg-2',
        className,
      )}
    >
      {children}
    </kbd>
  )
}
