// ─────────────────────────────────────────────────────────────────────────────
//  games/bg3/divine.js — get a Divine CLI wrapper with a resolved Divine.exe.
//
//  Resolution order (review §4 step 7):
//    1. env ULTIMA_DIVINE_DIR (folder containing Divine.exe), explicit, so a
//       missing exe there is an error rather than a silent fallback;
//    2. the tool-manager install (<userData>/Tools/BG3/bg3-divine/<version>/);
//    3. only when not packaged: the repository copy tools/BG3/Divine/Divine.exe.
//  Usable from main, tests and scripts/modpack-cli.js (no Electron import).
// ─────────────────────────────────────────────────────────────────────────────
const fs = require('node:fs');
const path = require('node:path');
const DivineCliUtils = require('./manager/bg3_utils/divineCliUtils');
const { AppError } = require('../../core/errors');
const { runTool } = require('../../core/process');
const { createToolManager } = require('../../core/tools/toolManager');
const { DIVINE } = require('./toolConfig');

const DIVINE_TIMEOUT_MS = 10 * 60 * 1000;
// Correct when running from sources (tests, CLI). The bundled main process
// lives in dist-electron/, so main passes `repoRoot: app.getAppPath()`.
const DEFAULT_REPO_ROOT = path.resolve(__dirname, '..', '..', '..');

/**
 * DivineCliUtils whose commands run through core/process.runTool: no shell,
 * timeout, AbortSignal, typed errors (RUNTIME_MISSING when .NET is absent,
 * TOOL_FAILED with stdout/stderr in details).
 */
class DivineCli extends DivineCliUtils {
  /**
   * @param {string[]} args
   * @param {{ maxBuffer?: number, signal?: AbortSignal, timeoutMs?: number }} [options]
   */
  async runCommand(args, { maxBuffer = 10 * 1024 * 1024, signal, timeoutMs = DIVINE_TIMEOUT_MS } = {}) {
    return runTool(this.divineExe, args, { cwd: this.toolsDir, maxBuffer, signal, timeoutMs });
  }
}

async function isFile(p) {
  try {
    return (await fs.promises.stat(p)).isFile();
  } catch {
    return false; // missing/inaccessible: try the next source
  }
}

/**
 * @param {{ env?: NodeJS.ProcessEnv, toolManager?: object, toolsRoot?: string,
 *           isPackaged?: boolean, repoRoot?: string }} [options]
 *        `toolsRoot` (= <userData>/Tools/BG3) is used when no toolManager is given.
 * @returns {Promise<{ exe: string, source: 'env'|'tool'|'repo' }>}
 * @throws {AppError} TOOL_MISSING
 */
async function resolveDivineExe({ env = process.env, toolManager, toolsRoot, isPackaged = false, repoRoot = DEFAULT_REPO_ROOT } = {}) {
  const envDir = typeof env.ULTIMA_DIVINE_DIR === 'string' ? env.ULTIMA_DIVINE_DIR.trim() : '';
  if (envDir) {
    const exe = path.join(path.resolve(envDir), DIVINE.entry);
    if (await isFile(exe)) return { exe, source: 'env' };
    throw new AppError('TOOL_MISSING', `Divine.exe not found in ULTIMA_DIVINE_DIR (${envDir})`, { toolId: DIVINE.id, source: 'env' });
  }
  const manager = toolManager || (toolsRoot ? createToolManager({ toolsRoot }) : null);
  if (manager) {
    try {
      return { exe: await manager.resolve(DIVINE), source: 'tool' };
    } catch (err) {
      if (err.code !== 'TOOL_MISSING') throw err;
    }
  }
  if (!isPackaged) {
    const exe = path.join(repoRoot, 'tools', 'BG3', 'Divine', DIVINE.entry);
    if (await isFile(exe)) return { exe, source: 'repo' };
  }
  throw new AppError('TOOL_MISSING', `${DIVINE.name} is not installed`, { toolId: DIVINE.id });
}

const instances = new Map();

/**
 * A DivineCli (a DivineCliUtils) for the resolved Divine.exe, cached per path.
 * @param {Parameters<typeof resolveDivineExe>[0]} [options]
 * @returns {Promise<DivineCli>}
 */
async function getDivine(options) {
  const { exe } = await resolveDivineExe(options);
  if (!instances.has(exe)) instances.set(exe, new DivineCli(exe));
  return instances.get(exe);
}

module.exports = { getDivine, resolveDivineExe, DivineCli };
