import { invoke } from '../bridge.js'

/**
 * @typedef {object} ProjectSummary
 * @property {string} id
 * @property {string} gameId
 * @property {string} name
 * @property {string} sourceFile      file name without the path
 * @property {string} targetLanguage
 * @property {string} createdAt       ISO
 * @property {string} updatedAt       ISO
 * @property {{ total: number | null, translated: number }} stats
 */

/** @param {string} gameId @returns {Promise<ProjectSummary[]>} */
export const listProjects = (gameId) => invoke('projects:list', { gameId })
