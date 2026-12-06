import { invoke } from '../bridge.js'

/**
 * @typedef {object} Settings
 * @property {{
 *   appLanguage: 'ru' | 'en',
 *   selectedGame: string | null,
 *   sidebarCollapsed: boolean,
 *   dock: { projects: boolean, editor: boolean },
 *   autoUpdateEnabled: boolean,
 * }} general
 */

/** @returns {Promise<Settings>} */
export const getSettings = () => invoke('settings:get')

/**
 * Deep-merges `patch` into the stored settings (unknown keys are ignored by the backend).
 * @param {object} patch
 * @returns {Promise<Settings>}
 */
export const updateSettings = (patch) => invoke('settings:update', { patch })
