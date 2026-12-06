// ─────────────────────────────────────────────────────────────────────────────
//  games/registry.js — single source of GameMeta, built from the game modules.
//
//  Replaces games/gameRegistry.js for ULTIMA 2.0 code (the old file stays for
//  the unported 1.x modules). Adding a game = one entry in MODULES.
// ─────────────────────────────────────────────────────────────────────────────
const { assertGameModule } = require('./contract');
const { AppError } = require('../core/errors');

const MODULES = [require('./bg3'), require('./mysummercar')].map(assertGameModule);

(function assertUnique() {
  for (const key of ['id', 'folder']) {
    const values = MODULES.map((m) => m.meta[key].toLowerCase());
    if (new Set(values).size !== values.length) throw new AppError('INTERNAL', `Duplicate game ${key}`);
  }
}());

const BY_ID = new Map(MODULES.map((m) => [m.meta.id, m]));

/** @param {import('./contract').GameMeta} meta */
function copyMeta(meta) {
  return { ...meta, fileTypes: [...meta.fileTypes], features: { ...meta.features } };
}

/** @returns {import('./contract').GameMeta[]} */
function listGames() {
  return MODULES.map((m) => copyMeta(m.meta));
}

/** @param {unknown} id @returns {boolean} */
function isGameId(id) {
  return typeof id === 'string' && BY_ID.has(id);
}

/** @param {string} id @returns {import('./contract').GameModule|null} */
function getGame(id) {
  return BY_ID.get(id) || null;
}

/** @param {string} id @returns {import('./contract').GameMeta} @throws {AppError} NOT_FOUND */
function getMeta(id) {
  const mod = getGame(id);
  if (!mod) throw new AppError('NOT_FOUND', `Unknown game ${id}`, { gameId: id });
  return copyMeta(mod.meta);
}

module.exports = { listGames, isGameId, getGame, getMeta };
