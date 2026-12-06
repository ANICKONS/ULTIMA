// ─────────────────────────────────────────────────────────────────────────────
//  packValidator.js — verify a built translation pak before it is shipped.
//
//  Checks the ways a translation pak silently fails in game:
//    • a translation file is not at the mirrored path of an existing source
//      file (BG3 then keeps the mod's English text — verified in game);
//    • a file path is also shipped by another pak or by the game's language
//      pak (the virtual file system serves only one of them);
//    • meta.lsx is missing, malformed, or reuses a Folder / UUID of another mod;
//    • a file does not round-trip: strings lost, altered or unreadable;
//    • markup errors that break tooltips.
//  The pak is re-read with Divine exactly as it will be shipped.
// ─────────────────────────────────────────────────────────────────────────────

const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseLocaXml } = require('./locaXml');
const { parseMetaLsx, UUID_RE } = require('./metaLsx');
const { checkTranslation } = require('./checks');

const LOC_FILE_RE = /(^|\/)Localization\/([^/]+)\/.+\.(loca|xml)$/i;

/**
 * @param {object} p
 * @param {object} p.divine                DivineCliUtils
 * @param {string} p.pakPath
 * @param {string} p.packFolder            expected Mods/<folder>
 * @param {string} p.languageFolder        e.g. "Russian"
 * @param {Map<string, Map<string,{text:string, source?:string}>>} p.expectedFiles
 *        pak path → handle → packed text (+ English source)
 * @param {{ locaPaths: Record<string,string>, folders: Record<string,string>, uuids: Record<string,string> }} [p.index]
 *        lowercased path/folder/uuid → owning pak, from the profile scan
 * @param {string[]} [p.vanillaLocaPaths]  localization paths of the game's own language paks
 */
