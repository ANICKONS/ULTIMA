import * as integrationApi from '@platform/api/integration.js'
import * as toolsApi from '@platform/api/tools.js'

/**
 * Integration state per game id, outside React (read with useSyncExternalStore). Every game has
 * its own entry, so a late answer for one game can never overwrite another game's state.
 *
 * @typedef {object} IntegrationEntry
 * @property {import('@platform/api/integration.js').IntegrationStatus | null} status
 * @property {unknown} error                         last failed status load
 * @property {Record<string, true>} pending          running actions: 'status', 'gamePath', 'mo2', 'tool:<id>'
 * @property {Record<string, import('@platform/api/tools.js').ToolProgress>} progress   by tool id
 */

/** @type {IntegrationEntry} */
const EMPTY = Object.freeze({ status: null, error: null, pending: Object.freeze({}), progress: Object.freeze({}) })

/** @type {Record<string, IntegrationEntry>} */
let entries = {}
const listeners = new Set()
/** Latest request number per game for calls that replace the whole status. */
const sequence = {}
let stopProgress = null

const emit = () => listeners.forEach((listener) => listener())

const without = (record, key) => Object.fromEntries(Object.entries(record).filter(([name]) => name !== key))

/** @param {string} gameId @param {(entry: IntegrationEntry) => Partial<IntegrationEntry>} change */
function patch(gameId, change) {
  const entry = entries[gameId] ?? EMPTY
  entries = { ...entries, [gameId]: { ...entry, ...change(entry) } }
  emit()
}

const setPending = (gameId, key, on) =>
  patch(gameId, (entry) => ({ pending: on ? { ...entry.pending, [key]: true } : without(entry.pending, key) }))

function onProgress(progress) {
  patch(progress.gameId, (entry) => ({ progress: { ...entry.progress, [progress.toolId]: progress } }))
}

export function subscribe(listener) {
  listeners.add(listener)
  stopProgress ??= toolsApi.onToolProgress(onProgress)
  return () => listeners.delete(listener)
}

/** @param {string | null} gameId @returns {IntegrationEntry} */
export const getEntry = (gameId) => (gameId ? entries[gameId] ?? EMPTY : EMPTY)

/**
 * Runs a call that answers with a full IntegrationStatus. Only the newest call per game may
 * write its answer.
 */
async function replaceStatus(gameId, pendingKey, call) {
  const id = (sequence[gameId] ?? 0) + 1
  sequence[gameId] = id
  setPending(gameId, pendingKey, true)
  try {
    const status = await call()
    if (sequence[gameId] === id && status?.gameId === gameId) patch(gameId, () => ({ status, error: null }))
    return status
  } catch (error) {
    if (pendingKey === 'status' && sequence[gameId] === id) patch(gameId, () => ({ error }))
    throw error
  } finally {
    setPending(gameId, pendingKey, false)
  }
}

export const refresh = (gameId) => replaceStatus(gameId, 'status', () => integrationApi.getStatus(gameId))

/** Loads the status once per game (no-op when it is loaded or loading). */
export function ensureLoaded(gameId) {
  const entry = getEntry(gameId)
  if (entry.status || entry.pending.status) return
  refresh(gameId).catch(() => {
    // The error is stored in the entry and shown by the panel.
  })
}

export const detectGamePath = (gameId) => replaceStatus(gameId, 'gamePath', () => integrationApi.detectGamePath(gameId))
export const pickGamePath = (gameId) => replaceStatus(gameId, 'gamePath', () => integrationApi.pickGamePath(gameId))
export const clearGamePath = (gameId) => replaceStatus(gameId, 'gamePath', () => integrationApi.clearGamePath(gameId))
export const pickModOrganizer = (gameId) => replaceStatus(gameId, 'mo2', () => integrationApi.pickModOrganizer(gameId))

function setToolState(gameId, toolId, state) {
  patch(gameId, (entry) => ({
    status: entry.status && {
      ...entry.status,
      tools: entry.status.tools.map((tool) => (tool.id === toolId ? { ...tool, state } : tool)),
    },
  }))
}

/** Tool actions answer with one ToolStatus; the full status is reloaded afterwards for `ready`. */
async function toolAction(gameId, toolId, call) {
  setPending(gameId, `tool:${toolId}`, true)
  try {
    return await call()
  } finally {
    patch(gameId, (entry) => ({ progress: without(entry.progress, toolId), pending: without(entry.pending, `tool:${toolId}`) }))
    refresh(gameId).catch(() => {})
  }
}

export function installTool(gameId, toolId) {
  setToolState(gameId, toolId, 'installing')
  return toolAction(gameId, toolId, () => toolsApi.installTool(gameId, toolId))
}

export const removeTool = (gameId, toolId) => toolAction(gameId, toolId, () => toolsApi.removeTool(gameId, toolId))

export const cancelTool = (gameId, toolId) => toolsApi.cancelTool(gameId, toolId)
