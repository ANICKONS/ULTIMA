// ─────────────────────────────────────────────────────────────────────────────
//  services/integration/gamePath.js — remembered game folder of one game.
//
//  Status never runs detection (review T5): Steam is searched only on an
//  explicit detect() call; the result is persisted with source 'detected'.
//  A user-picked folder is persisted with source 'saved'.
// ─────────────────────────────────────────────────────────────────────────────
const path = require('node:path');
const { AppError } = require('../../core/errors');

/**
 * @param {{ store: ReturnType<typeof import('./integrationStore').createIntegrationStore>,
 *           validate: (dir: string) => Promise<boolean>,
 *           detect: () => Promise<string|null> }} options
 */
function createGamePath({ store, validate, detect }) {
  /** @returns {Promise<{ path: string|null, source: 'saved'|'detected'|null, valid: boolean }>} */
  async function snapshot() {
    const record = await store.read();
    const dir = typeof record.gamePath === 'string' && record.gamePath ? record.gamePath : null;
    if (!dir) return { path: null, source: null, valid: false };
    return {
      path: dir,
      source: record.gamePathSource === 'detected' ? 'detected' : 'saved',
      valid: await validate(dir),
    };
  }

  /** The remembered folder when it is still a valid install, else null. */
  async function validPath() {
    const snap = await snapshot();
    return snap.valid ? snap.path : null;
  }

  /** Search Steam; remember the folder when found. @returns {Promise<string|null>} */
  async function runDetect() {
    const found = await detect();
    if (found) await store.patch({ gamePath: found, gamePathSource: 'detected' });
    return found;
  }

  /**
   * Remember a user-picked folder.
   * @param {string} dir
   * @throws {AppError} GAME_PATH_INVALID
   */
  async function set(dir) {
    const resolved = typeof dir === 'string' && path.isAbsolute(dir) ? path.resolve(dir) : null;
    if (!resolved || !(await validate(resolved))) {
      throw new AppError('GAME_PATH_INVALID', 'The selected folder is not a game installation', { path: String(dir) });
    }
    await store.patch({ gamePath: resolved, gamePathSource: 'saved' });
  }

  async function clear() {
    await store.patch({ gamePath: null, gamePathSource: null });
  }

  return { snapshot, validPath, detect: runDetect, set, clear };
}

module.exports = { createGamePath };
