// ─────────────────────────────────────────────────────────────────────────────
//  games/bg3 — Baldur's Gate 3 game module (ULTIMA 2.0 contract, games/contract.js).
//
//  The 1.x project pipeline (ingest / loadProject / pack, IPC handlers) is in
//  legacyModule.js until it is ported onto this module.
// ─────────────────────────────────────────────────────────────────────────────
const { TOOLS } = require('./toolConfig');
const { createIntegration } = require('./integration');

/** @type {import('../contract').GameMeta} */
const meta = Object.freeze({
  id: 'bg3',
  name: "Baldur's Gate 3",
  shortName: 'BG3',
  folder: 'BG3',
  fileTypes: Object.freeze(['.pak', '.zip', '.rar']),
  features: Object.freeze({ modpack: true }),
});

module.exports = { meta, tools: TOOLS, createIntegration };
