// ─────────────────────────────────────────────────────────────────────────────
//  core/tools/toolManager.js — manifest → status / install / remove / resolve.
//
//  Layout under `toolsRoot` (= <userData>/Tools/<FOLDER>):
//    <toolId>/<version>/...         installed files
//    <toolId>/installed.json        { version, sha256, files, installedAt }
//    <toolId>/<version>.partial/    extraction in progress (renamed when done)
//    <toolId>/.download/            archive being downloaded (removed after)
// ─────────────────────────────────────────────────────────────────────────────
const fs = require('node:fs');
const { AppError } = require('../errors');
const { resolveInside, safeSegment, atomicWriteJson, readJson, renameWithRetry, removeBestEffort } = require('../fsSafe');
const { downloadFile } = require('../net/download');
const { extractZipSubtree } = require('../archive');
const { VERSION_PATTERN, assertToolManifest, entryOf, toToolStatus } = require('./manifest');

const RECORD_FILE = 'installed.json';
const DOWNLOAD_DIR = '.download';
// A running tool keeps its files locked on Windows.
const LOCKED_CODES = new Set(['EBUSY', 'EPERM', 'EACCES']);

function isValidRecord(record) {
  return Boolean(record) && typeof record === 'object'
    && typeof record.version === 'string' && VERSION_PATTERN.test(record.version)
    && typeof record.sha256 === 'string'
    && Array.isArray(record.files) && record.files.every((f) => typeof f === 'string');
}

async function isFile(p) {
  try {
    return (await fs.promises.stat(p)).isFile();
  } catch {
    return false; // missing/inaccessible file: reported as corrupt by the caller
  }
}

/**
 * @param {{ toolsRoot: string, download?: typeof downloadFile, downloadOptions?: object }} options
 *        `downloadOptions` is spread into every download call (tests use it for
 *        `allowInsecureLoopback`).
 */
