import { invoke } from '../bridge.js'

/**
 * @typedef {object} ToolStatus
 * @property {string} id
 * @property {string} name
 * @property {'tool' | 'runtime'} kind
 * @property {boolean} required
 * @property {string} version
 * @property {string | null} installedVersion
 * @property {'installed' | 'missing' | 'update' | 'corrupt' | 'installing'} state
 * @property {number} sizeBytes
 * @property {string} [description]
 */

/**
 * @typedef {object} IntegrationStatus
 * @property {string} gameId
 * @property {boolean} ready
 * @property {{ path: string | null, source: 'saved' | 'detected' | null, valid: boolean }} gamePath
 * @property {ToolStatus[]} tools
 * @property {{ instanceDir: string | null, profile: string | null, profiles: string[] }} [modOrganizer]
 * @property {{ installed: boolean, installedVersion: string | null, version: string, upToDate: boolean }} [patcher]
 */

/** @param {string} gameId @returns {Promise<IntegrationStatus>} */
export const getStatus = (gameId) => invoke('integration:status', { gameId })

/** @param {string} gameId @returns {Promise<IntegrationStatus>} */
export const detectGamePath = (gameId) => invoke('integration:detectGamePath', { gameId })

/** Opens the folder dialog in the main process. @param {string} gameId @returns {Promise<IntegrationStatus>} */
export const pickGamePath = (gameId) => invoke('integration:pickGamePath', { gameId })

/** @param {string} gameId @returns {Promise<IntegrationStatus>} */
export const clearGamePath = (gameId) => invoke('integration:clearGamePath', { gameId })

/** @param {string} gameId @returns {Promise<IntegrationStatus>} */
export const pickModOrganizer = (gameId) => invoke('integration:pickModOrganizer', { gameId })