async function validatePack({ divine, pakPath, packFolder, languageFolder, expectedFiles, index, vanillaLocaPaths = [] }) {
  const errors = [];
  const warnings = [];
  const err = (code, message) => errors.push({ code, message });
  const warn = (code, message) => warnings.push({ code, message });
  let expectedStrings = 0;
  for (const m of expectedFiles.values()) expectedStrings += m.size;
  const stats = { entries: 0, files: expectedFiles.size, strings: 0, expected: expectedStrings, mismatched: 0, missing: 0, extra: 0, markupWarnings: 0 };

  if (!fs.existsSync(pakPath)) {
    err('pak_missing', `Файл не найден: ${pakPath}`);
    return { ok: false, errors, warnings, stats };
  }

  // 1. Package is readable and has exactly the expected files.
  let entries;
  try {
    entries = await divine.listPackage(pakPath);
  } catch (e) {
    err('pak_unreadable', `Divine не может прочитать пак: ${String(e.message || e).split('\n')[0]}`);
    return { ok: false, errors, warnings, stats };
  }
  stats.entries = entries.length;
  const shipped = new Map(entries.map((e) => [e.path.toLowerCase(), e.path]));
  const metaPath = `Mods/${packFolder}/meta.lsx`;
  if (!shipped.has(metaPath.toLowerCase())) err('meta_missing', `В паке нет ${metaPath}`);
  for (const p of expectedFiles.keys()) {
    if (!shipped.has(p.toLowerCase())) err('file_missing', `В паке нет файла перевода ${p}`);
  }
  const expectedKeys = new Set([...expectedFiles.keys()].map((p) => p.toLowerCase()));
  const unexpected = entries.map((e) => e.path).filter((p) => p.toLowerCase() !== metaPath.toLowerCase() && !expectedKeys.has(p.toLowerCase()));
  if (unexpected.length) warn('extra_files', `Лишние файлы в паке: ${unexpected.slice(0, 5).join(', ')}`);

  // 2. Every translation mirrors an existing source file and collides with nothing.
  const vanillaSet = new Set(vanillaLocaPaths.map((p) => p.toLowerCase()));
  for (const p of expectedFiles.keys()) {
    const m = LOC_FILE_RE.exec(p);
    if (!m || m[2].toLowerCase() !== languageFolder.toLowerCase()) {
      err('not_mirrored', `${p}: файл перевода должен лежать в папке Localization/${languageFolder}/`);
      continue;
    }
    const key = p.toLowerCase();
    if (vanillaSet.has(key)) err('collides_vanilla', `${p} совпадает с файлом языкового пакета игры`);
    const owner = index?.locaPaths?.[key];
    if (owner) err('collides_mod', `${p} уже есть в ${owner}: в игре будет использован только один из этих файлов`);
    if (index?.locaPaths) {
      const sourceKey = key.replace(/(^|\/)localization\/[^/]+\//, (_, lead) => `${lead}localization/english/`);
      if (!index.locaPaths[sourceKey]) err('no_source', `${p}: в сборке нет исходного файла ${sourceKey}, игра не применит этот перевод`);
    }
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ultima-validate-'));
  try {
    await divine.extractPackage(pakPath, tmp);

    // 3. meta.lsx is valid and unique.
    const metaFile = path.join(tmp, 'Mods', packFolder, 'meta.lsx');
    if (fs.existsSync(metaFile)) {
      const meta = parseMetaLsx(fs.readFileSync(metaFile, 'utf8'));
      if (!meta) err('meta_invalid', 'meta.lsx не содержит ModuleInfo');
      else {
        if (!UUID_RE.test(meta.uuid)) err('meta_uuid', `Некорректный UUID: «${meta.uuid}»`);
        if (meta.folder !== packFolder) err('meta_folder', `Folder в meta.lsx («${meta.folder}») не совпадает с папкой Mods/${packFolder}`);
        if (!meta.name) err('meta_name', 'Пустое имя мода в meta.lsx');
        if (!/^\d+$/.test(meta.version64)) err('meta_version', `Некорректный Version64: «${meta.version64}»`);
        const uuidOwner = index?.uuids?.[meta.uuid.toLowerCase()];
        if (uuidOwner) err('meta_uuid_taken', `UUID ${meta.uuid} уже занят модом ${uuidOwner}`);
        const folderOwner = index?.folders?.[meta.folder.toLowerCase()];
        if (folderOwner) err('meta_folder_taken', `Папка Mods/${meta.folder} уже есть в ${folderOwner}`);
      }
    }

    // 4. Round-trip every file exactly as shipped.
    const samples = [];
    for (const [rel, expected] of expectedFiles) {
      const real = shipped.get(rel.toLowerCase());
      if (!real) continue;
      const f = path.join(tmp, ...real.split('/'));
      const packed = new Map();
      try {
        let xml;
        if (/\.loca$/i.test(real)) {
          await divine.convertLocaToXml(f, `${f}.xml`);
          xml = fs.readFileSync(`${f}.xml`, 'utf8');
        } else {
          xml = fs.readFileSync(f, 'utf8');
        }
        for (const e of parseLocaXml(xml)) packed.set(e.uid, e.text);
      } catch (e) {
        err('file_unreadable', `${real} не читается: ${String(e.message || e).split('\n')[0]}`);
        continue;
      }
      stats.strings += packed.size;
      for (const [uid, exp] of expected) {
        if (!packed.has(uid)) { stats.missing++; if (samples.length < 10) samples.push(`нет ${uid} в ${real}`); continue; }
        if (packed.get(uid) !== exp.text) { stats.mismatched++; if (samples.length < 10) samples.push(`изменился ${uid} в ${real}`); }
        if (exp.source !== undefined && exp.text !== exp.source) {
          const issues = checkTranslation(exp.source, exp.text);
          if (issues.some((i) => i.severity === 'error')) err('markup', `${uid}: ${issues.map((i) => i.code).join(', ')}`);
          else if (issues.length) stats.markupWarnings++;
        }
      }
      for (const uid of packed.keys()) if (!expected.has(uid)) stats.extra++;
    }
    if (stats.missing || stats.mismatched) err('roundtrip', `Строки не совпали после упаковки: потеряно ${stats.missing}, изменено ${stats.mismatched}. ${samples.join('; ')}`);
    if (stats.extra) warn('extra_strings', `В паке ${stats.extra} строк, которых не было в переводе`);
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }
  }

  if (stats.markupWarnings) warn('markup_review', `${stats.markupWarnings} строк с предупреждениями разметки, стоит проверить вручную`);
  if (errors.length > 50) errors.splice(50, errors.length - 50, { code: 'truncated', message: `… и ещё ${errors.length - 50} ошибок` });
  return { ok: errors.length === 0, errors, warnings, stats };
}

module.exports = { validatePack };
