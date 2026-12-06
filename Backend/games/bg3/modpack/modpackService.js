// ─────────────────────────────────────────────────────────────────────────────
//  modpackService.js — "Перевод сборок": translate a whole MO2 modpack into
//  one translation pak.
//
//    scan       read enabled mod paks + vanilla localization → units
//    prefill    official translations for strings identical to vanilla text,
//               and reuse of earlier translations of the same English text
//    translate  the remaining strings through the AI pipeline, in batches
//    pack       one pak with a unique .loca name, then validatePack()
//
//  No Electron dependency: the IPC layer and the dev CLI both drive this class.
// ─────────────────────────────────────────────────────────────────────────────

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { ModpackStore, sourceHash } = require('./store');
const { readInstance, readProfile } = require('./mo2');
const { scanMods } = require('./scanner');
const { loadLanguage } = require('./vanilla');
const { buildVanillaMemory, findTerms } = require('./memory');
const { checkTranslation, hasErrors } = require('./checks');
const { buildPack } = require('./packer');
const { validatePack } = require('./packValidator');
const { sanitizeText } = require('./locaXml');
const { mirrorLocalizationPath } = require('../manager/bg3_utils/localizationLayout');
const { getFolder, getSuffix, normalizeCode } = require('../../../manager/shared_utils/languages');

