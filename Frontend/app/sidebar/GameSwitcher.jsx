import { ChevronsUpDown, Gamepad2, LayoutGrid } from 'lucide-react'
import { cx, ICON, Menu, Tooltip, usePopover } from '@design'
import { useGames } from '@games/GameContext.js'
import { HealthDot } from '@games/shared/HealthIndicator.jsx'
import { useHealth } from '@games/shared/integration/useIntegration.js'
import { useLocale } from '@locales/LocaleContext.js'

function Poster({ src }) {
  return src ? (
    <img src={src} alt="" className="h-10 w-7 shrink-0 rounded-sm border border-line object-cover" />
  ) : (
    <span className="grid h-10 w-7 shrink-0 place-items-center rounded-sm border border-dashed border-line text-fg-3">
      <Gamepad2 size={14} strokeWidth={1.75} aria-hidden />
    </span>
  )
}

/**
 * Current game (poster, name, integration status) and a menu to switch games or open the
 * games screen.
 * @param {{ collapsed: boolean, onSelectGame: (id: string) => void, onOpenGames: () => void }} props
 */
export function GameSwitcher({ collapsed, onSelectGame, onOpenGames }) {
  const { t, format } = useLocale()
  const { games, activeGame } = useGames()
  const menu = usePopover()
  const { label: healthLabel } = useHealth(activeGame?.id ?? null)
  const name = activeGame?.meta.name ?? t.gameSwitcher.noGame

  const items = [
    ...games.map((game) => ({
      id: game.id,
      label: game.meta.name,
      leading: <img src={game.plugin.assets.poster} alt="" className="h-7 w-5 shrink-0 rounded-sm object-cover" />,
      checked: game.id === activeGame?.id,
      onSelect: () => onSelectGame(game.id),
    })),
    { type: 'separator', id: 'separator' },
    { id: 'all', label: t.gameSwitcher.allGames, hint: t.gameSwitcher.allGamesHint, icon: LayoutGrid, onSelect: onOpenGames },
  ]

  return (
    <>
      <Tooltip content={name} placement="right" disabled={!collapsed} className="flex">
        <button
          type="button"
          {...menu.triggerProps}
          aria-haspopup="menu"
          aria-label={format(t.gameSwitcher.ariaLabel, { game: name })}
          className={cx(
            'flex h-14 w-full items-center gap-2.5 rounded-lg px-2 text-left transition-colors duration-fast hover:bg-surface-3/60',
            menu.open && 'bg-surface-3',
          )}
        >
          <span className="relative shrink-0">
            <Poster src={activeGame?.plugin.assets.poster} />
            {collapsed && activeGame && (
              <HealthDot gameId={activeGame.id} className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 border-2 border-surface-1" />
            )}
          </span>
          {!collapsed && (
            <>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-body font-medium text-fg">{name}</span>
                {activeGame && (
                  <span className="flex items-center gap-1.5 text-label font-normal text-fg-3">
                    <HealthDot gameId={activeGame.id} />
                    <span className="truncate">{healthLabel}</span>
                  </span>
                )}
              </span>
              <ChevronsUpDown {...ICON} aria-hidden className="shrink-0 text-fg-3" />
            </>
          )}
        </button>
      </Tooltip>
      <Menu state={menu} items={items} label={t.gameSwitcher.menu} placement={collapsed ? 'right-start' : 'bottom-start'} className="w-60" />
    </>
  )
}
