// ─────────────────────────────────────────────────────────────────────────────
//  packer.js — build the single translation pak for a modpack.
//
//    Mods/<Folder>/meta.lsx
//    <each source file mirrored>  e.g. Mods/HomebrewSpells/Localization/Russian/HomebrewSpells.loca
//                                      Localization/Russian/KvCampEvents.loca
//
//  BG3 only uses a translation at the mirrored path of the original file
//  (see manager/bg3_utils/localizationLayout.js). Files keep the original's
//  format: binary .loca, or XML text for .xml / .loca.xml.
//  A .zip with info.json is written next to the pak for BG3 Mod Manager / MO2.
// ─────────────────────────────────────────────────────────────────────────────

const fs = require('fs');
const os = require('os');
const path = require('path');
const AdmZip = require('adm-zip');
const { buildLocaXml } = require('./locaXml');
const { buildMetaLsx, encodeVersion64 } = require('./metaLsx');

function safeRel(rel) {
  const norm = String(rel).replace(/\\/g, '/');
  if (!norm || norm.startsWith('/') || norm.split('/').some((s) => s === '..' || s === '')) {
    throw new Error(`Недопустимый путь в паке: «${rel}»`);
  }
  return norm;
}

/**
 * @param {object} p
 * @param {object} p.divine
 * @param {string} p.outDir
 * @param {{ name: string, folder: string, uuid: string, author?: string, description?: string, build: number }} p.pack
 * @param {Array<{ path: string, format: 'loca'|'xml', entries: Array<{ uid: string, version?: string, text: string }> }>} p.files
 * @returns {Promise<{ pakPath: string, zipPath: string, version64: string, files: string[] }>}
 */
async function buildPack({ divine, outDir, pack, files }) {
  if (!/^[A-Za-z0-9_-]+$/.test(pack.folder)) throw new Error(`Недопустимое имя папки пака: «${pack.folder}»`);
  fs.mkdirSync(outDir, { recursive: true });
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'ultima-modpack-pack-'));
  const version64 = encodeVersion64(1, 0, 0, pack.build);
  try {
    const metaDir = path.join(staging, 'Mods', pack.folder);
    fs.mkdirSync(metaDir, { recursive: true });
    fs.writeFileSync(path.join(metaDir, 'meta.lsx'), buildMetaLsx({ ...pack, version64 }), 'utf8');

    const seen = new Map();
    for (const f of files) {
      const rel = safeRel(f.path);
      const key = rel.toLowerCase();
      if (seen.has(key)) throw new Error(`Файл дважды в паке: ${rel}`);
      seen.set(key, rel);
      const target = path.join(staging, ...rel.split('/'));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const xml = buildLocaXml(f.entries);
      if (f.format === 'loca') {
        const tmpXml = `${target}.ultima-tmp.xml`;
        fs.writeFileSync(tmpXml, xml, 'utf8');
        try {
          await divine.convertXmlToLoca(tmpXml, target);
        } finally {
          try { fs.rmSync(tmpXml, { force: true }); } catch { /* ignore */ }
        }
      } else {
        fs.writeFileSync(target, xml, 'utf8');
      }
    }

    const pakPath = path.join(outDir, `${pack.folder}.pak`);
    if (fs.existsSync(pakPath)) fs.rmSync(pakPath, { force: true });
    await divine.createPackage(staging, pakPath);

    const info = {
      Mods: [{
        Author: pack.author || '',
        Name: pack.name,
        Folder: pack.folder,
        Version: `1.0.0.${pack.build}`,
        Description: pack.description || '',
        UUID: pack.uuid,
        Created: new Date().toISOString(),
        Dependencies: [],
        Group: pack.uuid,
      }],
      MD5: '',
    };
    const zipPath = path.join(outDir, `${pack.folder}.zip`);
    const zip = new AdmZip();
    zip.addLocalFile(pakPath);
    zip.addFile('info.json', Buffer.from(JSON.stringify(info, null, 2), 'utf8'));
    zip.writeZip(zipPath);

    return { pakPath, zipPath, version64, files: [...seen.values()] };
  } finally {
    try { fs.rmSync(staging, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

module.exports = { buildPack };
