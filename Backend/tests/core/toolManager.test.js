const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const AdmZip = require('adm-zip');
const { createToolManager } = require('../../core/tools/toolManager');
const { tempDir, sha256, startServer, serve } = require('./helpers');

function buildZip(entries) {
  const zip = new AdmZip();
  for (const [name, content] of Object.entries(entries)) zip.addFile(name, Buffer.from(content));
  return zip.toBuffer();
}

const ZIP = buildZip({
  'Packed/Tools/Tool.exe': 'fake exe',
  'Packed/Tools/lib/Helper.dll': 'fake dll',
  'Packed/Other/readme.txt': 'not part of the tool',
  'root.txt': 'not part of the tool',
});
const SINGLE = Buffer.from('single file tool');

async function setup(t, extraRoutes = {}) {
  const toolsRoot = path.join(tempDir(t), 'Tools', 'TEST');
  const server = await startServer(t, { '/tool.zip': serve(ZIP), '/tool.dll': serve(SINGLE), ...extraRoutes });
  const manager = createToolManager({ toolsRoot, downloadOptions: { allowInsecureLoopback: true } });
  const archiveManifest = (version = '1.0.0', overrides = {}) => ({
    id: 'test-tool', name: 'Test Tool', kind: 'tool', required: true, version,
    sources: [`${server.base}/tool.zip`], sha256: sha256(ZIP), sizeBytes: ZIP.length,
    archive: { type: 'zip', subdir: 'Packed/Tools/' }, entry: 'Tool.exe', description: 'test',
    ...overrides,
  });
  const singleManifest = {
    id: 'single-tool', name: 'Single', kind: 'tool', required: false, version: '2.1.0',
    sources: [`${server.base}/tool.dll`], sha256: sha256(SINGLE), sizeBytes: SINGLE.length,
    archive: null, fileName: 'Single.dll',
  };
  return { toolsRoot, server, manager, archiveManifest, singleManifest };
}

test('archive tool: install → installed, only the subdir is extracted', async (t) => {
  const { toolsRoot, manager, archiveManifest } = await setup(t);
  const m = archiveManifest();
  assert.equal((await manager.status(m)).state, 'missing');
  const phases = new Set();
  const status = await manager.install(m, { onProgress: (p) => phases.add(p.phase) });
  assert.deepEqual(status, {
    id: 'test-tool', name: 'Test Tool', kind: 'tool', required: true, version: '1.0.0',
    installedVersion: '1.0.0', state: 'installed', sizeBytes: ZIP.length, description: 'test',
  });
  assert.deepEqual([...phases].sort(), ['download', 'extract', 'install', 'verify']);
  const versionDir = path.join(toolsRoot, 'test-tool', '1.0.0');
  assert.deepEqual(fs.readdirSync(versionDir).sort(), ['Tool.exe', 'lib']);
  assert.equal(fs.readFileSync(path.join(versionDir, 'lib', 'Helper.dll'), 'utf8'), 'fake dll');
  assert.equal(await manager.resolve(m), path.join(versionDir, 'Tool.exe'));
  const record = JSON.parse(fs.readFileSync(path.join(toolsRoot, 'test-tool', 'installed.json'), 'utf8'));
  assert.equal(record.version, '1.0.0');
  assert.equal(record.sha256, m.sha256);
  assert.deepEqual(record.files, ['Tool.exe', 'lib/Helper.dll']);
  assert.ok(!Number.isNaN(Date.parse(record.installedAt)));
  assert.deepEqual(fs.readdirSync(path.join(toolsRoot, 'test-tool')).sort(), ['1.0.0', 'installed.json'], 'no .download/.partial left');
});

test('version bump → update; installing it removes the old version', async (t) => {
  const { toolsRoot, manager, archiveManifest } = await setup(t);
  await manager.install(archiveManifest('1.0.0'));
  const v2 = archiveManifest('2.0.0');
  const status = await manager.status(v2);
  assert.equal(status.state, 'update');
  assert.equal(status.installedVersion, '1.0.0');
  assert.match(await manager.resolve(v2), /1\.0\.0[\\/]Tool\.exe$/, 'an older install stays usable');
  assert.equal((await manager.install(v2)).state, 'installed');
  assert.deepEqual(fs.readdirSync(path.join(toolsRoot, 'test-tool')).sort(), ['2.0.0', 'installed.json']);
});

