import { createContext, useContext } from 'react'

/**
 * @typedef {object} LocaleApi
 * @property {'ru' | 'en'} lang
 * @property {typeof import('./ru.js').default & { game: Record<string, any> }} t
 * @property {(template: string, vars?: Record<string, string | number>) => string} format
 * @property {(forms: Record<string, string>, count: number, vars?: Record<string, string | number>) => string} plural
 * @property {(value: string | number | Date) => string} formatDate
 * @property {(value: string | number | Date, now: number) => string} formatRelative
 * @property {(value: number) => string} formatNumber
 * @property {(ratio: number) => string} formatPercent
 * @property {(bytes: number) => string} formatBytes
 */

export const LocaleContext = createContext(/** @type {LocaleApi | null} */ (null))

/** @returns {LocaleApi} */
export function useLocale() {
  const api = useContext(LocaleContext)
  if (!api) throw new Error('LocaleProvider is missing')
  return api
}
