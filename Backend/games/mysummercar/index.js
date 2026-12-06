// ─────────────────────────────────────────────────────────────────────────────
//  games/mysummercar — My Summer Car game module (ULTIMA 2.0 contract, games/contract.js).
//
//  The 1.x project pipeline (ingest / loadProject / pack) is in legacyModule.js
//  until it is ported onto this module.
// ─────────────────────────────────────────────────────────────────────────────
const { TOOLS } = require('./toolConfig');
const { createIntegration } = require('./integration');

/** @type {import('../contract').GameMeta} */
const meta = Object.freeze({
  id: 'mysummercar',
  name: 'My Summer Car',
  shortName: 'MSC',
  folder: 'MSC',
  fileTypes: Object.freeze(['.dll', '.zip', '.rar']),
  features: Object.freeze({ modpack: false }),
});

module.exports = { meta, tools: TOOLS, createIntegration };
