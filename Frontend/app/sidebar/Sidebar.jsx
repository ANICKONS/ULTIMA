import { BookOpen, FolderKanban, Info, PanelLeftClose, PanelLeftOpen, Settings } from 'lucide-react'
import { cx, IconButton } from '@design'
import { pluginText } from '@games/contract.js'
import { useGames } from '@games/GameContext.js'
import { useLocale } from '@locales/LocaleContext.js'
import { useSettings } from '@platform/settings/SettingsContext.js'
import { useAppInfo } from '@platform/useAppInfo.js'
import { useNavigation } from '../navigation/NavigationContext.js'
import { GameSwitcher } from './GameSwitcher.jsx'
import { ProfileButton } from './ProfileButton.jsx'
import { SidebarItem } from './SidebarItem.jsx'

const Divider = () => <div aria-hidden className="mx-3 h-px shrink-0 bg-line-subtle" />

/** Collapsible sidebar (232 ↔ 60 px), state in settings.general.sidebarCollapsed. */
export function Sidebar({ route, onSelectGame }) {
  const { t, format } = useLocale()
  const { settings, update } = useSettings()
  const { activeGame } = useGames()
  const { navigate, openOverlay } = useNavigation()
  const { version } = useAppInfo()
  const collapsed = settings.general.sidebarCollapsed
  const toggle = () => update({ general: { sidebarCollapsed: !collapsed } }).catch(() => {})

  const items = activeGame
    ? [
        { id: 'projects', icon: FolderKanban, label: t.nav.projects },
        ...activeGame.plugin.routes.map((entry) => ({
          id: entry.id,
          icon: entry.icon,
          label: pluginText(t.game[activeGame.id], entry.labelKey),
        })),
        { id: 'dictionary', icon: BookOpen, label: t.nav.dictionary },
      ]
    : []

  return (
    <aside
      className={cx(
        'z-chrome flex shrink-0 flex-col overflow-hidden border-r border-line-subtle bg-surface-1 transition-[width] duration-base ease-standard',
        collapsed ? 'w-sidebar-collapsed' : 'w-sidebar',
      )}
    >
      <div className="p-2">
        <GameSwitcher collapsed={collapsed} onSelectGame={onSelectGame} onOpenGames={() => navigate('games')} />
      </div>
      <Divider />
      <nav aria-label={t.nav.label} className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-2">
        <ul className="flex flex-col gap-0.5">
          {items.map((item) => (
            <li key={item.id}>
              <SidebarItem {...item} collapsed={collapsed} active={route === item.id} onClick={() => navigate(item.id)} />
            </li>
          ))}
        </ul>
      </nav>
      <Divider />
      <div className="flex flex-col gap-0.5 p-2">
        <ProfileButton collapsed={collapsed} />
        <SidebarItem icon={Settings} label={t.nav.settings} collapsed={collapsed} active={route === 'settings'} onClick={() => navigate('settings')} />
        <SidebarItem icon={Info} label={t.nav.about} collapsed={collapsed} onClick={() => openOverlay('about')} aria-haspopup="dialog" />
      </div>
      <div className={cx('flex shrink-0 items-center gap-1 px-2 pb-2', collapsed ? 'flex-col' : 'pl-5')}>
        <span className={cx('font-mono text-caption font-normal text-fg-4', !collapsed && 'flex-1', collapsed && 'order-last')}>
          {format(t.sidebar.version, { version })}
        </span>
        <IconButton
          icon={collapsed ? PanelLeftOpen : PanelLeftClose}
          label={collapsed ? t.sidebar.expand : t.sidebar.collapse}
          tooltipPlacement="right"
          onClick={toggle}
        />
      </div>
    </aside>
  )
}
