// ─────────────────────────────────────────────────────────────────────────────
//  core/paths.js — the userData layout, in one place.
//
//    <userData>/settings.json
//    <userData>/workspace/<FOLDER>/          project records (legacy location)
//    <userData>/games/<FOLDER>/integration.json
//    <userData>/Tools/<FOLDER>/<toolId>/...  downloaded tools
//    <userData>/cache/
//
//  Legacy files of the 1.x app (read once for migration) are listed too.
// ─────────────────────────────────────────────────────────────────────────────
const path = require('node:path');
const { resolveInside, safeSegment } = require('./fsSafe');

const DEV_USER_DATA_DIR_NAME = 'ULTIMA-dev';

/**
 * Decide the userData directory before Electron is ready.
 * `ULTIMA_USER_DATA` wins; unpackaged (dev) builds use %APPDATA%\ULTIMA-dev so
 * development never touches the user's real data. Returns null to keep
 * Electron's default (%APPDATA%\<app name>).
 * @param {{ isPackaged: boolean, appDataDir: string, env?: NodeJS.ProcessEnv }} options
 * @returns {string|null}
 */
function resolveUserDataDir({ isPackaged, appDataDir, env = process.env }) {
  const override = typeof env.ULTIMA_USER_DATA === 'string' ? env.ULTIMA_USER_DATA.trim() : '';
  if (override) return path.resolve(override);
  if (!isPackaged) return path.join(appDataDir, DEV_USER_DATA_DIR_NAME);
  return null;
}

/**
 * @param {string} userDataDir absolute userData path
 */
function createPaths(userDataDir) {
  const root = path.resolve(userDataDir);
  const folder = (value) => safeSegment(value);
  return Object.freeze({
    root,
    settingsFile: resolveInside(root, 'settings.json'),
    cacheDir: resolveInside(root, 'cache'),
    /** Per-game project records and working folders. */
    workspaceDir: (gameFolder) => resolveInside(root, 'workspace', folder(gameFolder)),
    /** Per-game integration state. */
    gameDir: (gameFolder) => resolveInside(root, 'games', folder(gameFolder)),
    integrationFile: (gameFolder) => resolveInside(root, 'games', folder(gameFolder), 'integration.json'),
    /** Root of a game's downloaded tools (`Tools/<FOLDER>`). */
    toolsDir: (gameFolder) => resolveInside(root, 'Tools', folder(gameFolder)),
    legacy: Object.freeze({
      /** 1.x general settings (appLanguage, autoUpdateEnabled). */
      translationSettingsFile: resolveInside(root, 'translation-settings.json'),
      /** 1.x onboarding state (selectedGame). */
      onboardingFile: resolveInside(root, 'onboarding.json'),
      /** 1.x per-game integration record (MSC game path). */
      toolsIntegrationFile: (gameFolder) => resolveInside(root, 'Tools', folder(gameFolder), 'integration.json'),
    }),
  });
}

module.exports = { DEV_USER_DATA_DIR_NAME, resolveUserDataDir, createPaths };
