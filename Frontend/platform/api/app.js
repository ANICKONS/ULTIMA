import { invoke } from '../bridge.js'

/** @typedef {{ version: string, isPackaged: boolean, platform: string }} AppInfo */

/** @returns {Promise<AppInfo>} */
export const getAppInfo = () => invoke('app:info')

/**
 * Opens an https link in the system browser (the main process checks the host).
 * @param {string} url
 * @returns {Promise<null>}
 */
export const openExternal = (url) => invoke('shell:openExternal', { url })
