import { cx } from '../cx.js'

const WIDTH = { default: 'max-w-[1200px]', narrow: 'max-w-[760px]' }

/** Scrollable page column. Everything inside scrolls together; nothing is pinned. */
export function Page({ className, children, ...rest }) {
  return (
    <div className={cx('h-full min-h-0 overflow-y-auto overflow-x-hidden', className)} {...rest}>
      {children}
    </div>
  )
}

/**
 * Page title row.
 * @param {{ title: any, description?: any, actions?: any, width?: keyof typeof WIDTH }} props
 */
export function PageHeader({ title, description, actions, width = 'default' }) {
  return (
    <header className={cx('mx-auto w-full px-8 pb-2 pt-8', WIDTH[width])}>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-heading text-fg">{title}</h1>
          {description && <p className="mt-1 text-body-lg text-fg-3">{description}</p>}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
    </header>
  )
}

/**
 * Width-limited page content with the standard 24/32 padding.
 * @param {{ width?: keyof typeof WIDTH, className?: string, children: any }} props
 */
export function PageBody({ width = 'default', className, children }) {
  return <div className={cx('mx-auto w-full px-8 py-6', WIDTH[width], className)}>{children}</div>
}
