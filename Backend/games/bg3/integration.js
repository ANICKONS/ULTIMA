// ─────────────────────────────────────────────────────────────────────────────
//  games/bg3/integration.js — Baldur's Gate 3 ↔ this machine.
//
//  • game folder: saved in games/BG3/integration.json, detected via Steam
//    (steamapps/common/Baldurs Gate 3), valid when bin/bg3.exe exists;
//  • Mod Organizer 2 instance (ModOrganizer.ini with gameName=Baldur's Gate 3):
//    instance folder + selected profile, profiles listed in the status;
//  • tools: LSLib Divine (download) + .NET 8 (runtime).
//  `ready` depends on the required tools only; game path and MO2 are informational.
// ─────────────────────────────────────────────────────────────────────────────
const path = require('node:path');
const { AppError } = require('../../core/errors');
const { createIntegrationStore } = require('../../services/integration/integrationStore');
const { createGamePath } = require('../../services/integration/gamePath');
const { createToolSet, requiredToolsReady } = require('../../services/integration/toolSet');
const { readInstance } = require('./modpack/mo2');
const { TOOLS } = require('./toolConfig');
const { getDivine } = require('./divine');

const STEAM_DIR_NAME = 'Baldurs Gate 3';
const GAME_EXE = 'bin/bg3.exe';
const MO2_GAME_NAME = "Baldur's Gate 3";

/**
 * Read an MO2 instance; null when the folder is not (or no longer) one.
 * @param {string} dir
 */
function tryReadInstance(dir) {
  try {
    return readInstance(dir);
  } catch {
    return null; // readInstance throws when ModOrganizer.ini is missing/unreadable: "not an instance"
  }
}

/**
 * @param {import('../contract').IntegrationContext} ctx
 * @returns {import('../contract').GameIntegration & { getDivine: () => Promise<object> }}
 */
function createIntegration(ctx) {
  const { meta, paths, steam } = ctx;
  const store = createIntegrationStore({ file: paths.integrationFile(meta.folder) });
  const toolManager = ctx.createToolManager({ toolsRoot: paths.toolsDir(meta.folder) });
  const tools = createToolSet({ manifests: TOOLS, toolManager, dotnet: ctx.dotnet });
  const gamePath = createGamePath({
    store,
    validate: (dir) => steam.isGameDir(dir, GAME_EXE),
    detect: () => steam.findGame({ dirName: STEAM_DIR_NAME, exeRelPath: GAME_EXE }),
  });

  async function modOrganizerStatus() {
    const saved = (await store.read()).modOrganizer || {};
    const instanceDir = typeof saved.instanceDir === 'string' ? saved.instanceDir : null;
    const instance = instanceDir ? tryReadInstance(instanceDir) : null;
    const profiles = instance ? instance.profiles : [];
    const profile = typeof saved.profile === 'string' && profiles.includes(saved.profile) ? saved.profile : null;
    return { instanceDir, profile, profiles };
  }

  /** @returns {Promise<import('../contract').IntegrationStatus>} */
  async function status() {
    const [gp, toolStatuses, modOrganizer] = await Promise.all([gamePath.snapshot(), tools.statuses(), modOrganizerStatus()]);
    return { gameId: meta.id, ready: requiredToolsReady(toolStatuses), gamePath: gp, tools: toolStatuses, modOrganizer };
  }

  /**
   * Remember an MO2 instance folder and its selected profile.
   * @param {string} dir
   * @throws {AppError} VALIDATION when the folder is not a BG3 MO2 instance
   */
  async function setModOrganizer(dir) {
    const instanceDir = typeof dir === 'string' && path.isAbsolute(dir) ? path.resolve(dir) : null;
    const instance = instanceDir ? tryReadInstance(instanceDir) : null;
    if (!instance) {
      throw new AppError('VALIDATION', 'ModOrganizer.ini not found in the selected folder', { reason: 'not-mo2-instance', path: String(dir) });
    }
    if (instance.gameName !== MO2_GAME_NAME) {
      throw new AppError('VALIDATION', `This Mod Organizer instance manages ${instance.gameName || 'another game'}`, {
        reason: 'wrong-game', gameName: instance.gameName,
      });
    }
    const profile = instance.profiles.includes(instance.selectedProfile) ? instance.selectedProfile : (instance.profiles[0] || null);
    await store.patch({ modOrganizer: { instanceDir, profile } });
    return status();
  }

  return {
    status,
    async detectGamePath() { await gamePath.detect(); return status(); },
    async setGamePath(dir) { await gamePath.set(dir); return status(); },
    async clearGamePath() { await gamePath.clear(); return status(); },
    setModOrganizer,
    installTool: (toolId, options) => tools.install(toolId, options),
    removeTool: (toolId) => tools.remove(toolId),
    /** Divine CLI resolved through this integration's tool manager. */
    getDivine: () => getDivine({ toolManager, isPackaged: ctx.isPackaged, repoRoot: ctx.appRoot }),
  };
}

module.exports = { createIntegration, STEAM_DIR_NAME, GAME_EXE };
