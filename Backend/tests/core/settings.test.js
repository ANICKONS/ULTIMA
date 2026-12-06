const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createPaths, resolveUserDataDir } = require('../../core/paths');
const { createSettingsService, defaultSettings } = require('../../services/settings/settingsService');
const { tempDir } = require('./helpers');

const isGameId = (id) => id === 'bg3' || id === 'mysummercar';

function service(paths) {
  return createSettingsService({ file: paths.settingsFile, legacy: paths.legacy, isGameId });
}

test('first run without 1.x data: defaults are written', async (t) => {
  const paths = createPaths(tempDir(t));
  t.mock.method(console, 'log', () => {});
  assert.deepEqual(await service(paths).get(), defaultSettings());
  assert.ok(fs.existsSync(paths.settingsFile));
});

test('1.x appLanguage, autoUpdateEnabled and selectedGame are migrated once', async (t) => {
  const paths = createPaths(tempDir(t));
  t.mock.method(console, 'log', () => {});
  fs.writeFileSync(paths.legacy.translationSettingsFile, JSON.stringify({ method: 'x', general: { appLanguage: 'EN', autoUpdateEnabled: false } }));
  fs.writeFileSync(paths.legacy.onboardingFile, JSON.stringify({ eulaAccepted: true, selectedGame: 'mysummercar' }));
  const s = await service(paths).get();
  assert.equal(s.general.appLanguage, 'en');
  assert.equal(s.general.autoUpdateEnabled, false);
  assert.equal(s.general.selectedGame, 'mysummercar');
  // Later changes to the old files are not picked up again.
  fs.writeFileSync(paths.legacy.onboardingFile, JSON.stringify({ selectedGame: 'bg3' }));
  assert.equal((await service(paths).get()).general.selectedGame, 'mysummercar');
});

test('update deep-merges and persists; garbage on disk is normalized', async (t) => {
  const paths = createPaths(tempDir(t));
  t.mock.method(console, 'log', () => {});
  const settings = service(paths);
  await settings.update({ general: { dock: { editor: false } } });
  const next = await settings.update({ general: { sidebarCollapsed: true, selectedGame: 'bg3' } });
  assert.deepEqual(next.general.dock, { projects: true, editor: false });
  assert.equal(next.general.sidebarCollapsed, true);
  assert.deepEqual(await service(paths).get(), next);
  fs.writeFileSync(paths.settingsFile, JSON.stringify({ general: { appLanguage: 'de', selectedGame: '../x', dock: 5 }, junk: 1 }));
  assert.deepEqual(await service(paths).get(), defaultSettings());
});

test('dev builds get an isolated userData folder', () => {
  const appDataDir = 'C:\\Users\\u\\AppData\\Roaming';
  assert.equal(resolveUserDataDir({ isPackaged: false, appDataDir, env: {} }), path.join(appDataDir, 'ULTIMA-dev'));
  assert.equal(resolveUserDataDir({ isPackaged: true, appDataDir, env: {} }), null);
  assert.equal(resolveUserDataDir({ isPackaged: false, appDataDir, env: { ULTIMA_USER_DATA: 'D:\\tmp\\ud' } }), 'D:\\tmp\\ud');
});
