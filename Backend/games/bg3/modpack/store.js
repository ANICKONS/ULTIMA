// ─────────────────────────────────────────────────────────────────────────────
//  store.js — on-disk state of one modpack translation project.
//
//    <dir>/project.json    settings (instance, profile, pack identity, build №)
//    <dir>/units.json      strings found by the last scan (rewritten on scan)
//    <dir>/index.json      paths / folders / UUIDs of every scanned pak, used to
//                          check the output pak for collisions
//    <dir>/sources.json    every English localization file with its own table;
//                          the pack mirrors each of them (see localizationLayout.js)
//    <dir>/journal.jsonl   append-only translations, one JSON object per line
//    <dir>/cache/          per-pak scan cache and vanilla localization
//
//  A translation belongs to a handle *and* to the hash of its English source:
//  when a modpack update changes the English text, the old translation no
//  longer matches and the string goes back to the queue. Appending instead of
//  rewriting keeps long runs crash-safe and makes saving cheap.
// ─────────────────────────────────────────────────────────────────────────────

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function sourceHash(text) {
  return crypto.createHash('sha1').update(String(text)).digest('hex').slice(0, 16);
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

function writeJsonAtomic(file, data) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data), 'utf8');
  fs.renameSync(tmp, file);
}

class ModpackStore {
  constructor(dir) {
    this.dir = dir;
    this.cacheDir = path.join(dir, 'cache');
    this.files = {
      project: path.join(dir, 'project.json'),
      units: path.join(dir, 'units.json'),
      index: path.join(dir, 'index.json'),
      sources: path.join(dir, 'sources.json'),
      journal: path.join(dir, 'journal.jsonl'),
    };
    fs.mkdirSync(this.cacheDir, { recursive: true });
    this._journal = null;
  }

  exists() { return fs.existsSync(this.files.project); }

  loadProject() { return readJson(this.files.project, null); }

  saveProject(project) {
    const data = { ...project, updatedAt: new Date().toISOString() };
    fs.writeFileSync(this.files.project, JSON.stringify(data, null, 2), 'utf8');
    return data;
  }

  /** @returns {{ scannedAt, mods: Array, units: Array<{u,s,h,m,v,r,ver}> } | null} */
  loadUnits() { return readJson(this.files.units, null); }
  saveUnits(data) { writeJsonAtomic(this.files.units, data); }

  loadIndex() { return readJson(this.files.index, null); }
  saveIndex(data) { writeJsonAtomic(this.files.index, data); }

  /** English source files to mirror: [{ mod, pak, path, mirror, entries: [[uid, text, version]] }] */
  loadSources() { return readJson(this.files.sources, null); }
  saveSources(data) { writeJsonAtomic(this.files.sources, data); }

  /**
   * Latest journal record per handle.
   * Record: { u: handle, h: source hash, t: translation, o: origin, i: issues, ts }
   * origin: 'vanilla' | 'tm' | 'ai' | 'manual'
   */
  journal() {
    if (this._journal) return this._journal;
    const map = new Map();
    if (fs.existsSync(this.files.journal)) {
      const lines = fs.readFileSync(this.files.journal, 'utf8').split('\n');
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const rec = JSON.parse(line);
          if (rec && rec.u) map.set(rec.u, rec);
        } catch { /* a torn last line after a crash — ignore */ }
      }
    }
    this._journal = map;
    return map;
  }

  append(records) {
    if (!records.length) return;
    const ts = Date.now();
    const lines = records.map((r) => JSON.stringify({ ...r, ts: r.ts || ts })).join('\n') + '\n';
    fs.appendFileSync(this.files.journal, lines, 'utf8');
    const map = this.journal();
    for (const r of records) map.set(r.u, { ...r, ts: r.ts || ts });
  }
}

module.exports = { ModpackStore, sourceHash };
