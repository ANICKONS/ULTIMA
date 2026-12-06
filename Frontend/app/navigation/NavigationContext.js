import { createContext, useContext } from 'react'

/**
 * @typedef {object} NavigationApi
 * @property {import('./navigationReducer.js').Route} route        as requested (see resolveRoute)
 * @property {import('./navigationReducer.js').Overlay} overlay
 * @property {(route: import('./navigationReducer.js').Route) => void} navigate
 * @property {(overlay: import('./navigationReducer.js').Overlay) => void} openOverlay
 * @property {() => void} closeOverlay
 */

export const NavigationContext = createContext(/** @type {NavigationApi | null} */ (null))

/** @returns {NavigationApi} */
export function useNavigation() {
  const api = useContext(NavigationContext)
  if (!api) throw new Error('NavigationProvider is missing')
  return api
}
