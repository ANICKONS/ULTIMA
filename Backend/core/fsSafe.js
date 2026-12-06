// ─────────────────────────────────────────────────────────────────────────────
//  core/fsSafe.js — path containment and atomic JSON persistence.
//
//  Every path that includes a value from outside the main process (IPC payload,
//  record on disk, archive entry) is built with resolveInside(), which refuses
//  anything that would land outside the given root.
// ─────────────────────────────────────────────────────────────────────────────
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { AppError } = require('./errors');

const DEFAULT_SEGMENT_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Windows device names are not usable as file names even with an extension.
const RESERVED_WIN_NAMES = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;
// Transient Windows errors when antivirus/indexer briefly holds a fresh file.
const RETRYABLE_RENAME_CODES = new Set(['EPERM', 'EACCES', 'EBUSY']);

/**
 * Resolve `segments` against `root` and guarantee the result stays strictly
 * inside `root`. `..`, absolute segments, other drive letters and UNC paths
 * are rejected. A result equal to `root` itself is rejected too when segments
 * are given (so a bad segment can never turn a delete into "delete the root").
 * @param {string} root
 * @param {...string} segments
 * @returns {string} absolute path
 */
function resolveInside(root, ...segments) {
  if (typeof root !== 'string' || !root || root.includes('\0')) {
    throw new AppError('VALIDATION', 'Invalid root path');
  }
  const base = path.resolve(root);
  if (segments.length === 0) return base;
  for (const segment of segments) {
    if (typeof segment !== 'string' || segment.includes('\0')) {
      throw new AppError('VALIDATION', 'Invalid path segment', { segment: String(segment) });
    }
  }
  const target = path.resolve(base, ...segments);
  const rel = path.relative(base, target);
  const escapes = rel === '' || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel);
  if (escapes) {
    throw new AppError('VALIDATION', 'Path escapes its root', { root: base, segments });
  }
  return target;
}

/**
 * Validate a single file-name segment (id, folder, version, ...).
 * @param {unknown} value
 * @param {{ pattern?: RegExp }} [options]
 * @returns {string} the value, unchanged
 */
function safeSegment(value, { pattern = DEFAULT_SEGMENT_PATTERN } = {}) {
  const ok = typeof value === 'string'
    && value !== '.' && value !== '..'
    && pattern.test(value)
    && !RESERVED_WIN_NAMES.test(value);
  if (!ok) throw new AppError('VALIDATION', 'Invalid name', { value: String(value).slice(0, 120) });
  return value;
}

/** @param {unknown} value @returns {boolean} */
function isUuid(value) {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * fs.rename with a short retry on transient Windows locks.
 * @param {string} from
 * @param {string} to
 */
async function renameWithRetry(from, to, attempts = 5) {
  for (let i = 1; ; i += 1) {
    try {
      await fs.promises.rename(from, to);
      return;
    } catch (err) {
      if (i >= attempts || !RETRYABLE_RENAME_CODES.has(err.code)) throw err;
      await sleep(50 * i);
    }
  }
}

/**
 * Write JSON atomically: temp file in the same folder, fsync, rename over.
 * @param {string} file
 * @param {unknown} data
 */
async function atomicWriteJson(file, data) {
  const dir = path.dirname(file);
  await fs.promises.mkdir(dir, { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    const handle = await fs.promises.open(tmp, 'w');
    try {
      await handle.writeFile(`${JSON.stringify(data, null, 2)}\n`, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    await renameWithRetry(tmp, file);
  } catch (err) {
    await removeBestEffort(tmp);
    throw err;
  }
}

/**
 * Read and parse a JSON file. A missing file yields `fallback`; a file that is
 * not valid JSON also yields `fallback` (logged), since every caller treats a
 * corrupt record like an absent one. Other I/O errors propagate.
 * @template T
 * @param {string} file
 * @param {T} fallback
 * @returns {Promise<any|T>}
 */
async function readJson(file, fallback) {
  let text;
  try {
    text = await fs.promises.readFile(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    throw err;
  }
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (err) {
    console.warn(`[fsSafe] ignoring unparsable JSON ${file}: ${err.message}`);
    return fallback;
  }
}

/**
 * Remove a file or folder in a cleanup path. A failure is logged, not thrown:
 * the outcome of the operation being cleaned up matters more than leftovers.
 * @param {string} target
 */
async function removeBestEffort(target) {
  try {
    await fs.promises.rm(target, { recursive: true, force: true });
  } catch (err) {
    console.warn(`[fsSafe] could not remove ${target}: ${err.message}`);
  }
}

/** @param {string} p @returns {Promise<boolean>} */
async function pathExists(p) {
  try {
    await fs.promises.access(p);
    return true;
  } catch {
    return false; // access() only fails when the path is unreachable: that is the answer
  }
}

module.exports = {
  DEFAULT_SEGMENT_PATTERN,
  resolveInside,
  safeSegment,
  isUuid,
  atomicWriteJson,
  readJson,
  renameWithRetry,
  removeBestEffort,
  pathExists,
};
