// ─────────────────────────────────────────────────────────────────────────────
//  core/tools/manifest.js — tool manifest shape, validation and ToolStatus.
//
//  Manifest (review §3.2, foundation §3):
//    { id, name, kind: 'tool', required, version, description?,
//      sources: string[], sha256, sizeBytes,
//      archive: { type: 'zip', subdir } | null,
//      entry (archive) | fileName (single file),
//      requires?: [{ runtime: 'dotnet', framework, major }] }
// ─────────────────────────────────────────────────────────────────────────────
const { AppError } = require('../errors');

const ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;
const VERSION_PATTERN = /^[0-9A-Za-z][0-9A-Za-z._+-]{0,39}$/;
const SHA256_PATTERN = /^[0-9a-f]{64}$/;
const FILE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._ -]{0,119}$/;

/**
 * @typedef {Object} ToolStatus
 * @property {string} id
 * @property {string} name
 * @property {'tool'|'runtime'} kind
 * @property {boolean} required
 * @property {string} version
 * @property {string|null} installedVersion
 * @property {'installed'|'missing'|'update'|'corrupt'|'installing'} state
 * @property {number|null} sizeBytes
 * @property {string} description
 */

function invalid(manifest, reason) {
  return new AppError('INTERNAL', `Invalid tool manifest ${manifest?.id ?? '?'}: ${reason}`);
}

/** Relative path (inside the version folder) of the file that must exist. */
function entryOf(manifest) {
  return manifest.archive ? manifest.entry : manifest.fileName;
}

/**
 * Throw when a downloadable-tool manifest is malformed (programmer error).
 * @param {object} manifest
 */
function assertToolManifest(manifest) {
  if (!manifest || typeof manifest !== 'object') throw invalid(manifest, 'not an object');
  if (!ID_PATTERN.test(manifest.id ?? '')) throw invalid(manifest, 'id');
  if (typeof manifest.name !== 'string' || !manifest.name) throw invalid(manifest, 'name');
  if (!VERSION_PATTERN.test(manifest.version ?? '')) throw invalid(manifest, 'version');
  if (!SHA256_PATTERN.test(manifest.sha256 ?? '')) throw invalid(manifest, 'sha256');
  if (!Number.isSafeInteger(manifest.sizeBytes) || manifest.sizeBytes <= 0) throw invalid(manifest, 'sizeBytes');
  // The https-only rule is enforced on every hop by core/net/download.js.
  const sources = manifest.sources;
  if (!Array.isArray(sources) || !sources.length || sources.some((s) => typeof s !== 'string' || !URL.canParse(s))) {
    throw invalid(manifest, 'sources must be URLs');
  }
  if (manifest.archive) {
    if (manifest.archive.type !== 'zip' || typeof manifest.archive.subdir !== 'string') throw invalid(manifest, 'archive');
    const entry = manifest.entry;
    if (typeof entry !== 'string' || !entry || entry.split(/[\\/]/).some((s) => !FILE_PATTERN.test(s))) {
      throw invalid(manifest, 'entry');
    }
  } else if (!FILE_PATTERN.test(manifest.fileName ?? '')) {
    throw invalid(manifest, 'fileName');
  }
}

/**
 * Build the renderer-facing ToolStatus.
 * @param {object} manifest
 * @param {{ state: ToolStatus['state'], installedVersion: string|null }} snapshot
 * @returns {ToolStatus}
 */
function toToolStatus(manifest, { state, installedVersion }) {
  return {
    id: manifest.id,
    name: manifest.name,
    kind: manifest.kind === 'runtime' ? 'runtime' : 'tool',
    required: manifest.required !== false,
    version: manifest.version,
    installedVersion: installedVersion ?? null,
    state,
    sizeBytes: Number.isSafeInteger(manifest.sizeBytes) ? manifest.sizeBytes : null,
    description: typeof manifest.description === 'string' ? manifest.description : '',
  };
}

/** Recursively freeze a manifest literal. */
function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

module.exports = { VERSION_PATTERN, assertToolManifest, entryOf, toToolStatus, deepFreeze };
