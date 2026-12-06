const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const steam = require('../../core/steam');
const registry = require('../../games/registry');
const { createPaths } = require('../../core/paths');
const { createToolManager } = require('../../core/tools/toolManager');
const { toToolStatus } = require('../../core/tools/manifest');
const { createIntegrationService } = require('../../services/integration/integrationService');
const { tempDir } = require('./helpers');

const fakeDotnet = {
  checkDotnet: async (m) => toToolStatus({ ...m, version: '8.0' }, { state: 'installed', installedVersion: '8.0.1' }),
  installDotnet: async () => { throw new Error('not in tests'); },
};

/** Downloads nothing: writes a stub file (integration plumbing only; real downloads are tested elsewhere). */
async function stubDownload({ dest, onProgress }) {
  onProgress?.({ phase: 'download', received: 1, total: 1 });
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, 'stub');
  return { path: dest };
}

function setup(t) {
  const root = tempDir(t);
  let detected = null;
  const paths = createPaths(path.join(root, 'userData'));
  const events = [];
  const service = createIntegrationService({
    registry,
    emit: (event, payload) => events.push({ event, payload }),
    ctx: {
      paths,
      steam: { isGameDir: steam.isGameDir, findGame: async () => detected },
      dotnet: fakeDotnet,
      createToolManager: (opts) => createToolManager({ ...opts, download: stubDownload }),
      isPackaged: true,
      appRoot: root,
    },
  });
  const makeGame = (rel, exe) => {
    const dir = path.join(root, rel);
    fs.mkdirSync(path.dirname(path.join(dir, exe)), { recursive: true });
    fs.writeFileSync(path.join(dir, exe), '');
    return dir;
  };
  const setDetected = (dir) => { detected = dir; };
  return { root, paths, service, events, makeGame, setDetected };
}

test('bg3: initial status, game path set/detect/clear', async (t) => {
  const { root, paths, service, makeGame } = setup(t);
  const initial = await service.status('bg3');
  assert.equal(initial.gameId, 'bg3');
  assert.equal(initial.ready, false);
  assert.deepEqual(initial.gamePath, { path: null, source: null, valid: false });
  assert.deepEqual(initial.tools.map((x) => [x.id, x.kind, x.state]), [['bg3-divine', 'tool', 'missing'], ['dotnet-8', 'runtime', 'installed']]);
  assert.deepEqual(initial.modOrganizer, { instanceDir: null, profile: null, profiles: [] });

  await assert.rejects(service.setGamePath('bg3', path.join(root, 'nowhere')), (e) => e.code === 'GAME_PATH_INVALID');
  await assert.rejects(service.setGamePath('bg3', 'relative\\dir'), (e) => e.code === 'GAME_PATH_INVALID');
  const game = makeGame('Baldurs Gate 3', 'bin/bg3.exe');
  const saved = await service.setGamePath('bg3', game);
  assert.deepEqual(saved.gamePath, { path: game, source: 'saved', valid: true });
  assert.equal(JSON.parse(fs.readFileSync(paths.integrationFile('BG3'), 'utf8')).gamePath, game);

  fs.rmSync(path.join(game, 'bin', 'bg3.exe'));
  assert.equal((await service.status('bg3')).gamePath.valid, false, 'an uninstalled game is reported, not forgotten');
  assert.deepEqual((await service.clearGamePath('bg3')).gamePath, { path: null, source: null, valid: false });
});

test('bg3: detection stores the found folder as detected', async (t) => {
  const { service, makeGame, setDetected } = setup(t);
  assert.equal((await service.detectGamePath('bg3')).gamePath.path, null, 'nothing found: nothing stored');
  const game = makeGame('steam/Baldurs Gate 3', 'bin/bg3.exe');
  setDetected(game);
  assert.deepEqual((await service.detectGamePath('bg3')).gamePath, { path: game, source: 'detected', valid: true });
});

test('bg3: Mod Organizer 2 instance is validated and its profiles listed', async (t) => {
  const { root, service } = setup(t);
  const mo2 = path.join(root, 'MO2');
  fs.mkdirSync(path.join(mo2, 'profiles', 'Default'), { recursive: true });
  fs.mkdirSync(path.join(mo2, 'profiles', 'Hardcore'), { recursive: true });
  await assert.rejects(service.setModOrganizer('bg3', mo2), (e) => e.code === 'VALIDATION' && e.details.reason === 'not-mo2-instance');
  fs.writeFileSync(path.join(mo2, 'ModOrganizer.ini'), '[General]\ngameName=Skyrim Special Edition\n');
  await assert.rejects(service.setModOrganizer('bg3', mo2), (e) => e.code === 'VALIDATION' && e.details.reason === 'wrong-game');
  fs.writeFileSync(path.join(mo2, 'ModOrganizer.ini'), "[General]\ngameName=Baldur's Gate 3\nselected_profile=@ByteArray(Hardcore)\n");
  const status = await service.setModOrganizer('bg3', mo2);
  assert.deepEqual(status.modOrganizer, { instanceDir: mo2, profile: 'Hardcore', profiles: ['Default', 'Hardcore'] });
});

test('msc: legacy game path is read, MO2 unsupported, patcher installed into the game', async (t) => {
  const { paths, service, events, makeGame } = setup(t);
  const game = makeGame('My Summer Car', 'mysummercar.exe');
  fs.mkdirSync(paths.toolsDir('MSC'), { recursive: true });
  fs.writeFileSync(paths.legacy.toolsIntegrationFile('MSC'), JSON.stringify({ gamePath: game }));

  const status = await service.status('mysummercar');
  assert.deepEqual(status.gamePath, { path: game, source: 'saved', valid: true });
  assert.equal(status.modOrganizer, undefined);
  assert.deepEqual(status.patcher, { name: 'MSCLoc API', version: '1.1.1', installed: false, installedVersion: null, upToDate: false });
  assert.equal(status.ready, false, 'MscLocTool is required');
  assert.equal(service.supportsModOrganizer('mysummercar'), false);
  assert.throws(() => service.setModOrganizer('mysummercar', game), (e) => e.code === 'UNSUPPORTED');

  const tool = await service.installTool('mysummercar', 'msc-tool');
  assert.equal(tool.state, 'installed');
  assert.ok(events.some((e) => e.event === 'tools:progress' && e.payload.gameId === 'mysummercar' && e.payload.toolId === 'msc-tool' && e.payload.phase === 'download'));
  assert.equal((await service.status('mysummercar')).ready, true);

  const integration = service.integrationFor('mysummercar');
  const after = await integration.installPatcherToGame();
  assert.equal(fs.readFileSync(path.join(game, 'Mods', 'MSCLocAPI.version'), 'utf8'), '1.1.1');
  assert.equal(after.patcher.installed, true);
  assert.equal(after.patcher.installedVersion, '1.1.1');
  assert.equal(after.patcher.upToDate, false, 'the stub file does not have the pinned SHA-256');
  assert.equal((await integration.removePatcherFromGame()).patcher.installed, false);
});

test('tool routing errors', async (t) => {
  const { service } = setup(t);
  await assert.rejects(service.installTool('bg3', 'nope'), (e) => e.code === 'NOT_FOUND');
  await assert.rejects(service.removeTool('bg3', 'dotnet-8'), (e) => e.code === 'UNSUPPORTED');
  assert.throws(() => service.status('skyrim'), (e) => e.code === 'NOT_FOUND');
  assert.equal(service.cancelTool('bg3', 'bg3-divine'), null);
});
