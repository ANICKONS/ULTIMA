import { pluginText } from '@games/contract.js'
import { CORE_ROUTES } from './navigationReducer.js'

/**
 * Human label of a route (breadcrumbs, sidebar).
 * @param {string} route
 * @param {import('@locales/LocaleContext.js').LocaleApi['t']} t
 * @param {import('@games/GameContext.js').Game | null} activeGame
 */
export function routeLabel(route, t, activeGame) {
  if (CORE_ROUTES.includes(route)) return t.nav[route]
  const entry = activeGame?.plugin.routes.find((candidate) => candidate.id === route)
  return entry ? pluginText(t.game[activeGame.id], entry.labelKey) : route
}

/** Routes that do not belong to a game, so the breadcrumbs skip the "Game ›" part. */
export const isGlobalRoute = (route) => route === 'games' || route === 'settings'
