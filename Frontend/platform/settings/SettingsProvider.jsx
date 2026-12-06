import { useCallback, useEffect, useMemo, useState } from 'react'
import { deepMergeKnown } from '@shared/deepMerge.js'
import { getSettings, updateSettings } from '../api/settings.js'
import { DEFAULT_SETTINGS } from './defaults.js'
import { SettingsContext } from './SettingsContext.js'

const normalize = (settings) => deepMergeKnown(DEFAULT_SETTINGS, settings)

/**
 * Loads settings once and renders children after that. Updates are applied locally right away
 * (so toggles feel instant) and then replaced by the backend's answer; on failure the stored
 * settings are reloaded and the error is rethrown to the caller.
 */
export function SettingsProvider({ children }) {
  const [settings, setSettings] = useState(/** @type {import('../api/settings.js').Settings | null} */ (null))

  useEffect(() => {
    let current = true
    getSettings().then(
      (loaded) => current && setSettings(normalize(loaded)),
      (error) => {
        console.error('settings:get failed, using defaults', error)
        if (current) setSettings(DEFAULT_SETTINGS)
      },
    )
    return () => {
      current = false
    }
  }, [])

  const update = useCallback(async (patch) => {
    setSettings((value) => deepMergeKnown(value, patch))
    try {
      setSettings(normalize(await updateSettings(patch)))
    } catch (error) {
      getSettings().then((stored) => setSettings(normalize(stored)), () => {})
      throw error
    }
  }, [])

  const value = useMemo(() => (settings ? { settings, update } : null), [settings, update])
  if (!value) return null
  return <SettingsContext value={value}>{children}</SettingsContext>
}
