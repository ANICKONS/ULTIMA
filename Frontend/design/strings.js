import { createContext, useContext } from 'react'

/**
 * Built-in labels of the primitives (close, clear, cancel…). The design layer cannot import
 * dictionaries, so the app provides them: <DesignStrings value={t.design}>.
 * @typedef {{ close: string, clear: string, cancel: string, confirm: string, loading: string }} DesignStringsValue
 */
export const DesignStrings = createContext(/** @type {DesignStringsValue | null} */ (null))

/** @returns {DesignStringsValue} */
export function useDesignStrings() {
  const value = useContext(DesignStrings)
  if (!value) throw new Error('DesignStrings provider is missing')
  return value
}
