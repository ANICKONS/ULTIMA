import { createContext, useContext } from 'react'

/**
 * @typedef {object} SettingsApi
 * @property {import('../api/settings.js').Settings} settings
 * @property {(patch: object) => Promise<void>} update   optimistic; reverts and rethrows on failure
 */

export const SettingsContext = createContext(/** @type {SettingsApi | null} */ (null))

/** @returns {SettingsApi} */
export function useSettings() {
  const api = useContext(SettingsContext)
  if (!api) throw new Error('SettingsProvider is missing')
  return api
}
