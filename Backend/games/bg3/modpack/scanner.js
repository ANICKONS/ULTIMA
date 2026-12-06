// ─────────────────────────────────────────────────────────────────────────────
//  scanner.js — read the text of every enabled mod pak in a MO2 profile.
//
//  For each pak only localization files, meta.lsx and MCM blueprints are
//  extracted (to a temp folder that is deleted right away). The parsed result
//  is cached per pak, keyed by path + size + mtime, so a rescan after a modpack
//  update only touches paks that changed. Source paks are never modified.
// ─────────────────────────────────────────────────────────────────────────────

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { parseLocaXml } = require('./locaXml');
const { parseMetaLsx } = require('./metaLsx');

// v2: per-file tables (translations must mirror each source file).
const CACHE_VERSION = 2;
const EXTRACT_REGEX = '(Localization/|/meta\\.lsx$|MCM_blueprint\\.json$)';
const LOCA_PATH_RE = /(?:^|\/)Localization\/([^/]+)\/.+\.(?:loca|xml)$/i;

function pakKey(pak) {
  return crypto.createHash('sha1').update(`${CACHE_VERSION}|${pak.path.toLowerCase()}|${pak.size}|${pak.mtimeMs}`).digest('hex');
}

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

/**
 * Scan one pak. Returns a plain object safe to JSON-cache.
 * strings: { <languageLower>: { <handle>: text } }
 */
async function scanPak(divine, pak, tmpRoot) {
  const entries = await divine.listPackage(pak.path);
  const locaPaths = entries.map((e) => e.path).filter((p) => LOCA_PATH_RE.test(p));
  const metaPaths = entries.map((e) => e.path).filter((p) => /^Mods\/[^/]+\/meta\.lsx$/i.test(p));
  const mcmPaths = entries.map((e) => e.path).filter((p) => /MCM_blueprint\.json$/i.test(p));

  const result = {
    pak: pak.path,
    size: pak.size,
    mtimeMs: pak.mtimeMs,
    fileCount: entries.length,
    locaPaths,
    metaPaths,
    mcmPaths,
    meta: null,
    strings: {},
    versions: {},
    files: [],
    mcm: [],
    errors: [],
  };
  if (!locaPaths.length && !metaPaths.length && !mcmPaths.length) return result;

  const tmp = fs.mkdtempSync(path.join(tmpRoot, 'pak-'));
  try {
    await divine.extractPackageFiltered(pak.path, tmp, EXTRACT_REGEX);
    for (const file of walk(tmp)) {
      const rel = path.relative(tmp, file).split(path.sep).join('/');
      try {
        if (/^Mods\/[^/]+\/meta\.lsx$/i.test(rel)) {
          if (!result.meta) result.meta = parseMetaLsx(fs.readFileSync(file, 'utf8'));
          continue;
        }
        if (/MCM_blueprint\.json$/i.test(rel)) {
          result.mcm.push({ path: rel, json: fs.readFileSync(file, 'utf8') });
          continue;
        }
        const m = LOCA_PATH_RE.exec(rel);
        if (!m) continue;
        const lang = m[1].toLowerCase();
        let xmlText;
        if (/\.loca$/i.test(rel)) {
          const xmlPath = `${file}.xml`;
          await divine.convertLocaToXml(file, xmlPath);
          xmlText = fs.readFileSync(xmlPath, 'utf8');
        } else {
          xmlText = fs.readFileSync(file, 'utf8');
        }
        const bucket = (result.strings[lang] = result.strings[lang] || {});
        const versions = (result.versions[lang] = result.versions[lang] || {});
        const entries = parseLocaXml(xmlText);
        for (const e of entries) {
          bucket[e.uid] = e.text;
          // Keep the entry version: translations reuse it so an overriding
          // string carries the same version the mod author shipped.
          if (e.version && e.version !== '1') versions[e.uid] = e.version;
        }
        // Per-file table, in file order: [handle, text, version].
        result.files.push({ path: rel, lang, entries: entries.map((e) => [e.uid, e.text, e.version || '1']) });
      } catch (err) {
        result.errors.push(`${rel}: ${String(err.message || err).split('\n')[0]}`);
      }
    }
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }
  }
  return result;
}

async function mapLimit(items, limit, fn) {
  let next = 0;
  const workers = Array.from({ length: Math.max(1, limit) }, async () => {
    while (next < items.length) {
      const i = next++;
      await fn(items[i], i);
    }
  });
  await Promise.all(workers);
}

/**
 * Scan all paks of the profile's enabled mods.
 * @param {object} opts
 * @param {import('../manager/bg3_utils/divineCliUtils')} opts.divine
 * @param {Array<{ name, priority, paks }>} opts.mods     from mo2.readProfile
 * @param {string} opts.cacheDir
 * @param {number} [opts.concurrency=4]
 * @param {(p: { done: number, total: number, pak: string }) => void} [opts.onProgress]
 * @param {AbortSignal} [opts.signal]
 * @returns {Promise<Array<object>>} one record per pak, with `mod` and `priority` added
 */
async function scanMods({ divine, mods, cacheDir, concurrency = 4, onProgress, signal }) {
  const pakCache = path.join(cacheDir, 'paks');
  fs.mkdirSync(pakCache, { recursive: true });
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ultima-modpack-'));
  const jobs = [];
  for (const mod of mods) for (const pak of mod.paks) jobs.push({ mod, pak });

  const results = new Array(jobs.length);
  let done = 0;
  try {
    await mapLimit(jobs, concurrency, async ({ mod, pak }, i) => {
      if (signal?.aborted) throw new Error('ABORTED');
      const cacheFile = path.join(pakCache, `${pakKey(pak)}.json`);
      let rec = null;
      if (fs.existsSync(cacheFile)) {
        try { rec = JSON.parse(fs.readFileSync(cacheFile, 'utf8')); } catch { rec = null; }
      }
      if (!rec) {
        try {
          rec = await scanPak(divine, pak, tmpRoot);
        } catch (err) {
          rec = { pak: pak.path, size: pak.size, mtimeMs: pak.mtimeMs, fileCount: 0, locaPaths: [], metaPaths: [], mcmPaths: [], meta: null, strings: {}, versions: {}, files: [], mcm: [], errors: [String(err.message || err).split('\n')[0]] };
        }
        if (!rec.errors.length) fs.writeFileSync(cacheFile, JSON.stringify(rec), 'utf8');
      }
      results[i] = { ...rec, mod: mod.name, priority: mod.priority };
      done++;
      onProgress?.({ done, total: jobs.length, pak: path.basename(pak.path) });
    });
  } finally {
    try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch { /* ignore */ }
  }
  return results;
}

module.exports = { scanMods, scanPak, LOCA_PATH_RE };
