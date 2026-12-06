import { cx } from '../cx.js'

/**
 * Titled block. The title is a small uppercase label (the only place caps are used).
 * @param {object} props
 * @param {import('react').ReactNode} [props.title]
 * @param {import('react').ReactNode} [props.description]
 * @param {import('react').ReactNode} [props.actions]   right side of the header
 * @param {'h2' | 'h3' | 'h4'} [props.headingLevel]
 */
export function Section({ title, description, actions, headingLevel: Heading = 'h3', className, children }) {
  return (
    <section className={cx('flex flex-col gap-3', className)}>
      {(title || actions) && (
        <header className="flex min-h-6 items-center justify-between gap-3">
          <div className="min-w-0">
            {title && <Heading className="text-caption uppercase tracking-wider text-fg-3">{title}</Heading>}
            {description && <p className="mt-1 text-label font-normal text-fg-3">{description}</p>}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  )
}
