// ─────────────────────────────────────────────────────────────────────────────
//  localizationLayout.js — where a translation file has to live inside a pak.
//
//  Verified in game (Patch 8, Russian client, DIQ modpack, Dec 2026): BG3 uses
//  a translation only when it sits at the exact path and file name of the
//  mod's original localization file, with the language folder swapped:
//
//    Mods/HomebrewSpells/Localization/English/HomebrewSpells.loca
//    Mods/HomebrewSpells/Localization/Russian/HomebrewSpells.loca   ← used
//
//    Localization/English/KvCampEvents.loca
//    Localization/Russian/KvCampEvents.loca                         ← used
//
//  Any other name or folder (a unique name, the translation mod's own Mods/
//  folder, root Localization/ for a mod that keeps its text under Mods/, a
//  higher entry `version`) loads but loses to the mod's English entry.
// ─────────────────────────────────────────────────────────────────────────────

const LANG_SEGMENT_RE = /(^|\/)Localization\/([^/]+)\//i;

/** Base name used to pair `X.loca`, `X.xml` and `X.loca.xml` twins. */
function locaBaseName(rel) {
  const name = String(rel).split('/').pop();
  return name.replace(/\.loca\.xml$/i, '').replace(/\.(loca|xml)$/i, '').toLowerCase();
}

/** Language folder of a localization path ("English" for …/Localization/English/…), or null. */
function languageOf(rel) {
  const m = LANG_SEGMENT_RE.exec(String(rel).replace(/\\/g, '/'));
  return m ? m[2] : null;
}

/**
 * Same path with the language folder replaced.
 * `Mods/X/Localization/English/x.xml` + "Russian" → `Mods/X/Localization/Russian/x.xml`
 */
function mirrorLocalizationPath(rel, languageFolder) {
  const norm = String(rel).replace(/\\/g, '/');
  if (!LANG_SEGMENT_RE.test(norm)) throw new Error(`Не путь локализации: ${rel}`);
  return norm.replace(LANG_SEGMENT_RE, (_, lead) => `${lead}Localization/${languageFolder}/`);
}

/**
 * Package entries that hold the same table as `sourceRel` in another format
 * (`X.loca` next to `X.xml`). Each of them must be mirrored too, otherwise the
 * untouched twin keeps serving the original text.
 * @param {string} sourceRel   chosen source file, '/'-separated, relative to the pak root
 * @param {string[]} pakPaths  every entry path of the source pak
 */
function findSourceTwins(sourceRel, pakPaths) {
  const norm = String(sourceRel).replace(/\\/g, '/');
  const dir = norm.slice(0, norm.lastIndexOf('/') + 1).toLowerCase();
  const base = locaBaseName(norm);
  return pakPaths
    .map((p) => String(p).replace(/\\/g, '/'))
    .filter((p) => p !== norm
      && p.toLowerCase().startsWith(dir)
      && !p.slice(dir.length).includes('/')
      && /\.(loca|xml)$/i.test(p)
      && locaBaseName(p) === base);
}

module.exports = { mirrorLocalizationPath, findSourceTwins, languageOf, locaBaseName };