test('deleted entry or broken installed.json → corrupt; reinstall repairs', async (t) => {
  const { toolsRoot, manager, archiveManifest } = await setup(t);
  const m = archiveManifest();
  await manager.install(m);
  fs.rmSync(path.join(toolsRoot, 'test-tool', '1.0.0', 'Tool.exe'));
  assert.equal((await manager.status(m)).state, 'corrupt');
  await assert.rejects(manager.resolve(m), (e) => e.code === 'TOOL_MISSING');
  assert.equal((await manager.install(m)).state, 'installed');
  assert.equal((await manager.status({ ...m, sha256: 'f'.repeat(64) })).state, 'corrupt', 'same version, other artifact');
  fs.rmSync(path.join(toolsRoot, 'test-tool', '1.0.0', 'lib', 'Helper.dll'));
  assert.equal((await manager.status(m)).state, 'corrupt', 'any listed file missing');
  fs.writeFileSync(path.join(toolsRoot, 'test-tool', 'installed.json'), '{"version": 5}');
  assert.equal((await manager.status(m)).state, 'corrupt');
});

test('remove → missing, files deleted', async (t) => {
  const { toolsRoot, manager, archiveManifest } = await setup(t);
  const m = archiveManifest();
  await manager.install(m);
  assert.equal((await manager.remove(m)).state, 'missing');
  assert.equal(fs.existsSync(path.join(toolsRoot, 'test-tool')), false);
  await assert.rejects(manager.resolve(m), (e) => e.code === 'TOOL_MISSING');
});

test('single-file tool is stored as fileName', async (t) => {
  const { toolsRoot, manager, singleManifest } = await setup(t);
  assert.equal((await manager.install(singleManifest)).state, 'installed');
  const file = path.join(toolsRoot, 'single-tool', '2.1.0', 'Single.dll');
  assert.deepEqual(fs.readFileSync(file), SINGLE);
  assert.equal(await manager.resolve(singleManifest), file);
});

test('a second install of the same tool is BUSY; status shows installing', async (t) => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const { manager, archiveManifest } = await setup(t, {
    '/gated.zip': (req, res) => gate.then(() => serve(ZIP)(req, res)),
  });
  const m = archiveManifest('1.0.0', { sources: [archiveManifest().sources[0].replace('/tool.zip', '/gated.zip')] });
  const first = manager.install(m);
  assert.equal((await manager.status(m)).state, 'installing');
  await assert.rejects(manager.install(m), (e) => e.code === 'BUSY');
  await assert.rejects(manager.remove(m), (e) => e.code === 'BUSY');
  release();
  assert.equal((await first).state, 'installed');
});

test('checksum failure leaves nothing installed', async (t) => {
  const { toolsRoot, manager, archiveManifest } = await setup(t);
  const m = archiveManifest('1.0.0', { sha256: 'a'.repeat(64) });
  await assert.rejects(manager.install(m), (e) => e.code === 'CHECKSUM_MISMATCH');
  assert.equal((await manager.status(m)).state, 'missing');
  assert.deepEqual(fs.existsSync(path.join(toolsRoot, 'test-tool')) ? fs.readdirSync(path.join(toolsRoot, 'test-tool')) : [], []);
});

test('archive entries escaping the target are rejected (zip slip)', async (t) => {
  const evil = buildZip({ 'Packed/Tools/Tool.exe': 'x' });
  const zip = new AdmZip(evil);
  zip.getEntry('Packed/Tools/Tool.exe').entryName = 'Packed/Tools/../../../escaped.txt';
  zip.addFile('Packed/Tools/Tool.exe', Buffer.from('x'));
  const body = zip.toBuffer();
  const { toolsRoot, manager, archiveManifest, server } = await setup(t, { '/evil.zip': serve(body) });
  const m = archiveManifest('1.0.0', { sources: [`${server.base}/evil.zip`], sha256: sha256(body), sizeBytes: body.length });
  await assert.rejects(manager.install(m), (e) => e.code === 'VALIDATION');
  const outside = path.resolve(toolsRoot, 'test-tool', '1.0.0.partial', '..', '..', '..', 'escaped.txt');
  assert.equal(fs.existsSync(outside), false);
  assert.equal((await manager.status(m)).state, 'missing');
});

test('malformed manifests are refused', async (t) => {
  const { manager, archiveManifest } = await setup(t);
  await assert.rejects(manager.status({ ...archiveManifest(), id: '../x' }), (e) => e.code === 'INTERNAL');
  await assert.rejects(manager.status({ ...archiveManifest(), version: '../1' }), (e) => e.code === 'INTERNAL');
  await assert.rejects(manager.status({ ...archiveManifest(), sha256: 'nope' }), (e) => e.code === 'INTERNAL');
});
