// ─────────────────────────────────────────────────────────────────────────────
//  mo2.js — read a Mod Organizer 2 instance that manages Baldur's Gate 3.
//
//  Read-only. Resolves the game path, the profiles, the enabled mods of a
//  profile and the module load order the MO2 BG3 plugin wrote into the
//  profile's modsettings.lsx. Mod paks live in <mods>/<mod>/PAK_FILES/*.pak.
// ─────────────────────────────────────────────────────────────────────────────

const fs = require('fs');
const path = require('path');
const { parseModSettings } = require('./metaLsx');

function decodeIniValue(raw) {
  let v = String(raw ?? '').trim();
  const byteArray = /^@ByteArray\((.*)\)$/.exec(v);
  if (byteArray) v = byteArray[1];
  if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
  const inner = /^@ByteArray\((.*)\)$/.exec(v);
  if (inner) v = inner[1];
  return v.replace(/\\\\/g, '\\');
}

function parseIni(text) {
  const out = {};
  let section = '';
  for (const line of String(text).split(/\r?\n/)) {
    const s = line.trim();
    if (!s || s.startsWith(';') || s.startsWith('#')) continue;
    const sec = /^\[(.+)\]$/.exec(s);
    if (sec) { section = sec[1]; out[section] = out[section] || {}; continue; }
    const eq = s.indexOf('=');
    if (eq === -1) continue;
    (out[section] = out[section] || {})[s.slice(0, eq).trim()] = decodeIniValue(s.slice(eq + 1));
  }
  return out;
}

function resolveDir(value, baseDir, instanceDir) {
  if (!value) return null;
  const replaced = value.replace(/%BASE_DIR%/gi, baseDir || instanceDir);
  return path.resolve(instanceDir, replaced);
}

/**
 * @param {string} instanceDir  folder that contains ModOrganizer.ini
 */
function readInstance(instanceDir) {
  const iniPath = path.join(instanceDir, 'ModOrganizer.ini');
  if (!fs.existsSync(iniPath)) throw new Error(`ModOrganizer.ini не найден в ${instanceDir}`);
  const ini = parseIni(fs.readFileSync(iniPath, 'utf8'));
  const general = ini.General || {};
  const settings = ini.Settings || {};

  const baseDir = settings.base_directory ? path.resolve(instanceDir, settings.base_directory) : instanceDir;
  const modsDir = resolveDir(settings.mod_directory, baseDir, instanceDir) || path.join(baseDir, 'mods');
  const profilesDir = resolveDir(settings.profiles_directory, baseDir, instanceDir) || path.join(baseDir, 'profiles');

  const profiles = fs.existsSync(profilesDir)
    ? fs.readdirSync(profilesDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)
    : [];

  return {
    instanceDir,
    gameName: general.gameName || '',
    gamePath: general.gamePath || '',
    selectedProfile: general.selected_profile || profiles[0] || '',
    modsDir,
    profilesDir,
    profiles,
  };
}

/**
 * MO2 stores modlist.txt highest priority first. Entries: "+Name" enabled,
 * "-Name" disabled, "*Name" unmanaged (DLC / foreign), "# …" comments.
 * @returns {Array<{ name: string, enabled: boolean, separator: boolean }>} highest priority first
 */
function readModList(profileDir) {
  const file = path.join(profileDir, 'modlist.txt');
  if (!fs.existsSync(file)) throw new Error(`modlist.txt не найден в ${profileDir}`);
  const out = [];
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (line.length < 2 || line.startsWith('#')) continue;
    const flag = line[0];
    if (flag !== '+' && flag !== '-' && flag !== '*') continue;
    const name = line.slice(1);
    out.push({ name, enabled: flag === '+', separator: name.endsWith('_separator') });
  }
  return out;
}

/**
 * Enabled mod paks of a profile plus the module load order.
 * @returns {{ profileDir, mods: Array<{ name, priority, paks: Array<{ path, size, mtimeMs }> }>, loadOrder: Array<{ uuid, folder, name }> }}
 */
function readProfile(instance, profileName) {
  const profileDir = path.join(instance.profilesDir, profileName);
  if (!fs.existsSync(profileDir)) throw new Error(`Профиль «${profileName}» не найден`);

  const list = readModList(profileDir);
  const mods = [];
  // Reverse: MO2 priority 0 = lowest = loaded first.
  const ascending = [...list].reverse();
  ascending.forEach((entry, priority) => {
    if (!entry.enabled || entry.separator) return;
    const pakDir = path.join(instance.modsDir, entry.name, 'PAK_FILES');
    if (!fs.existsSync(pakDir)) return;
    const paks = fs.readdirSync(pakDir)
      .filter((f) => f.toLowerCase().endsWith('.pak'))
      .map((f) => {
        const full = path.join(pakDir, f);
        const st = fs.statSync(full);
        return { path: full, size: st.size, mtimeMs: Math.floor(st.mtimeMs) };
      });
    if (paks.length) mods.push({ name: entry.name, priority, paks });
  });

  const modSettingsPath = path.join(profileDir, 'modsettings.lsx');
  const loadOrder = fs.existsSync(modSettingsPath)
    ? parseModSettings(fs.readFileSync(modSettingsPath, 'utf8'))
    : [];

  return { profileDir, mods, loadOrder, totalListed: list.length };
}

module.exports = { readInstance, readProfile, readModList, parseIni };
