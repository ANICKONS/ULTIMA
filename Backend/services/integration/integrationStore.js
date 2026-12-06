// ─────────────────────────────────────────────────────────────────────────────
//  services/integration/integrationStore.js — <userData>/games/<FOLDER>/integration.json
//
//  A small JSON record per game ({ gamePath, gamePathSource, ...game extras }).
//  `legacyFile` (1.x Tools/<FOLDER>/integration.json) is read only while the
//  new file does not exist yet; the first write creates the new file.
// ─────────────────────────────────────────────────────────────────────────────
const { atomicWriteJson, readJson } = require('../../core/fsSafe');
const { isPlainObject } = require('../../core/ipc/validate');

/**
 * @param {{ file: string, legacyFile?: string }} options
 */
function createIntegrationStore({ file, legacyFile }) {
  let cache = null;
  let writes = Promise.resolve();

  async function readLegacy() {
    if (!legacyFile) return {};
    const old = await readJson(legacyFile, null);
    return isPlainObject(old) && typeof old.gamePath === 'string' && old.gamePath
      ? { gamePath: old.gamePath, gamePathSource: 'saved' }
      : {};
  }

  /** @returns {Promise<Record<string, any>>} */
  async function read() {
    if (cache) return cache;
    const stored = await readJson(file, null);
    cache = isPlainObject(stored) ? stored : await readLegacy();
    return cache;
  }

  /**
   * Shallow-merge `partial` into the record and persist it.
   * @param {Record<string, any>} partial
   */
  function patch(partial) {
    const run = async () => {
      const next = { ...(await read()), ...partial };
      await atomicWriteJson(file, next);
      cache = next;
      return next;
    };
    const result = writes.then(run, run);
    writes = result.catch(() => {}); // keep the queue alive; the caller still receives the rejection
    return result;
  }

  return { read, patch };
}

module.exports = { createIntegrationStore };
