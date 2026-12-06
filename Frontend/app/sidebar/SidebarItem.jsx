import { cx, ICON_LG, Tooltip } from '@design'

/**
 * 36 px navigation row. The active row gets surface-3 and a 2 px accent bar; collapsed rows
 * show their label as a tooltip.
 * @param {{ icon: any, label: string, active?: boolean, collapsed: boolean, onClick: () => void }} props
 */
export function SidebarItem({ icon: Icon, label, active = false, collapsed, onClick, ...rest }) {
  return (
    <Tooltip content={label} placement="right" disabled={!collapsed} className="flex">
      <button
        type="button"
        aria-current={active ? 'page' : undefined}
        aria-label={collapsed ? label : undefined}
        onClick={onClick}
        className={cx(
          'relative flex h-9 w-full items-center gap-3 whitespace-nowrap rounded-md px-3 text-body transition-colors duration-fast',
          active
            ? 'bg-surface-3 text-fg before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-full before:bg-accent'
            : 'text-fg-2 hover:bg-surface-3/60 hover:text-fg',
        )}
        {...rest}
      >
        <Icon {...ICON_LG} aria-hidden className={cx('shrink-0', active && 'text-accent')} />
        {!collapsed && <span className="truncate">{label}</span>}
      </button>
    </Tooltip>
  )
}
