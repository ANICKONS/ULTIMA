import { invoke } from '../bridge.js'

/**
 * @typedef {object} GameMeta
 * @property {string} id
 * @property {string} name
 * @property {string} shortName
 * @property {string} folder
 * @property {string[]} fileTypes      e.g. ['.pak', '.zip', '.rar']
 * @property {Record<string, boolean>} features
 */

/** @returns {Promise<GameMeta[]>} */
export const listGames = () => invoke('games:list')
