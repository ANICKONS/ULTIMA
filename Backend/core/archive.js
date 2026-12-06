// ─────────────────────────────────────────────────────────────────────────────
//  core/archive.js — extract a sub-folder of a zip archive.
//
//  Only entries under `prefix` are written; every target path goes through
//  resolveInside(), so a crafted entry name ("../x", "C:\x") aborts the
//  extraction instead of writing outside `destDir`.
// ─────────────────────────────────────────────────────────────────────────────
const fs = require('node:fs');
const path = require('node:path');
const AdmZip = require('adm-zip');
const { AppError } = require('./errors');
const { resolveInside } = require('./fsSafe');

/** Normalise an entry name / prefix to forward slashes. */
function normalizeName(name) {
  return String(name).replace(/\\/g, '/');
}

/**
 * Extract the files of `zipFile` that live under `prefix` into `destDir`,
 * with `prefix` stripped. `prefix` '' extracts the whole archive.
 * @param {string} zipFile
 * @param {string} prefix e.g. 'Packed/Tools/'
 * @param {string} destDir
 * @param {{ signal?: AbortSignal, onProgress?: (done: number, total: number) => void }} [options]
 * @returns {Promise<string[]>} extracted files, relative to destDir, '/'-separated, sorted
 */
async function extractZipSubtree(zipFile, prefix, destDir, { signal, onProgress } = {}) {
  const normalizedPrefix = normalizeName(prefix || '').replace(/^\/+/, '');
  const base = normalizedPrefix && !normalizedPrefix.endsWith('/') ? `${normalizedPrefix}/` : normalizedPrefix;
  const zip = new AdmZip(zipFile);
  const selected = zip.getEntries().filter((entry) => {
    const name = normalizeName(entry.entryName);
    return !entry.isDirectory && name.startsWith(base) && name.length > base.length;
  });
  // Validate every target before writing anything.
  const planned = selected.map((entry) => {
    const rel = normalizeName(entry.entryName).slice(base.length);
    return { entry, rel, target: resolveInside(destDir, ...rel.split('/')) };
  });
  await fs.promises.mkdir(destDir, { recursive: true });
  let done = 0;
  for (const { entry, target } of planned) {
    if (signal?.aborted) throw new AppError('ABORTED', 'Extraction cancelled');
    await fs.promises.mkdir(path.dirname(target), { recursive: true });
    await fs.promises.writeFile(target, entry.getData());
    done += 1;
    onProgress?.(done, planned.length);
  }
  return planned.map((p) => p.rel).sort();
}

module.exports = { extractZipSubtree };
