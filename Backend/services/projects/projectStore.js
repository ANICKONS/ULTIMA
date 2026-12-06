// ─────────────────────────────────────────────────────────────────────────────
//  services/projects/projectStore.js — read project records (1.x format).
//
//  Records live in <userData>/workspace/<FOLDER>/<id>.json, written by the 1.x
//  projectManager (see manager/project_utils/normalizer.js on branch main).
//  This module only lists them as ProjectSummary; unreadable or invalid files
//  are skipped with a warning.
// ─────────────────────────────────────────────────────────────────────────────
const fs = require('node:fs');
const path = require('node:path');
const { readJson, resolveInside, safeSegment } = require('../../core/fsSafe');
const { isPlainObject } = require('../../core/ipc/validate');

// Mod-info fields stored next to the strings in `translations` (1.x META_KEYS).
const INFO_KEYS = new Set(['name', 'author', 'uuid', 'description']);
const LANG_RE = /^[a-z]{2}$/;

/**
 * @typedef {Object} ProjectSummary
 * @property {string} id
 * @property {string} gameId
 * @property {string} name
 * @property {string} sourceFile   file name of the original mod, without folders
 * @property {string} targetLanguage
 * @property {string} createdAt    ISO
 * @property {string} updatedAt    ISO
 * @property {{ total: number|null, translated: number }} stats
 */

/** Number of translated strings: non-empty string values, meta and mod-info keys excluded. */
function countTranslated(translations) {
  if (!isPlainObject(translations)) return 0;
  let count = 0;
  for (const [key, value] of Object.entries(translations)) {
    if (key.startsWith('_') || INFO_KEYS.has(key)) continue;
    if (typeof value === 'string' && value.trim() !== '') count += 1;
  }
  return count;
}

function toIso(value, fallbackMs) {
  const ms = typeof value === 'string' && Number.isNaN(Number(value)) ? Date.parse(value) : Number(value);
  return new Date(Number.isFinite(ms) && ms > 0 ? ms : fallbackMs).toISOString();
}

/** Total string count, only when the record stores one. */
function storedTotal(record) {
  const candidates = [record.stats?.total, record.totalStrings, record.stringCount];
  const total = candidates.find((v) => Number.isSafeInteger(v) && v >= 0);
  return total === undefined ? null : total;
}

/**
 * Map a 1.x record to a ProjectSummary, or null when it is not a valid record.
 * @param {unknown} record
 * @param {{ gameId: string, fileId: string, mtimeMs: number }} meta
 * @returns {ProjectSummary|null}
 */
function toSummary(record, { gameId, fileId, mtimeMs }) {
  if (!isPlainObject(record)) return null;
  const id = typeof record.id === 'string' ? record.id : fileId;
  try {
    safeSegment(id);
  } catch {
    return null; // id unusable as a file name: the record cannot be opened safely
  }
  if (id !== fileId) return null;
  const sourcePath = typeof record.pakPath === 'string' ? record.pakPath : '';
  const sourceFile = sourcePath ? path.win32.basename(sourcePath) : '';
  const name = typeof record.name === 'string' && record.name.trim()
    ? record.name.trim()
    : (path.win32.parse(sourceFile).name || 'Unknown Mod');
  const lang = typeof record.targetLanguage === 'string' ? record.targetLanguage.toLowerCase() : '';
  const createdAt = toIso(record.createdAt, mtimeMs);
  return {
    id,
    gameId,
    name,
    sourceFile,
    targetLanguage: LANG_RE.test(lang) ? lang : 'ru',
    createdAt,
    updatedAt: toIso(record.updatedAt ?? record.lastModified, mtimeMs),
    stats: { total: storedTotal(record), translated: countTranslated(record.translations) },
  };
}

/**
 * @param {{ paths: ReturnType<typeof import('../../core/paths').createPaths> }} options
 */
function createProjectStore({ paths }) {
  /**
   * List the projects of one game, newest first.
   * @param {{ id: string, folder: string }} game GameMeta
   * @returns {Promise<ProjectSummary[]>}
   */
  async function list(game) {
    const dir = paths.workspaceDir(game.folder);
    let entries;
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch (err) {
      if (err.code === 'ENOENT') return [];
      throw err;
    }
    const summaries = [];
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.json')) continue;
      const fileId = entry.name.slice(0, -'.json'.length);
      try {
        const file = resolveInside(dir, entry.name);
        const [record, stat] = await Promise.all([readJson(file, null), fs.promises.stat(file)]);
        const summary = toSummary(record, { gameId: game.id, fileId, mtimeMs: stat.mtimeMs });
        if (summary) summaries.push(summary);
        else console.warn(`[projects] skipped invalid record ${entry.name}`);
      } catch (err) {
        console.warn(`[projects] skipped unreadable record ${entry.name}: ${err.message}`);
      }
    }
    return summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  return { list };
}

module.exports = { createProjectStore, toSummary, countTranslated };