function createToolManager({ toolsRoot, download = downloadFile, downloadOptions = {} }) {
  if (typeof toolsRoot !== 'string' || !toolsRoot) throw new AppError('INTERNAL', 'toolsRoot is required');
  const installing = new Set();

  function layout(manifest) {
    assertToolManifest(manifest);
    const toolDir = resolveInside(toolsRoot, safeSegment(manifest.id));
    const versionDir = (version) => resolveInside(toolDir, safeSegment(version, { pattern: VERSION_PATTERN }));
    return {
      toolDir,
      versionDir,
      recordFile: resolveInside(toolDir, RECORD_FILE),
      downloadDir: resolveInside(toolDir, DOWNLOAD_DIR),
    };
  }

  /** Inspect the disk: state, installed version and entry path. */
  async function inspect(manifest) {
    const dirs = layout(manifest);
    const record = await readJson(dirs.recordFile, null);
    if (record === null) return { state: 'missing', installedVersion: null, entryPath: null };
    if (!isValidRecord(record)) {
      return { state: 'corrupt', installedVersion: typeof record?.version === 'string' ? record.version : null, entryPath: null };
    }
    const corrupt = { state: 'corrupt', installedVersion: record.version, entryPath: null };
    const vdir = dirs.versionDir(record.version);
    const entryPath = resolveInside(vdir, ...entryOf(manifest).split(/[\\/]/));
    const files = record.files.map((f) => resolveInside(vdir, ...f.split('/')));
    const present = await Promise.all([entryPath, ...files].map(isFile));
    if (present.includes(false)) return corrupt;
    if (record.version !== manifest.version) return { state: 'update', installedVersion: record.version, entryPath };
    if (record.sha256 !== manifest.sha256) return corrupt;
    return { state: 'installed', installedVersion: record.version, entryPath };
  }

  /** @returns {Promise<import('./manifest').ToolStatus>} */
  async function status(manifest) {
    const snapshot = await inspect(manifest);
    const state = installing.has(manifest.id) ? 'installing' : snapshot.state;
    return toToolStatus(manifest, { state, installedVersion: snapshot.installedVersion });
  }

  /**
   * Absolute path of the tool's entry file (installed or older version).
   * @throws {AppError} TOOL_MISSING
   */
  async function resolve(manifest) {
    const snapshot = await inspect(manifest);
    if (snapshot.entryPath && (snapshot.state === 'installed' || snapshot.state === 'update')) return snapshot.entryPath;
    throw new AppError('TOOL_MISSING', `${manifest.name} is not installed`, { toolId: manifest.id, state: snapshot.state });
  }

  /** Best effort: the new version is already active; a locked old folder is retried on the next install. */
  async function removeOtherVersions(dirs, keepVersion) {
    const entries = await fs.promises.readdir(dirs.toolDir, { withFileTypes: true });
    await Promise.all(entries
      .filter((e) => e.isDirectory() && e.name !== keepVersion)
      .map((e) => removeBestEffort(resolveInside(dirs.toolDir, e.name))));
  }

  async function stage(manifest, dirs, partialDir, { signal, onProgress }) {
    const assetName = manifest.archive ? `${manifest.version}.zip` : manifest.fileName;
    const downloaded = resolveInside(dirs.downloadDir, assetName);
    await download({
      ...downloadOptions,
      urls: manifest.sources,
      dest: downloaded,
      sha256: manifest.sha256,
      sizeBytes: manifest.sizeBytes,
      signal,
      onProgress,
    });
    if (signal?.aborted) throw new AppError('ABORTED', 'Installation cancelled');
    if (!manifest.archive) {
      await fs.promises.mkdir(partialDir, { recursive: true });
      await fs.promises.copyFile(downloaded, resolveInside(partialDir, manifest.fileName));
      return [manifest.fileName];
    }
    onProgress?.({ phase: 'extract', received: 0, total: 0 });
    return extractZipSubtree(downloaded, manifest.archive.subdir, partialDir, {
      signal,
      onProgress: (done, total) => onProgress?.({ phase: 'extract', received: done, total }),
    });
  }

  /**
   * Download, verify, extract and activate `manifest.version`.
   * @param {object} manifest
   * @param {{ signal?: AbortSignal, onProgress?: (p: { phase: string, received: number, total: number }) => void }} [options]
   * @returns {Promise<import('./manifest').ToolStatus>}
   */
  async function install(manifest, { signal, onProgress } = {}) {
    const dirs = layout(manifest);
    if (installing.has(manifest.id)) throw new AppError('BUSY', `${manifest.name} is already being installed`, { toolId: manifest.id });
    installing.add(manifest.id);
    const versionDir = dirs.versionDir(manifest.version);
    const partialDir = resolveInside(dirs.toolDir, `${manifest.version}.partial`);
    try {
      await fs.promises.rm(partialDir, { recursive: true, force: true });
      const files = await stage(manifest, dirs, partialDir, { signal, onProgress });
      if (!files.includes(entryOf(manifest).replace(/\\/g, '/'))) {
        throw new AppError('INTERNAL', `${entryOf(manifest)} not found in the ${manifest.name} package`, { toolId: manifest.id });
      }
      if (signal?.aborted) throw new AppError('ABORTED', 'Installation cancelled');
      onProgress?.({ phase: 'install', received: 0, total: 1 });
      await fs.promises.rm(versionDir, { recursive: true, force: true });
      await renameWithRetry(partialDir, versionDir);
      await atomicWriteJson(dirs.recordFile, {
        version: manifest.version,
        sha256: manifest.sha256,
        files,
        installedAt: new Date().toISOString(),
      });
      await removeOtherVersions(dirs, manifest.version);
      onProgress?.({ phase: 'install', received: 1, total: 1 });
    } finally {
      await removeBestEffort(partialDir);
      await removeBestEffort(dirs.downloadDir);
      installing.delete(manifest.id);
    }
    return status(manifest);
  }

  /** Delete every installed version of the tool. */
  async function remove(manifest) {
    const dirs = layout(manifest);
    if (installing.has(manifest.id)) throw new AppError('BUSY', `${manifest.name} is being installed`, { toolId: manifest.id });
    try {
      await fs.promises.rm(dirs.toolDir, { recursive: true, force: true });
    } catch (err) {
      if (LOCKED_CODES.has(err.code)) {
        throw new AppError('BUSY', `${manifest.name} files are in use`, { toolId: manifest.id, reason: 'file-locked' });
      }
      throw err;
    }
    return status(manifest);
  }

  return { status, install, remove, resolve };
}

module.exports = { createToolManager };
