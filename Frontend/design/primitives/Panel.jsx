import { cx } from '../cx.js'

/** Flat container on surface-1 (the sidebar-level surface). */
export function Panel({ as: Tag = 'div', className, children, ...rest }) {
  return (
    <Tag className={cx('rounded-lg border border-line-subtle bg-surface-1', className)} {...rest}>
      {children}
    </Tag>
  )
}
