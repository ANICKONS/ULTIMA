import { cx } from '../cx.js'

/**
 * Raised container on surface-2. `interactive` adds hover feedback for clickable cards.
 * @param {{ as?: any, interactive?: boolean, className?: string, children?: any }} props
 */
export function Card({ as: Tag = 'div', interactive = false, className, children, ...rest }) {
  return (
    <Tag
      className={cx(
        'rounded-lg border border-line bg-surface-2',
        interactive && 'transition-colors duration-fast hover:border-line-strong hover:bg-surface-3',
        className,
      )}
      {...rest}
    >
      {children}
    </Tag>
  )
}
