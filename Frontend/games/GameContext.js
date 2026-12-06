import { createContext, useContext } from 'react'

/**
 * @typedef {{ id: string, meta: import('@platform/api/games.js').GameMeta, plugin: import('./contract.js').GamePlugin }} Game
 * @typedef {object} GamesApi
 * @property {Game[]} games            games known to both the backend and the registry
 * @property {Game | null} activeGame  null on first run
 * @property {(id: string) => Promise<void>} selectGame
 */

export const GameContext = createContext(/** @type {GamesApi | null} */ (null))

/** @returns {GamesApi} */
export function useGames() {
  const api = useContext(GameContext)
  if (!api) throw new Error('GameProvider is missing')
  return api
}
