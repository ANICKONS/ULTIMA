// ─────────────────────────────────────────────────────────────────────────────
//  services/integration/toolSet.js — the tools of one game behind one API.
//
//  Downloadable tools (kind 'tool') go through the core tool manager; runtimes
//  (kind 'runtime', currently .NET) through core/tools/runtimes/dotnet.js.
// ─────────────────────────────────────────────────────────────────────────────
const { AppError } = require('../../core/errors');

/**
 * @param {{ manifests: object[],
 *           toolManager: ReturnType<typeof import('../../core/tools/toolManager').createToolManager>,
 *           dotnet: typeof import('../../core/tools/runtimes/dotnet') }} options
 */
function createToolSet({ manifests, toolManager, dotnet }) {
  function get(toolId) {
    const manifest = manifests.find((m) => m.id === toolId);
    if (!manifest) throw new AppError('NOT_FOUND', `Unknown tool ${toolId}`, { toolId });
    return manifest;
  }

  const isRuntime = (m) => m.kind === 'runtime';

  /** @returns {Promise<import('../../core/tools/manifest').ToolStatus>} */
  function status(toolId) {
    const m = get(toolId);
    return isRuntime(m) ? dotnet.checkDotnet(m) : toolManager.status(m);
  }

  /** @returns {Promise<import('../../core/tools/manifest').ToolStatus[]>} */
  function statuses() {
    return Promise.all(manifests.map((m) => status(m.id)));
  }

  /**
   * @param {string} toolId
   * @param {{ signal?: AbortSignal, onProgress?: (p: object) => void }} [options]
   */
  async function install(toolId, { signal, onProgress } = {}) {
    const m = get(toolId);
    if (!isRuntime(m)) return toolManager.install(m, { signal, onProgress });
    // winget reports no progress we could parse: signal the phase only.
    onProgress?.({ phase: 'install', received: 0, total: 0 });
    return dotnet.installDotnet(m.major, { signal, spec: m });
  }

  async function remove(toolId) {
    const m = get(toolId);
    if (isRuntime(m)) throw new AppError('UNSUPPORTED', 'System runtimes are not removed by ULTIMA', { toolId });
    return toolManager.remove(m);
  }

  /** Absolute entry path of a downloadable tool. @throws {AppError} TOOL_MISSING */
  function resolve(toolId) {
    return toolManager.resolve(get(toolId));
  }

  return { get, status, statuses, install, remove, resolve };
}

/** All required tools present (an older installed version still counts). */
function requiredToolsReady(toolStatuses) {
  return toolStatuses.filter((t) => t.required).every((t) => t.state === 'installed' || t.state === 'update');
}

module.exports = { createToolSet, requiredToolsReady };
