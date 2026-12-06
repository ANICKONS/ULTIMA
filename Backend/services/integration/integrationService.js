// ─────────────────────────────────────────────────────────────────────────────
//  services/integration/integrationService.js — game-agnostic router for the
//  integration:* and tools:* channels.
//
//  Integrations are created lazily, one per game. Tool installs are tracked
//  per gameId/toolId: a second install is BUSY, tools:cancel aborts the
//  running one, progress is emitted as `tools:progress`.
// ─────────────────────────────────────────────────────────────────────────────
const { AppError } = require('../../core/errors');
const { assertGameIntegration } = require('../../games/contract');

/**
 * @param {{ registry: typeof import('../../games/registry'),
 *           ctx: Omit<import('../../games/contract').IntegrationContext, 'meta'>,
 *           emit: (event: string, payload: object) => void }} options
 */
function createIntegrationService({ registry, ctx, emit }) {
  const integrations = new Map();
  const operations = new Map();

  /** @returns {import('../../games/contract').GameIntegration} */
  function integrationFor(gameId) {
    if (!integrations.has(gameId)) {
      const mod = registry.getGame(gameId);
      if (!mod) throw new AppError('NOT_FOUND', `Unknown game ${gameId}`, { gameId });
      integrations.set(gameId, assertGameIntegration(mod.createIntegration({ ...ctx, meta: mod.meta }), mod.meta));
    }
    return integrations.get(gameId);
  }

  const opKey = (gameId, toolId) => `${gameId}/${toolId}`;

  /**
   * Install (or update/repair) a tool, emitting tools:progress.
   * @returns {Promise<import('../../core/tools/manifest').ToolStatus>}
   */
  async function installTool(gameId, toolId) {
    const integration = integrationFor(gameId);
    const key = opKey(gameId, toolId);
    if (operations.has(key)) throw new AppError('BUSY', `${toolId} is already being installed`, { gameId, toolId });
    const controller = new AbortController();
    operations.set(key, controller);
    try {
      return await integration.installTool(toolId, {
        signal: controller.signal,
        onProgress: ({ phase, received, total }) => emit('tools:progress', { gameId, toolId, phase, received, total }),
      });
    } finally {
      operations.delete(key);
    }
  }

  /** Abort a running install; no-op when nothing runs. */
  function cancelTool(gameId, toolId) {
    integrationFor(gameId);
    operations.get(opKey(gameId, toolId))?.abort();
    return null;
  }

  function supportsModOrganizer(gameId) {
    return typeof integrationFor(gameId).setModOrganizer === 'function';
  }

  return {
    integrationFor,
    status: (gameId) => integrationFor(gameId).status(),
    detectGamePath: (gameId) => integrationFor(gameId).detectGamePath(),
    setGamePath: (gameId, dir) => integrationFor(gameId).setGamePath(dir),
    clearGamePath: (gameId) => integrationFor(gameId).clearGamePath(),
    supportsModOrganizer,
    setModOrganizer(gameId, dir) {
      if (!supportsModOrganizer(gameId)) throw new AppError('UNSUPPORTED', 'This game has no Mod Organizer integration', { gameId });
      return integrationFor(gameId).setModOrganizer(dir);
    },
    installTool,
    cancelTool,
    removeTool: (gameId, toolId) => integrationFor(gameId).removeTool(toolId),
  };
}

module.exports = { createIntegrationService };
