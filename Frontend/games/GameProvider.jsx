import { useCallback, useMemo } from 'react'
import { listGames } from '@platform/api/games.js'
import { useSettings } from '@platform/settings/SettingsContext.js'
import { useResource } from '@shared/useResource.js'
import { GameContext } from './GameContext.js'
import { getPlugin } from './registry.js'

/**
 * Joins `games:list` with the plugin registry and exposes the selected game. Renders children
 * once the list is loaded; a failed load goes to the nearest ErrorBoundary.
 */
export function GameProvider({ children }) {
  const { settings, update } = useSettings()
  const { data: metas, error } = useResource('games', listGames)

  const games = useMemo(
    () =>
      (metas ?? [])
        .map((meta) => ({ id: meta.id, meta, plugin: getPlugin(meta.id) }))
        .filter((game) => game.plugin !== null),
    [metas],
  )

  const selectedId = settings.general.selectedGame
  const activeGame = games.find((game) => game.id === selectedId) ?? null
  const selectGame = useCallback((id) => update({ general: { selectedGame: id } }), [update])

  const value = useMemo(() => ({ games, activeGame, selectGame }), [games, activeGame, selectGame])
  if (error) throw error
  if (!metas) return null
  return <GameContext value={value}>{children}</GameContext>
}
