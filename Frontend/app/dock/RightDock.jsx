import { PanelRightClose, PanelRightOpen } from 'lucide-react'
import { cx, IconButton, Popover, Tooltip, usePopover } from '@design'
import { HealthIcon } from '@games/shared/HealthIndicator.jsx'
import { useHealth } from '@games/shared/integration/useIntegration.js'
import { useLocale } from '@locales/LocaleContext.js'
import { useSettings } from '@platform/settings/SettingsContext.js'
import { ErrorBoundary } from '../ErrorBoundary.jsx'
import { PanelError } from '../errors/PanelError.jsx'

function DockHeader({ title, action }) {
  return (
    <header className="flex h-11 shrink-0 items-center gap-2 border-b border-line-subtle pl-4 pr-2">
      <h2 className="min-w-0 flex-1 truncate text-body font-semibold text-fg">{title}</h2>
      {action}
    </header>
  )
}

/**
 * Right column with the game plugin's IntegrationPanel, 320 ↔ 44 px. Openness is saved per
 * page (settings.general.dock.<page>). CSS decides the width: below the `wide` container size
 * the dock always shows the strip, and its button opens the panel as a popover instead.
 * @param {{ game: import('@games/GameContext.js').Game, page: 'projects' | 'editor' }} props
 */
export function RightDock({ game, page }) {
  const { t } = useLocale()
  const { settings, update } = useSettings()
  const peek = usePopover()
  const { label: healthLabel } = useHealth(game.id)
  const open = settings.general.dock[page]
  const setOpen = (value) => update({ general: { dock: { [page]: value } } }).catch(() => {})
  const IntegrationPanel = game.plugin.IntegrationPanel
  const panel = (
    <ErrorBoundary fallback={PanelError} resetKey={game.id}>
      <IntegrationPanel gameId={game.id} />
    </ErrorBoundary>
  )

  return (
    <aside
      aria-label={t.dock.title}
      className={cx(
        'z-chrome flex w-dock-collapsed shrink-0 overflow-hidden border-l border-line-subtle bg-surface-1',
        'transition-[width] duration-base ease-standard',
        open && 'wide:w-dock',
      )}
    >
      {open && (
        <div className="hidden w-dock shrink-0 flex-col wide:flex">
          <DockHeader
            title={t.dock.title}
            action={<IconButton icon={PanelRightClose} label={t.dock.collapse} size="sm" tooltipPlacement="left" onClick={() => setOpen(false)} />}
          />
          <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">{panel}</div>
        </div>
      )}

      <div className={cx('flex w-dock-collapsed shrink-0 flex-col items-center gap-2 py-2', open && 'wide:hidden')}>
        <div className="hidden wide:flex">
          <IconButton icon={PanelRightOpen} label={t.dock.expand} tooltipPlacement="left" onClick={() => setOpen(true)} />
        </div>
        <div className="flex wide:hidden">
          <IconButton {...peek.triggerProps} icon={PanelRightOpen} label={t.dock.peek} tooltipPlacement="left" active={peek.open} aria-haspopup="dialog" />
        </div>
        <div aria-hidden className="h-px w-5 bg-line-subtle" />
        <Tooltip content={healthLabel} placement="left">
          <span className="grid h-8 w-8 place-items-center">
            <HealthIcon gameId={game.id} />
          </span>
        </Tooltip>
      </div>

      <Popover
        state={peek}
        label={t.dock.title}
        placement="left-start"
        className="flex max-h-[calc(100vh-var(--titlebar-h)-24px)] w-dock flex-col overflow-hidden"
      >
        <DockHeader title={t.dock.title} />
        <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">{panel}</div>
      </Popover>
    </aside>
  )
}
