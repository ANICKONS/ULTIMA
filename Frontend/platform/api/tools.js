import { invoke, on } from '../bridge.js'

/**
 * @typedef {object} ToolProgress
 * @property {string} gameId
 * @property {string} toolId
 * @property {'download' | 'verify' | 'extract' | 'install'} phase
 * @property {number} received
 * @property {number} total     0 when unknown
 */

/** Resolves when the install finishes; rejects with ABORTED after `cancelTool`. */
export const installTool = (gameId, toolId) => invoke('tools:install', { gameId, toolId })

export const cancelTool = (gameId, toolId) => invoke('tools:cancel', { gameId, toolId })

export const removeTool = (gameId, toolId) => invoke('tools:remove', { gameId, toolId })

/** @param {(progress: ToolProgress) => void} callback @returns {() => void} */
export const onToolProgress = (callback) => on('tools:progress', callback)
