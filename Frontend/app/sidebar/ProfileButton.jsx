import { LogIn } from 'lucide-react'
import { Button, cx, Popover, Tooltip, usePopover } from '@design'
import { useLocale } from '@locales/LocaleContext.js'

function Avatar({ name, size = 'sm' }) {
  return (
    <span
      aria-hidden
      className={cx(
        'grid shrink-0 place-items-center rounded-full border border-line bg-surface-4 font-semibold text-fg-2',
        size === 'sm' ? 'h-6 w-6 text-caption' : 'h-10 w-10 text-body',
      )}
    >
      {name.slice(0, 1).toLocaleUpperCase()}
    </span>
  )
}

/** Local profile row; sign-in returns later, so the popover only explains that. */
export function ProfileButton({ collapsed }) {
  const { t } = useLocale()
  const popover = usePopover()
  const name = t.profile.guest

  return (
    <>
      <Tooltip content={name} placement="right" disabled={!collapsed} className="flex">
        <button
          type="button"
          {...popover.triggerProps}
          aria-haspopup="dialog"
          aria-label={collapsed ? name : undefined}
          className={cx(
            'flex h-10 w-full items-center gap-3 whitespace-nowrap rounded-md px-2.5 text-left transition-colors duration-fast hover:bg-surface-3/60',
            popover.open && 'bg-surface-3',
          )}
        >
          <Avatar name={name} />
          {!collapsed && (
            <span className="min-w-0 flex-1">
              <span className="block truncate text-body text-fg">{name}</span>
              <span className="block truncate text-caption font-normal text-fg-3">{t.profile.local}</span>
            </span>
          )}
        </button>
      </Tooltip>
      <Popover state={popover} label={t.profile.menu} placement={collapsed ? 'right-start' : 'top-start'} className="w-72 p-4">
        <div className="flex items-center gap-3">
          <Avatar name={name} size="lg" />
          <div className="min-w-0">
            <p className="truncate text-body-lg font-medium text-fg">{name}</p>
            <p className="truncate text-label font-normal text-fg-3">{t.profile.local}</p>
          </div>
        </div>
        <div className="my-4 h-px bg-line-subtle" />
        <Button fullWidth icon={LogIn} disabled>
          {t.profile.signIn}
        </Button>
        <p className="mt-2 text-label font-normal text-fg-3">{t.profile.signInSoon}</p>
      </Popover>
    </>
  )
}
