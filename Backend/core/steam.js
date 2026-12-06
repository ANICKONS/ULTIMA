// ─────────────────────────────────────────────────────────────────────────────
//  core/steam.js — locate Steam libraries and installed games (async).
//
//  Port of games/mysummercar/dll_utils/gamePath.js, generalized: Steam roots
//  from the registry (async reg.exe, never execFileSync) plus common folders,
//  then every library listed in steamapps/libraryfolders.vdf. The library list
//  is computed once per process.
// ─────────────────────────────────────────────────────────────────────────────
const fs = require('node:fs');
const path = require('node:path');
const { runTool } = require('./process');
const { pathExists } = require('./fsSafe');

const REG_TIMEOUT_MS = 4000;
const REGISTRY_QUERIES = [
  ['HKCU\\Software\\Valve\\Steam', 'SteamPath'],
  ['HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam', 'InstallPath'],
  ['HKLM\\SOFTWARE\\Valve\\Steam', 'InstallPath'],
];

let librariesPromise = null;

/**
 * Parse the `path` entries of a libraryfolders.vdf file.
 * @param {string} vdfText
 * @returns {string[]} library roots (folders that contain `steamapps`)
 */
function parseSteamLibraries(vdfText) {
  if (!vdfText || typeof vdfText !== 'string') return [];
  const libs = [];
  const re = /"path"\s*"([^"]+)"/gi;
  let m;
  while ((m = re.exec(vdfText)) !== null) {
    // VDF escapes backslashes as `\\`; normalise to single separators.
    const p = m[1].replace(/\\\\/g, '\\').replace(/\//g, '\\');
    if (p) libs.push(p);
  }
  return libs;
}

function regExe() {
  return path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe');
}

/** @returns {Promise<string|null>} REG_SZ value or null when absent */
async function queryRegistry(key, value) {
  try {
    const { stdout } = await runTool(regExe(), ['query', key, '/v', value], { timeoutMs: REG_TIMEOUT_MS });
    const m = stdout.match(/REG_(?:EXPAND_)?SZ\s+(.+?)\s*$/m);
    return m ? m[1].trim().replace(/\//g, '\\') : null;
  } catch {
    return null; // reg.exe exits non-zero when the key/value is absent: Steam is simply not there
  }
}

async function findSteamRoots() {
  const candidates = new Set();
  const fromRegistry = await Promise.all(REGISTRY_QUERIES.map(([k, v]) => queryRegistry(k, v)));
  for (const root of fromRegistry) if (root) candidates.add(path.resolve(root));
  for (const env of ['ProgramFiles(x86)', 'ProgramFiles']) {
    if (process.env[env]) candidates.add(path.join(process.env[env], 'Steam'));
  }
  candidates.add('C:\\Steam');
  const exists = await Promise.all([...candidates].map((root) => pathExists(root)));
  return [...candidates].filter((_, i) => exists[i]);
}

async function readLibraries(steamRoot) {
  const vdf = path.join(steamRoot, 'steamapps', 'libraryfolders.vdf');
  try {
    return parseSteamLibraries(await fs.promises.readFile(vdf, 'utf8'));
  } catch {
    return []; // no or unreadable vdf: the Steam root itself is still a library
  }
}

async function computeLibraries() {
  const libraries = new Map(); // lower-cased path → original path (Windows is case-insensitive)
  for (const root of await findSteamRoots()) {
    libraries.set(root.toLowerCase(), root);
    for (const lib of await readLibraries(root)) {
      const resolved = path.resolve(lib);
      if (!libraries.has(resolved.toLowerCase())) libraries.set(resolved.toLowerCase(), resolved);
    }
  }
  return [...libraries.values()];
}

/**
 * All Steam library roots. Cached for the process lifetime.
 * @returns {Promise<string[]>}
 */
function findSteamLibraries() {
  if (!librariesPromise) librariesPromise = computeLibraries();
  return librariesPromise;
}

/**
 * Is `dir` a game install, i.e. does `<dir>/<exeRelPath>` exist as a file?
 * @param {string|null} dir
 * @param {string} exeRelPath e.g. 'bin/bg3.exe'
 */
async function isGameDir(dir, exeRelPath) {
  if (typeof dir !== 'string' || !dir || !path.isAbsolute(dir)) return false;
  try {
    const st = await fs.promises.stat(path.join(dir, exeRelPath));
    return st.isFile();
  } catch {
    return false; // missing or inaccessible: not a usable install
  }
}

/**
 * Find an installed Steam game by its `steamapps/common/<dirName>` folder.
 * @param {{ dirName: string, exeRelPath: string }} game
 * @returns {Promise<string|null>} the game folder or null
 */
async function findGame({ dirName, exeRelPath }) {
  for (const lib of await findSteamLibraries()) {
    const candidate = path.join(lib, 'steamapps', 'common', dirName);
    if (await isGameDir(candidate, exeRelPath)) return candidate;
  }
  return null;
}

module.exports = { parseSteamLibraries, findSteamLibraries, findGame, isGameDir };
