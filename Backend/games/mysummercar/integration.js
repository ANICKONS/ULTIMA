// ─────────────────────────────────────────────────────────────────────────────
//  games/mysummercar/integration.js — My Summer Car ↔ this machine.
//
//  • game folder: games/MSC/integration.json (the 1.x Tools/MSC/integration.json
//    is read until the new file exists), Steam detection, valid when
//    mysummercar.exe exists;
//  • tools: MscLocTool (required) + MSCLoc API patcher (optional), both pinned
//    and installed through the core tool manager;
//  • patcher in the game: <game>/Mods/MSCLocAPI.dll + MSCLocAPI.version sidecar,
//    the same files as 1.x gameIntegration.js, so existing installs are seen.
// ─────────────────────────────────────────────────────────────────────────────
const fs = require('node:fs');
const crypto = require('node:crypto');
const { AppError } = require('../../core/errors');
const { resolveInside } = require('../../core/fsSafe');
const { createIntegrationStore } = require('../../services/integration/integrationStore');
const { createGamePath } = require('../../services/integration/gamePath');
const { createToolSet, requiredToolsReady } = require('../../services/integration/toolSet');
const { TOOLS, MSC_TOOL, MSC_PATCHER } = require('./toolConfig');

const STEAM_DIR_NAME = 'My Summer Car';
const GAME_EXE = 'mysummercar.exe';
// MSCLoader runs the Mod lifecycle only for assemblies in Mods/ (not References/).
const PATCHER_SUBDIR = 'Mods';
const LOCKED_CODES = new Set(['EBUSY', 'EPERM', 'EACCES', 'UNKNOWN']);

async function sha256File(file) {
  return crypto.createHash('sha256').update(await fs.promises.readFile(file)).digest('hex');
}

async function readText(file) {
  try {
    return (await fs.promises.readFile(file, 'utf8')).trim() || null;
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

/**
 * @param {import('../contract').IntegrationContext} ctx
 */
function createIntegration(ctx) {
  const { meta, paths, steam } = ctx;
  const store = createIntegrationStore({
    file: paths.integrationFile(meta.folder),
    legacyFile: paths.legacy.toolsIntegrationFile(meta.folder),
  });
  const toolManager = ctx.createToolManager({ toolsRoot: paths.toolsDir(meta.folder) });
  const tools = createToolSet({ manifests: TOOLS, toolManager, dotnet: ctx.dotnet });
  const gamePath = createGamePath({
    store,
    validate: (dir) => steam.isGameDir(dir, GAME_EXE),
    detect: () => steam.findGame({ dirName: STEAM_DIR_NAME, exeRelPath: GAME_EXE }),
  });

  const patcherFiles = (gameDir) => ({
    dll: resolveInside(gameDir, PATCHER_SUBDIR, MSC_PATCHER.fileName),
    version: resolveInside(gameDir, PATCHER_SUBDIR, MSC_PATCHER.versionFile),
  });

  /** State of the patcher copy inside the game folder. */
  async function patcherStatus() {
    const base = { name: MSC_PATCHER.name, version: MSC_PATCHER.version, installed: false, installedVersion: null, upToDate: false };
    const gameDir = await gamePath.validPath();
    if (!gameDir) return base;
    const files = patcherFiles(gameDir);
    let hash;
    try {
      hash = await sha256File(files.dll);
    } catch (err) {
      if (err.code === 'ENOENT') return base;
      throw err;
    }
    return { ...base, installed: true, installedVersion: await readText(files.version), upToDate: hash === MSC_PATCHER.sha256 };
  }

  /** @returns {Promise<import('../contract').IntegrationStatus>} */
  async function status() {
    const [gp, toolStatuses, patcher] = await Promise.all([gamePath.snapshot(), tools.statuses(), patcherStatus()]);
    return { gameId: meta.id, ready: requiredToolsReady(toolStatuses), gamePath: gp, tools: toolStatuses, patcher };
  }

  async function requireGameDir() {
    const dir = await gamePath.validPath();
    if (!dir) throw new AppError('GAME_PATH_INVALID', 'My Summer Car folder is not set or no longer valid');
    return dir;
  }

  /**
   * Copy the pinned patcher into <game>/Mods (downloading it first when needed).
   * @param {{ signal?: AbortSignal, onProgress?: Function }} [options]
   * @throws {AppError} GAME_PATH_INVALID | BUSY (file locked: the game is running) | download errors
   */
  async function installPatcherToGame(options = {}) {
    const gameDir = await requireGameDir();
    const toolState = (await tools.status(MSC_PATCHER.id)).state;
    if (toolState !== 'installed') await tools.install(MSC_PATCHER.id, options);
    const src = await tools.resolve(MSC_PATCHER.id);
    const files = patcherFiles(gameDir);
    try {
      await fs.promises.mkdir(resolveInside(gameDir, PATCHER_SUBDIR), { recursive: true });
      await fs.promises.copyFile(src, files.dll);
      await fs.promises.writeFile(files.version, MSC_PATCHER.version, 'utf8');
    } catch (err) {
      if (LOCKED_CODES.has(err.code)) {
        throw new AppError('BUSY', 'MSCLocAPI.dll is in use (is the game running?)', { reason: 'file-locked' });
      }
      throw err;
    }
    return status();
  }

  /** Remove the patcher and its sidecar from <game>/Mods. */
  async function removePatcherFromGame() {
    const files = patcherFiles(await requireGameDir());
    try {
      await fs.promises.rm(files.dll, { force: true });
      await fs.promises.rm(files.version, { force: true });
    } catch (err) {
      if (LOCKED_CODES.has(err.code)) {
        throw new AppError('BUSY', 'MSCLocAPI.dll is in use (is the game running?)', { reason: 'file-locked' });
      }
      throw err;
    }
    return status();
  }

  return {
    status,
    async detectGamePath() { await gamePath.detect(); return status(); },
    async setGamePath(dir) { await gamePath.set(dir); return status(); },
    async clearGamePath() { await gamePath.clear(); return status(); },
    installTool: (toolId, options) => tools.install(toolId, options),
    removeTool: (toolId) => tools.remove(toolId),
    installPatcherToGame,
    removePatcherFromGame,
    /** Absolute path of the installed MscLocTool.exe. @throws {AppError} TOOL_MISSING */
    resolveMscLocTool: () => tools.resolve(MSC_TOOL.id),
  };
}

module.exports = { createIntegration, STEAM_DIR_NAME, GAME_EXE };
