// ─────────────────────────────────────────────────────────────────────────────
//  games/contract.js — the backend game-module contract (ULTIMA 2.0).
//
//  A game module (games/<id>/index.js) exports { meta, tools, createIntegration }.
//  Shared code never compares game ids: differences live in the module.
// ─────────────────────────────────────────────────────────────────────────────
const { AppError } = require('../core/errors');

/**
 * @typedef {Object} GameMeta
 * @property {string} id          e.g. 'bg3'
 * @property {string} name        e.g. "Baldur's Gate 3"
 * @property {string} shortName   e.g. 'BG3'
 * @property {string} folder      filesystem segment for per-game data, e.g. 'BG3'
 * @property {string[]} fileTypes accepted mod files, e.g. ['.pak', '.zip', '.rar']
 * @property {{ modpack: boolean }} features
 */

/**
 * @typedef {Object} IntegrationContext
 * @property {GameMeta} meta
 * @property {ReturnType<typeof import('../core/paths').createPaths>} paths
 * @property {typeof import('../core/steam')} steam
 * @property {typeof import('../core/tools/runtimes/dotnet')} dotnet
 * @property {typeof import('../core/tools/toolManager').createToolManager} createToolManager
 * @property {boolean} isPackaged
 * @property {string} appRoot     app.getAppPath() (repo root in development)
 */

/**
 * @typedef {Object} IntegrationStatus
 * @property {string} gameId
 * @property {boolean} ready      every required tool is present
 * @property {{ path: string|null, source: 'saved'|'detected'|null, valid: boolean }} gamePath
 * @property {import('../core/tools/manifest').ToolStatus[]} tools
 * @property {{ instanceDir: string|null, profile: string|null, profiles: string[] }} [modOrganizer]
 * @property {object} [patcher]
 */

/**
 * @typedef {Object} GameIntegration
 * @property {() => Promise<IntegrationStatus>} status
 * @property {() => Promise<IntegrationStatus>} detectGamePath
 * @property {(dir: string) => Promise<IntegrationStatus>} setGamePath     throws GAME_PATH_INVALID
 * @property {() => Promise<IntegrationStatus>} clearGamePath
 * @property {(dir: string) => Promise<IntegrationStatus>} [setModOrganizer] only games with MO2 support
 * @property {(toolId: string, options?: { signal?: AbortSignal, onProgress?: Function }) => Promise<object>} installTool
 * @property {(toolId: string) => Promise<object>} removeTool
 */

/**
 * @typedef {Object} GameModule
 * @property {GameMeta} meta
 * @property {object[]} tools  tool/runtime manifests in display order
 * @property {(ctx: IntegrationContext) => GameIntegration} createIntegration
 */

const ID_RE = /^[a-z0-9-]{1,40}$/;
const FOLDER_RE = /^[A-Za-z0-9_-]{1,40}$/;
const INTEGRATION_METHODS = ['status', 'detectGamePath', 'setGamePath', 'clearGamePath', 'installTool', 'removeTool'];

function broken(what, reason) {
  return new AppError('INTERNAL', `Game module ${what}: ${reason}`);
}

/**
 * Throw when `mod` does not satisfy the GameModule contract (checked at startup).
 * @param {unknown} mod
 * @returns {GameModule}
 */
function assertGameModule(mod) {
  const meta = mod?.meta;
  const label = meta?.id ?? '?';
  if (!meta || !ID_RE.test(meta.id ?? '')) throw broken(label, 'meta.id');
  for (const key of ['name', 'shortName']) {
    if (typeof meta[key] !== 'string' || !meta[key]) throw broken(label, `meta.${key}`);
  }
  if (!FOLDER_RE.test(meta.folder ?? '')) throw broken(label, 'meta.folder');
  if (!Array.isArray(meta.fileTypes) || !meta.fileTypes.every((t) => /^\.[a-z0-9]+$/.test(t))) {
    throw broken(label, 'meta.fileTypes');
  }
  if (!meta.features || typeof meta.features.modpack !== 'boolean') throw broken(label, 'meta.features');
  if (!Array.isArray(mod.tools)) throw broken(label, 'tools');
  if (typeof mod.createIntegration !== 'function') throw broken(label, 'createIntegration');
  return mod;
}

/**
 * Throw when an integration object lacks a required method.
 * @param {unknown} integration
 * @param {GameMeta} meta
 * @returns {GameIntegration}
 */
function assertGameIntegration(integration, meta) {
  for (const method of INTEGRATION_METHODS) {
    if (typeof integration?.[method] !== 'function') throw broken(meta.id, `integration.${method}`);
  }
  if (integration.setModOrganizer !== undefined && typeof integration.setModOrganizer !== 'function') {
    throw broken(meta.id, 'integration.setModOrganizer');
  }
  return integration;
}

module.exports = { assertGameModule, assertGameIntegration };
