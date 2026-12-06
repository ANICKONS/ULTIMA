import { ChevronRight } from 'lucide-react'
import logo from '@assets/brand/logo.webp'
import { cx } from '@design'
import { useGames } from '@games/GameContext.js'
import { useLocale } from '@locales/LocaleContext.js'
import { isGlobalRoute, routeLabel } from '../navigation/routeLabel.js'
import { WindowControls } from './WindowControls.jsx'

/** 36 px frameless title bar: brand, breadcrumbs (game › page), window controls. */
export function TitleBar({ route }) {
  const { t } = useLocale()
  const { activeGame } = useGames()
  const crumbs = [
    ...(activeGame && !isGlobalRoute(route) ? [activeGame.meta.name] : []),
    routeLabel(route, t, activeGame),
  ]

  return (
    <header className="app-drag relative z-titlebar flex h-titlebar shrink-0 items-center border-b border-line-subtle bg-surface-1">
      <div className="flex items-center gap-2 pl-3 pr-4">
        <img src={logo} alt="" className="h-4 w-4" />
        <span className="text-label font-semibold tracking-wider text-fg">{t.app.name}</span>
      </div>
      <nav aria-label={t.titlebar.breadcrumbs} className="min-w-0 flex-1">
        <ol className="flex min-w-0 items-center gap-1.5 text-label">
          {crumbs.map((crumb, index) => {
            const last = index === crumbs.length - 1
            return (
              <li
                key={crumb}
                aria-current={last ? 'page' : undefined}
                className={cx('flex min-w-0 items-center gap-1.5', last ? 'text-fg-2' : 'shrink-0 text-fg-3')}
              >
                {index > 0 && <ChevronRight size={12} strokeWidth={2} aria-hidden className="shrink-0 text-fg-4" />}
                <span className="truncate">{crumb}</span>
              </li>
            )
          })}
        </ol>
      </nav>
      <WindowControls />
    </header>
  )
}
