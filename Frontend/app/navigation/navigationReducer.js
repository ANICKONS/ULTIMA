/**
 * Core routes. Plugins add their own route ids (GamePlugin.routes).
 * @typedef {'games' | 'projects' | 'dictionary' | 'settings' | string} Route
 * @typedef {'about' | null} Overlay
 * @typedef {{ route: Route, overlay: Overlay }} NavigationState
 */

export const CORE_ROUTES = Object.freeze(['games', 'projects', 'dictionary', 'settings'])

/** @type {NavigationState} */
export const initialNavigation = Object.freeze({ route: 'projects', overlay: null })

/**
 * @param {NavigationState} state
 * @param {{ type: 'navigate', route: Route } | { type: 'openOverlay', overlay: Overlay } | { type: 'closeOverlay' }} action
 * @returns {NavigationState}
 */
export function navigationReducer(state, action) {
  switch (action.type) {
    case 'navigate':
      return state.route === action.route ? state : { ...state, route: action.route }
    case 'openOverlay':
      return { ...state, overlay: action.overlay }
    case 'closeOverlay':
      return state.overlay === null ? state : { ...state, overlay: null }
    default:
      return state
  }
}

/**
 * The route actually shown: the games screen without a selected game (settings stay
 * reachable), and "projects" when a plugin route belongs to another game.
 * @param {Route} route
 * @param {{ plugin: { routes: { id: string }[] } } | null} activeGame
 * @returns {Route}
 */
export function resolveRoute(route, activeGame) {
  if (!activeGame) return route === 'settings' ? 'settings' : 'games'
  if (CORE_ROUTES.includes(route)) return route
  return activeGame.plugin.routes.some((entry) => entry.id === route) ? route : 'projects'
}
