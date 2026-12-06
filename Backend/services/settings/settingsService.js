// ─────────────────────────────────────────────────────────────────────────────
//  services/settings/settingsService.js — persisted app settings.
//
//  <userData>/settings.json holds the Settings object of foundation §2.3.
//  On first use (no settings.json yet) appLanguage/autoUpdateEnabled are taken
//  from the 1.x `translation-settings.json` (smartManager store) and
//  selectedGame from the 1.x `onboarding.json`, then settings.json is written,
//  so the migration runs once.
// ─────────────────────────────────────────────────────────────────────────────
const { atomicWriteJson, readJson } = require('../../core/fsSafe');
const { isPlainObject } = require('../../core/ipc/validate');

const LANGUAGES = ['ru', 'en'];

/** @returns {{ general: { appLanguage: 'ru'|'en', selectedGame: string|null, sidebarCollapsed: boolean,
 *   dock: { projects: boolean, editor: boolean }, autoUpdateEnabled: boolean } }} */
function defaultSettings() {
  return {
    general: {
      appLanguage: 'ru',
      selectedGame: null,
      sidebarCollapsed: false,
      dock: { projects: true, editor: true },
      autoUpdateEnabled: true,
    },
  };
}

const bool = (value, fallback) => (typeof value === 'boolean' ? value : fallback);
const obj = (value) => (isPlainObject(value) ? value : {});

/**
 * Coerce anything read from disk into a complete Settings object.
 * @param {unknown} raw
 * @param {(id: string) => boolean} isGameId
 */
function normalizeSettings(raw, isGameId) {
  const d = defaultSettings().general;
  const g = obj(obj(raw).general);
  const dock = obj(g.dock);
  return {
    general: {
      appLanguage: LANGUAGES.includes(g.appLanguage) ? g.appLanguage : d.appLanguage,
      selectedGame: typeof g.selectedGame === 'string' && isGameId(g.selectedGame) ? g.selectedGame : null,
      sidebarCollapsed: bool(g.sidebarCollapsed, d.sidebarCollapsed),
      dock: { projects: bool(dock.projects, d.dock.projects), editor: bool(dock.editor, d.dock.editor) },
      autoUpdateEnabled: bool(g.autoUpdateEnabled, d.autoUpdateEnabled),
    },
  };
}

/** Deep-merge plain objects; arrays and scalars in `patch` replace. */
function deepMerge(base, patch) {
  if (!isPlainObject(base) || !isPlainObject(patch)) return patch;
  const out = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    out[key] = isPlainObject(value) && isPlainObject(base[key]) ? deepMerge(base[key], value) : value;
  }
  return out;
}

async function readLegacy(legacy, isGameId) {
  const translation = obj(await readJson(legacy.translationSettingsFile, null));
  const onboarding = obj(await readJson(legacy.onboardingFile, null));
  const general = obj(translation.general);
  const lang = typeof general.appLanguage === 'string' ? general.appLanguage.trim().toLowerCase() : undefined;
  return normalizeSettings({
    general: {
      appLanguage: lang,
      autoUpdateEnabled: general.autoUpdateEnabled,
      selectedGame: onboarding.selectedGame,
    },
  }, isGameId);
}

/**
 * @param {{ file: string, legacy: { translationSettingsFile: string, onboardingFile: string },
 *           isGameId: (id: string) => boolean }} options
 */
function createSettingsService({ file, legacy, isGameId }) {
  let current = null;
  let loading = null;
  let writes = Promise.resolve();

  async function load() {
    const stored = await readJson(file, null);
    if (stored !== null) return normalizeSettings(stored, isGameId);
    const migrated = await readLegacy(legacy, isGameId);
    await atomicWriteJson(file, migrated);
    console.log('[settings] created settings.json (migrated from 1.x storage where present)');
    return migrated;
  }

  /** @returns {Promise<ReturnType<typeof defaultSettings>>} */
  async function get() {
    if (current) return current;
    if (!loading) loading = load().then((s) => { current = s; return s; }).finally(() => { loading = null; });
    return loading;
  }

  /**
   * Deep-merge a (pre-validated) patch, persist, return the new settings.
   * @param {object} patch
   */
  async function update(patch) {
    const run = async () => {
      const base = await get();
      const next = normalizeSettings(deepMerge(base, patch), isGameId);
      await atomicWriteJson(file, next);
      current = next;
      return next;
    };
    const result = writes.then(run, run);
    writes = result.catch(() => {}); // keep the queue alive; the caller still receives the rejection
    return result;
  }

  return { get, update };
}

module.exports = { createSettingsService, defaultSettings, normalizeSettings, deepMerge };
