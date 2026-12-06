import { DictionaryPage } from '@features/dictionary/DictionaryPage.jsx'
import { GamesPage } from '@features/games/GamesPage.jsx'
import { ProjectsPage } from '@features/projects/ProjectsPage.jsx'
import { SettingsPage } from '@features/settings/SettingsPage.jsx'
import { useGames } from '@games/GameContext.js'
import { useNavigation } from './navigation/NavigationContext.js'

/**
 * Renders the resolved route. Features get what they need as props, because they sit below
 * the games layer and cannot read plugins themselves.
 * @param {{ route: string, onSelectGame: (id: string) => void }} props
 */
export function RouteView({ route, onSelectGame }) {
  const { games, activeGame } = useGames()
  const { openOverlay } = useNavigation()

  if (route === 'settings') return <SettingsPage onOpenAbout={() => openOverlay('about')} />
  if (route === 'games' || !activeGame) {
    const cards = games.map(({ id, meta, plugin }) => ({
      id,
      name: meta.name,
      fileTypes: meta.fileTypes,
      poster: plugin.assets.poster,
      accent: plugin.accent,
    }))
    return <GamesPage games={cards} currentId={activeGame?.id ?? null} onSelect={onSelectGame} />
  }
  if (route === 'projects') {
    return (
      <ProjectsPage
        key={activeGame.id}
        gameId={activeGame.id}
        gameName={activeGame.meta.name}
        fileTypes={activeGame.meta.fileTypes}
        backdrop={activeGame.plugin.assets.backdrop}
      />
    )
  }
  if (route === 'dictionary') return <DictionaryPage gameName={activeGame.meta.name} />

  const PluginPage = activeGame.plugin.routes.find((entry) => entry.id === route)?.Page
  return PluginPage ? <PluginPage gameId={activeGame.id} /> : null
}
