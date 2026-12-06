import { cx, ICON_LG } from '../cx.js'

/**
 * Centered placeholder for empty lists, missing data and not-yet-built screens.
 * @param {object} props
 * @param {import('react').ComponentType<any>} [props.icon]
 * @param {import('react').ReactNode} props.title
 * @param {import('react').ReactNode} [props.description]
 * @param {import('react').ReactNode} [props.actions]
 * @param {boolean} [props.framed]     dashed frame around the block
 */
export function EmptyState({ icon: Icon, title, description, actions, framed = false, className }) {
  return (
    <div
      className={cx(
        'flex flex-col items-center justify-center px-6 py-10 text-center',
        framed && 'rounded-lg border border-dashed border-line',
        className,
      )}
    >
      {Icon && (
        <div className="mb-4 grid h-10 w-10 place-items-center rounded-lg border border-line bg-surface-2 text-fg-2">
          <Icon {...ICON_LG} aria-hidden />
        </div>
      )}
      <p className="text-title text-fg">{title}</p>
      {description && <p className="mt-1.5 max-w-sm text-body text-fg-3">{description}</p>}
      {actions && <div className="mt-5 flex flex-wrap items-center justify-center gap-2">{actions}</div>}
    </div>
  )
}
