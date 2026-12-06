import { deepMergeKnown } from '@shared/deepMerge.js'
import { AppError } from '../errors.js'
import { DEFAULT_SETTINGS } from '../settings/defaults.js'
import { DETECTED_PATHS, GAMES, PICKED_MO2, PICKED_PATHS, PROJECTS, createIntegrationState } from './fixtures.js'
import { simulateInstall } from './installer.js'

const STORAGE_KEY = 'ultima:mock:settings'
const ALLOWED_HOSTS = ['github.com', 'discord.gg', 'boosty.to']

function loadSettings() {
  let stored = null
  try {
    stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null')
  } catch {
    stored = null
  }
  const settings = deepMergeKnown({ ...DEFAULT_SETTINGS, general: { ...DEFAULT_SETTINGS.general, selectedGame: 'bg3' } }, stored)
  // `?mock=first-run` starts without a selected game (not persisted until the user picks one).
  if (new URLSearchParams(window.location.search).get('mock') === 'first-run') {
    return deepMergeKnown(settings, { general: { selectedGame: null } })
  }
  return settings
}

const recomputeReady = (status) => ({
  ...status,
  ready: status.tools.every((tool) => !tool.required || tool.state === 'installed' || tool.state === 'update'),
})

/**
 * In-memory implementation of every channel in foundation §2.2.
 * @param {(event: string, payload: unknown) => void} emit
 */
export function createHandlers(emit) {
  let settings = loadSettings()
  const integration = createIntegrationState()
  const installs = new Map()

  const statusOf = (gameId) => {
    const status = integration[gameId]
    if (!status) throw new AppError('NOT_FOUND', `Unknown game: ${gameId}`)
    return status
  }
  const updateStatus = (gameId, change) => {
    integration[gameId] = recomputeReady({ ...statusOf(gameId), ...change(statusOf(gameId)) })
    return integration[gameId]
  }
  const toolOf = (gameId, toolId) => {
    const tool = statusOf(gameId).tools.find((entry) => entry.id === toolId)
    if (!tool) throw new AppError('NOT_FOUND', `Unknown tool: ${toolId}`)
    return tool
  }
  const setTool = (gameId, toolId, patch) =>
    updateStatus(gameId, (status) => ({
      tools: status.tools.map((tool) => (tool.id === toolId ? { ...tool, ...patch } : tool)),
    })).tools.find((tool) => tool.id === toolId)

  return {
    'app:info': () => ({ version: __APP_VERSION__, isPackaged: false, platform: 'web' }),

    'shell:openExternal': ({ url }) => {
      const parsed = new URL(url)
      if (parsed.protocol !== 'https:' || !ALLOWED_HOSTS.includes(parsed.hostname)) {
        throw new AppError('VALIDATION', `Host not allowed: ${parsed.hostname}`)
      }
      window.open(parsed.href, '_blank', 'noopener,noreferrer')
      return null
    },

    'settings:get': () => settings,
    'settings:update': ({ patch }) => {
      settings = deepMergeKnown(settings, patch)
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
      return settings
    },

    'games:list': () => GAMES,

    'integration:status': ({ gameId }) => statusOf(gameId),
    'integration:detectGamePath': ({ gameId }) => {
      const path = DETECTED_PATHS[gameId]
      if (!path) throw new AppError('NOT_FOUND', 'Game not found in Steam libraries')
      return updateStatus(gameId, () => ({ gamePath: { path, source: 'detected', valid: true } }))
    },
    'integration:pickGamePath': ({ gameId }) =>
      updateStatus(gameId, () => ({ gamePath: { path: PICKED_PATHS[gameId], source: 'saved', valid: true } })),
    'integration:clearGamePath': ({ gameId }) =>
      updateStatus(gameId, () => ({ gamePath: { path: null, source: null, valid: false } })),
    'integration:pickModOrganizer': ({ gameId }) => {
      if (!statusOf(gameId).modOrganizer) throw new AppError('UNSUPPORTED', 'Mod Organizer is not supported')
      return updateStatus(gameId, () => ({ modOrganizer: { ...PICKED_MO2 } }))
    },

    'tools:install': async ({ gameId, toolId }) => {
      const tool = toolOf(gameId, toolId)
      if (installs.has(`${gameId}:${toolId}`)) throw new AppError('BUSY', 'Already installing')
      const controller = new AbortController()
      installs.set(`${gameId}:${toolId}`, controller)
      const previous = { state: tool.state, installedVersion: tool.installedVersion }
      setTool(gameId, toolId, { state: 'installing' })
      try {
        await simulateInstall({ gameId, tool, emit, signal: controller.signal })
        return setTool(gameId, toolId, { state: 'installed', installedVersion: tool.version })
      } catch (error) {
        setTool(gameId, toolId, previous)
        throw error
      } finally {
        installs.delete(`${gameId}:${toolId}`)
      }
    },
    'tools:cancel': ({ gameId, toolId }) => {
      installs.get(`${gameId}:${toolId}`)?.abort()
      return null
    },
    'tools:remove': ({ gameId, toolId }) => {
      toolOf(gameId, toolId)
      return setTool(gameId, toolId, { state: 'missing', installedVersion: null })
    },

    'projects:list': ({ gameId }) => {
      statusOf(gameId)
      return PROJECTS[gameId] ?? []
    },
  }
}
