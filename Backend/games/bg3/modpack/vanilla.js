// ─────────────────────────────────────────────────────────────────────────────
//  vanilla.js — the game's own English and target-language localization.
//
//  Used as translation memory (mod strings identical to vanilla ones get the
//  official translation), as a terminology source, and to know which handles
//  a mod overrides. Converted XML is cached per language pak (size + mtime).
// ─────────────────────────────────────────────────────────────────────────────

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { parseLocaXml } = require('./locaXml');

function langPakPath(gameDir, folder) {
  const data = path.join(gameDir, 'Data', 'Localization');
  const candidates = folder.toLowerCase() === 'english'
    ? [path.join(data, 'English.pak'), path.join(data, 'English', 'English.pak')]
    : [path.join(data, folder, `${folder}.pak`), path.join(data, `${folder}.pak`)];
  return candidates.find((p) => fs.existsSync(p)) || null;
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
 * @returns {Promise<{ strings: Map<string,string>, locaPaths: string[], pakPath: string }>}
 */
async function loadLanguage({ divine, gameDir, folder, cacheDir }) {
  const pakPath = langPakPath(gameDir, folder);
  if (!pakPath) throw new Error(`Не найден языковой пакет игры: ${folder}`);
  const st = fs.statSync(pakPath);
  const key = crypto.createHash('sha1').update(`${pakPath.toLowerCase()}|${st.size}|${Math.floor(st.mtimeMs)}`).digest('hex').slice(0, 16);
  const dir = path.join(cacheDir, 'vanilla', `${folder}-${key}`);
  const marker = path.join(dir, '.complete');

  if (!fs.existsSync(marker)) {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    await divine.extractPackageFiltered(pakPath, dir, 'Localization/');
    for (const f of walk(dir)) {
      if (f.toLowerCase().endsWith('.loca')) {
        await divine.convertLocaToXml(f, `${f}.xml`);
        fs.rmSync(f, { force: true });
      }
    }
    fs.writeFileSync(marker, new Date().toISOString(), 'utf8');
  }

  const strings = new Map();
  const locaPaths = [];
  // Main file first, gender variants after (they only override a few lines).
  const files = walk(dir).filter((f) => f.toLowerCase().endsWith('.xml'))
    .sort((a, b) => a.split(path.sep).length - b.split(path.sep).length || a.localeCompare(b));
  for (const f of files) {
    const rel = path.relative(dir, f).split(path.sep).join('/').replace(/\.loca\.xml$/i, '.loca');
    locaPaths.push(rel);
    const isVariant = /Gender\/|_to_|_M_|_F_/i.test(rel);
    for (const e of parseLocaXml(fs.readFileSync(f, 'utf8'))) {
      if (isVariant && strings.has(e.uid)) continue;
      strings.set(e.uid, e.text);
    }
  }
  return { strings, locaPaths, pakPath };
}

module.exports = { loadLanguage, langPakPath };