const WORD_RE = /[A-Za-z]+(?:'[A-Za-z]+)?/g;

function words(text) {
  return (String(text).replace(/<[^>]+>/g, ' ').match(WORD_RE) || []).length;
}

function slug(name) {
  const base = String(name || 'modpack').normalize('NFKD').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'modpack';
  return `${base}_${crypto.randomBytes(3).toString('hex')}`;
}

function packFolderFrom(name, langSuffix) {
  const base = String(name || 'Modpack').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'Modpack';
  return /_[A-Z]{2}$/.test(base) ? base : `${base}${langSuffix}`;
}

class ModpackService {
  /**
   * @param {{ dataRoot: string, divine: import('../manager/bg3_utils/divineCliUtils') }} deps
   */
  constructor({ dataRoot, divine }) {
    this.dataRoot = dataRoot;
    this.divine = divine;
    this._vanilla = new Map(); // `${gameDir}|${lang}` → { en, tr, memory, locaPaths }
    fs.mkdirSync(dataRoot, { recursive: true });
  }

  // ── Projects ───────────────────────────────────────────────────────────────

  listProjects() {
    if (!fs.existsSync(this.dataRoot)) return [];
    return fs.readdirSync(this.dataRoot, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => new ModpackStore(path.join(this.dataRoot, d.name)).loadProject())
      .filter(Boolean)
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  }

  createProject({ name, instanceDir, profile, gameDir, targetLanguage = 'ru', packName }) {
    const instance = readInstance(instanceDir);
    const profileName = profile || instance.selectedProfile;
    if (!instance.profiles.includes(profileName)) throw new Error(`Профиль «${profileName}» не найден в ${instanceDir}`);
    const lang = normalizeCode(targetLanguage);
    const folder = packFolderFrom(packName || name || profileName, getSuffix(lang));
    const id = slug(name || profileName);
    const store = new ModpackStore(path.join(this.dataRoot, id));
    return store.saveProject({
      id,
      name: name || profileName,
      instanceDir,
      profile: profileName,
      gameDir: gameDir || instance.gamePath,
      targetLanguage: lang,
      pack: {
        name: folder,
        folder,
        uuid: crypto.randomUUID(),
        author: 'ULTIMA',
        description: `Перевод сборки «${name || profileName}». Должен загружаться после всех модов сборки.`,
        build: 0,
      },
      createdAt: new Date().toISOString(),
      lastScanAt: null,
      lastPack: null,
    });
  }

  _open(id) {
    const store = new ModpackStore(path.join(this.dataRoot, id));
    const project = store.loadProject();
    if (!project) throw new Error(`Проект сборки не найден: ${id}`);
    return { store, project };
  }

  getProject(id) { return this._open(id).project; }

  // ── Vanilla ────────────────────────────────────────────────────────────────

  async _loadVanilla(project) {
    const folder = getFolder(project.targetLanguage);
    const key = `${String(project.gameDir).toLowerCase()}|${folder}`;
    if (this._vanilla.has(key)) return this._vanilla.get(key);
    const cacheDir = path.join(this.dataRoot, '_shared');
    const en = await loadLanguage({ divine: this.divine, gameDir: project.gameDir, folder: 'English', cacheDir });
    const tr = await loadLanguage({ divine: this.divine, gameDir: project.gameDir, folder, cacheDir });
    const memory = buildVanillaMemory(en.strings, tr.strings);
    const value = { en: en.strings, tr: tr.strings, memory, locaPaths: [...en.locaPaths, ...tr.locaPaths] };
    this._vanilla.set(key, value);
    return value;
  }

  // ── Scan ───────────────────────────────────────────────────────────────────

  async scan(id, { onProgress, signal, concurrency = 4 } = {}) {
    const { store, project } = this._open(id);
    const instance = readInstance(project.instanceDir);
    const profile = readProfile(instance, project.profile);
    const lang = getFolder(project.targetLanguage).toLowerCase();

    onProgress?.({ phase: 'scan', done: 0, total: profile.mods.reduce((n, m) => n + m.paks.length, 0) });
    const records = await scanMods({
      divine: this.divine, mods: profile.mods, cacheDir: store.cacheDir, concurrency, signal,
      onProgress: (p) => onProgress?.({ phase: 'scan', ...p }),
    });

    const ownUuid = String(project.pack.uuid).toLowerCase();
    const ownPak = `${project.pack.folder}.pak`.toLowerCase();
    const isOwn = (r) => (r.meta?.uuid && r.meta.uuid.toLowerCase() === ownUuid) || path.basename(r.pak).toLowerCase() === ownPak;
    const recs = records.filter((r) => !isOwn(r));

    const orderIdx = new Map(profile.loadOrder.map((m, i) => [m.uuid, i]));
    for (const r of recs) {
      const u = r.meta?.uuid?.toLowerCase();
      r.order = u && orderIdx.has(u) ? orderIdx.get(u) : -1;
    }
    recs.sort((a, b) => a.order - b.order || a.priority - b.priority);

    onProgress?.({ phase: 'vanilla', done: 0, total: 1 });
    const vanilla = await this._loadVanilla(project);

    // Effective English text per handle: the pak loaded last wins.
    const modNames = [];
    const modIdx = new Map();
    const eff = new Map();
    const modTr = new Map();
    for (const r of recs) {
      if (!modIdx.has(r.mod)) { modIdx.set(r.mod, modNames.length); modNames.push(r.mod); }
      const mi = modIdx.get(r.mod);
      const en = r.strings?.english || {};
      const ver = r.versions?.english || {};
      for (const [uid, text] of Object.entries(en)) {
        let e = eff.get(uid);
        if (!e) eff.set(uid, (e = { s: '', ver: '1', m: new Set() }));
        e.s = text;
        e.ver = ver[uid] || '1';
        e.m.add(mi);
      }
      for (const [uid, text] of Object.entries(r.strings?.[lang] || {})) {
        if (String(text).trim()) modTr.set(uid, text);
      }
    }

    const units = [];
    let vanillaSame = 0;
    for (const [uid, e] of eff) {
      const s = e.s;
      if (!String(s).trim()) continue;
      let v = 0;
      if (vanilla.en.has(uid)) {
        if (vanilla.en.get(uid).trim() === s.trim()) { vanillaSame++; continue; } // the game's own translation applies
        v = 1;
      }
      const unit = { u: uid, s, h: sourceHash(s), m: [...e.m], v };
      if (e.ver !== '1') unit.ver = e.ver;
      if (modTr.has(uid)) unit.r = modTr.get(uid);
      units.push(unit);
    }

    const index = { locaPaths: {}, folders: {}, uuids: {}, vanillaLocaPaths: vanilla.locaPaths };
    for (const r of recs) {
      const owner = `${r.mod} / ${path.basename(r.pak)}`;
      for (const p of r.locaPaths || []) index.locaPaths[p.toLowerCase()] = owner;
      for (const p of r.metaPaths || []) index.folders[p.split('/')[1].toLowerCase()] = owner;
      if (r.meta?.uuid) index.uuids[r.meta.uuid.toLowerCase()] = owner;
    }

    // Every English file gets a mirrored translation (same path, language
    // folder swapped) unless the mod already ships a file at that exact path.
    const languageFolder = getFolder(project.targetLanguage);
    const sources = [];
    for (const r of recs) {
      for (const f of r.files || []) {
        if (f.lang !== 'english' || !f.entries.length) continue;
        const mirror = mirrorLocalizationPath(f.path, languageFolder);
        sources.push({
          mod: r.mod,
          pak: r.pak,
          path: f.path,
          mirror,
          native: index.locaPaths[mirror.toLowerCase()] || null,
          entries: f.entries,
        });
      }
    }
    store.saveSources(sources);

    const scanErrors = recs.filter((r) => r.errors?.length).map((r) => ({ pak: r.pak, errors: r.errors }));
    store.saveUnits({
      scannedAt: new Date().toISOString(),
      mods: modNames,
      units,
      summary: {
        paks: recs.length,
        paksWithText: recs.filter((r) => Object.keys(r.strings?.english || {}).length).length,
        paksWithMcm: recs.filter((r) => r.mcmPaths?.length).length,
        notInLoadOrder: recs.filter((r) => r.meta && r.order === -1).length,
        sourceFiles: sources.length,
        sourceFilesWithNativeTranslation: sources.filter((s) => s.native).length,
        englishHandles: eff.size,
        vanillaSame,
        scanErrors,
      },
    });
    store.saveIndex(index);
    store.saveProject({ ...project, lastScanAt: new Date().toISOString() });
    return this.status(id);
  }

  // ── Status ─────────────────────────────────────────────────────────────────

  _unitState(unit, journal) {
    const rec = journal.get(unit.u);
    if (rec && rec.h === unit.h) {
      if (hasErrors(rec.i)) return { status: 'error', rec };
      if (rec.i?.length) return { status: 'review', rec };
      return { status: 'done', rec };
    }
    if (unit.r) return { status: 'mod', rec: null };
    return { status: 'todo', rec: null };
  }

  status(id) {
    const { store, project } = this._open(id);
    const data = store.loadUnits();
    if (!data) return { project, scanned: false };
    const journal = store.journal();
    const counts = { todo: 0, done: 0, review: 0, error: 0, mod: 0 };
    const origins = {};
    let wordsTodo = 0;
    let vanillaOverrideTodo = 0;
    const todoTexts = new Set();
    const perMod = new Map();
    for (const unit of data.units) {
      const { status, rec } = this._unitState(unit, journal);
      counts[status]++;
      if (rec) origins[rec.o] = (origins[rec.o] || 0) + 1;
      if (status === 'todo') {
        wordsTodo += words(unit.s);
        todoTexts.add(unit.h);
        if (unit.v) vanillaOverrideTodo++;
        const mod = data.mods[unit.m[unit.m.length - 1]];
        perMod.set(mod, (perMod.get(mod) || 0) + 1);
      }
    }
    return {
      project,
      scanned: true,
      scannedAt: data.scannedAt,
      summary: data.summary,
      total: data.units.length,
      counts,
      origins,
      todoUniqueTexts: todoTexts.size,
      wordsTodo,
      vanillaOverrideTodo,
      topTodoMods: [...perMod.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([mod, n]) => ({ mod, strings: n })),
    };
  }

  // ── Prefill from memory ────────────────────────────────────────────────────

  async prefill(id) {
    const { store, project } = this._open(id);
    const data = store.loadUnits();
    if (!data) throw new Error('Сначала выполните сканирование сборки');
    const vanilla = await this._loadVanilla(project);
    const journal = store.journal();

    const byHash = new Map();
    for (const unit of data.units) {
      const rec = journal.get(unit.u);
      if (rec && rec.h === unit.h && !hasErrors(rec.i)) byHash.set(unit.h, rec);
    }

    const records = [];
    let fromVanilla = 0;
    let fromTm = 0;
    for (const unit of data.units) {
      if (this._unitState(unit, journal).status !== 'todo') continue;
      const exact = vanilla.memory.exact.get(unit.s.trim());
      if (exact !== undefined) {
        // Larian left a few technical strings untranslated ("STONE tooltip"); that is their choice, not a defect.
        const found = checkTranslation(unit.s, exact).filter((x) => x.code !== 'untranslated');
        records.push({ u: unit.u, h: unit.h, t: exact, o: 'vanilla', i: found });
        fromVanilla++;
        continue;
      }
      const tm = byHash.get(unit.h);
      if (tm) {
        records.push({ u: unit.u, h: unit.h, t: tm.t, o: 'tm', i: tm.i || [] });
        fromTm++;
      }
    }
    store.append(records);
    return { fromVanilla, fromTm };
  }

  // ── Translate ──────────────────────────────────────────────────────────────

  /**
   * @param {string} id
   * @param {object} opts
   * @param {(dict: Record<string,string>, ctx: { glossaryPairs: Array<[string,string]>, signal?: AbortSignal, onItem?: () => void }) => Promise<Record<string,string>>} opts.translateBatch
   * @param {Array<[string,string]>} [opts.userGlossary]  curated pairs, take priority over vanilla terms
   * @param {number} [opts.concurrency=2]  batches in flight (Ollama serves them in parallel if OLLAMA_NUM_PARALLEL > 1)
   * @param {number} [opts.batchSize=8]
   * @param {number} [opts.limit]          max unique texts this run
   * @param {string[]} [opts.mods]         only strings of these mods
   * @param {AbortSignal} [opts.signal]
   * @param {(p: object) => void} [opts.onProgress]
   */
  async translate(id, { translateBatch, userGlossary = [], concurrency = 2, batchSize = 8, limit, mods, signal, onProgress } = {}) {
    if (typeof translateBatch !== 'function') throw new Error('translateBatch is required');
    const { store, project } = this._open(id);
    const data = store.loadUnits();
    if (!data) throw new Error('Сначала выполните сканирование сборки');
    const vanilla = await this._loadVanilla(project);
    const journal = store.journal();
    const modFilter = Array.isArray(mods) && mods.length ? new Set(mods) : null;

    // Unique English texts still to translate, vanilla overrides first, then in load order.
    const groups = new Map(); // hash → { s, units: [], v, mod }
    for (const unit of data.units) {
      if (this._unitState(unit, journal).status !== 'todo') continue;
      const mod = unit.m[unit.m.length - 1];
      if (modFilter && !modFilter.has(data.mods[mod])) continue;
      let g = groups.get(unit.h);
      if (!g) groups.set(unit.h, (g = { h: unit.h, s: unit.s, units: [], v: 0, mod }));
      g.units.push(unit);
      if (unit.v) g.v = 1;
    }
    let queue = [...groups.values()].sort((a, b) => b.v - a.v || a.mod - b.mod);
    if (Number.isFinite(limit) && limit > 0) queue = queue.slice(0, limit);

    const batches = [];
    for (const g of queue) {
      const last = batches[batches.length - 1];
      if (last && last.mod === g.mod && last.items.length < batchSize) last.items.push(g);
      else batches.push({ mod: g.mod, items: [g] });
    }

    const userKeys = new Set(userGlossary.map(([en]) => String(en).toLowerCase()));
    const total = queue.length;
    const started = Date.now();
    let done = 0;
    let failed = 0;
    let issues = 0;
    let next = 0;
    let lastSample = null;

    const emit = (extra = {}) => {
      const elapsed = (Date.now() - started) / 1000;
      const rate = done > 0 ? done / elapsed : 0;
      onProgress?.({ phase: 'translate', done, total, failed, issues, ratePerMin: Math.round(rate * 60), etaSec: rate > 0 ? Math.round((total - done) / rate) : null, sample: lastSample, ...extra });
    };
    emit();

    const worker = async () => {
      while (next < batches.length) {
        if (signal?.aborted) return;
        const batch = batches[next++];
        const dict = {};
        for (const g of batch.items) dict[g.h] = g.s;
        const autoTerms = findTerms(batch.items.map((g) => g.s), vanilla.memory.terms, 40)
          .filter(([en]) => !userKeys.has(en.toLowerCase()));
        let result;
        try {
          result = await translateBatch(dict, { glossaryPairs: [...userGlossary, ...autoTerms], signal, modName: data.mods[batch.mod] });
        } catch (e) {
          if (signal?.aborted || e?.message === 'ABORTED') return;
          if (e?.fatal) throw e;
          failed += batch.items.length;
          done += batch.items.length;
          emit({ lastError: String(e?.message || e).split('\n')[0] });
          continue;
        }
        const records = [];
        for (const g of batch.items) {
          const t = result?.[g.h];
          if (typeof t !== 'string' || !t.trim()) { failed++; continue; }
          const found = checkTranslation(g.s, t);
          if (found.length) issues++;
          for (const unit of g.units) records.push({ u: unit.u, h: unit.h, t, o: 'ai', i: found });
          lastSample = { source: g.s.slice(0, 300), translation: t.slice(0, 300), mod: data.mods[g.mod] };
        }
        store.append(records);
        done += batch.items.length;
        emit();
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
    emit({ finished: true, aborted: Boolean(signal?.aborted) });
    return { done, total, failed, issues, aborted: Boolean(signal?.aborted) };
  }

  // ── Manual edits (review) ──────────────────────────────────────────────────

  setTranslation(id, uid, text) {
    const { store } = this._open(id);
    const data = store.loadUnits();
    const unit = data?.units.find((x) => x.u === uid);
    if (!unit) throw new Error(`Строка не найдена: ${uid}`);
    const rec = { u: uid, h: unit.h, t: String(text), o: 'manual', i: checkTranslation(unit.s, text) };
    store.append([rec]);
    return rec;
  }

  // ── Pack + validate ────────────────────────────────────────────────────────

  /**
   * Translation for one entry of a source file, by priority:
   * reviewed/AI/memory translation of this exact English text → the mod's own
   * translation (shipped under another file name, which the game ignores) →
   * the official translation when the entry repeats a vanilla string → null.
   */
  _resolveEntry(uid, text, ctx) {
    const byText = ctx.byHash.get(sourceHash(text));
    if (byText !== undefined) return { text: byText, origin: 'translation' };
    // Text we did not produce is checked too: a broken tag in a mod's own
    // translation is worse than the English original.
    const unit = ctx.units.get(uid);
    if (unit?.r && unit.s === text) {
      return hasErrors(checkTranslation(text, unit.r)) ? { rejected: 'mod' } : { text: unit.r, origin: 'mod' };
    }
    const van = ctx.vanilla.en.get(uid);
    if (van !== undefined && van.trim() === text.trim() && ctx.vanilla.tr.has(uid)) {
      const tr = ctx.vanilla.tr.get(uid);
      return hasErrors(checkTranslation(text, tr)) ? { rejected: 'vanilla' } : { text: tr, origin: 'vanilla' };
    }
    return null;
  }

  async pack(id, { outDir } = {}) {
    const { store, project } = this._open(id);
    const data = store.loadUnits();
    const sources = store.loadSources();
    if (!data || !sources) throw new Error('Сначала выполните сканирование сборки');
    const index = store.loadIndex();
    const journal = store.journal();
    const vanilla = await this._loadVanilla(project);
    const languageFolder = getFolder(project.targetLanguage);

    // Accepted translations by English text hash; strings with markup errors stay English.
    const byHash = new Map();
    let skippedErrors = 0;
    for (const unit of data.units) {
      const { status, rec } = this._unitState(unit, journal);
      if (status === 'error') { skippedErrors++; continue; }
      if (status === 'done' || status === 'review') byHash.set(unit.h, sanitizeText(rec.t));
    }
    const ctx = { byHash, units: new Map(data.units.map((u) => [u.u, u])), vanilla };

    // One mirrored file per English source file, carrying the file's whole
    // table so nothing the mod defines there goes missing.
    const files = [];
    const expectedFiles = new Map();
    const stats = { sourceFiles: sources.length, skippedNative: 0, skippedUntranslated: 0, files: 0, entries: 0, translated: 0, fromMod: 0, fromVanilla: 0, english: 0, rejectedBroken: 0 };
    for (const src of sources) {
      if (src.native) { stats.skippedNative++; continue; }
      const entries = [];
      const expected = new Map();
      const local = { translated: 0, fromMod: 0, fromVanilla: 0, english: 0, rejectedBroken: 0 };
      for (const [uid, text, version] of src.entries) {
        const hit = this._resolveEntry(uid, text, ctx);
        const ok = hit && hit.text !== undefined;
        const out = sanitizeText(ok ? hit.text : text);
        entries.push({ uid, version: version || '1', text: out });
        expected.set(uid, { text: out, source: text });
        if (hit?.rejected) local.rejectedBroken++;
        if (!ok) local.english++;
        else if (hit.origin === 'mod') local.fromMod++;
        else if (hit.origin === 'vanilla') local.fromVanilla++;
        else local.translated++;
      }
      if (local.translated + local.fromMod + local.fromVanilla === 0) { stats.skippedUntranslated++; continue; }
      files.push({ path: src.mirror, format: /\.loca$/i.test(src.mirror) ? 'loca' : 'xml', entries });
      expectedFiles.set(src.mirror, expected);
      stats.files++;
      stats.entries += entries.length;
      for (const k of Object.keys(local)) stats[k] += local[k];
    }
    if (!files.length) throw new Error('Нет переведённых строк для упаковки');

    const pack = { ...project.pack, build: (project.pack.build || 0) + 1 };
    const targetDir = outDir || path.join(store.dir, 'out');
    const built = await buildPack({ divine: this.divine, outDir: targetDir, pack, files });
    const report = await validatePack({
      divine: this.divine,
      pakPath: built.pakPath,
      packFolder: pack.folder,
      languageFolder,
      expectedFiles,
      index,
      vanillaLocaPaths: index?.vanillaLocaPaths || [],
    });
    const result = { ...built, strings: stats.translated + stats.fromMod + stats.fromVanilla, stats, skippedErrors, report, builtAt: new Date().toISOString() };
    fs.writeFileSync(path.join(targetDir, `${pack.folder}.validation.json`), JSON.stringify(result, null, 2), 'utf8');
    store.saveProject({ ...project, pack, lastPack: { pakPath: built.pakPath, zipPath: built.zipPath, strings: result.strings, files: stats.files, ok: report.ok, builtAt: result.builtAt, build: pack.build } });
    return result;
  }

  // ── Export for review ──────────────────────────────────────────────────────

  listStrings(id, { status, mod, search, offset = 0, limit = 100 } = {}) {
    const { store } = this._open(id);
    const data = store.loadUnits();
    if (!data) return { total: 0, items: [] };
    const journal = store.journal();
    const q = search ? String(search).toLowerCase() : null;
    const items = [];
    let total = 0;
    for (const unit of data.units) {
      const st = this._unitState(unit, journal);
      if (status && st.status !== status) continue;
      const modName = data.mods[unit.m[unit.m.length - 1]];
      if (mod && modName !== mod) continue;
      if (q && !unit.s.toLowerCase().includes(q) && !(st.rec?.t || '').toLowerCase().includes(q)) continue;
      if (total >= offset && items.length < limit) {
        items.push({ uid: unit.u, source: unit.s, translation: st.rec?.t ?? unit.r ?? '', status: st.status, origin: st.rec?.o || (unit.r ? 'mod' : null), issues: st.rec?.i || [], mod: modName, vanillaOverride: Boolean(unit.v) });
      }
      total++;
    }
    return { total, items };
  }
}

module.exports = { ModpackService };
