const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createPaths } = require('../../core/paths');
const { createProjectStore } = require('../../services/projects/projectStore');
const { tempDir } = require('./helpers');

const GAME = { id: 'bg3', folder: 'BG3' };
const ID = '0b2f4a1e-6c3d-4e8f-9a7b-1c2d3e4f5a6b';

/** A record as written by the 1.x projectManager (normalizer.js, schema v3). */
const legacyRecord = {
  schemaVersion: 3,
  id: ID,
  name: 'Homebrew Spells',
  author: 'someone',
  workspaceDirName: 'HomebrewSpells_ab12',
  pakPath: 'D:\\Mods\\HomebrewSpells.pak',
  targetLanguage: 'ru',
  game: 'bg3',
  translations: {
    h1: 'Огненный шар',
    h2: 'Щит',
    h3: '',
    h4: '   ',
    name: 'Домашние заклинания',
    author: 'translator',
    uuid: '11111111-2222-3333-4444-555555555555',
    description: 'описание',
    _bookmarks: { h1: true },
    _hidden: { h2: true },
    _techOverride: {},
  },
  createdAt: 1767225600000,
  updatedAt: 1767312000000,
  lastModified: 1767312000000,
};

function writeRecord(dir, fileName, data) {
  fs.writeFileSync(path.join(dir, fileName), typeof data === 'string' ? data : JSON.stringify(data));
}

test('lists a legacy record as ProjectSummary', async (t) => {
  const paths = createPaths(tempDir(t));
  const dir = paths.workspaceDir('BG3');
  fs.mkdirSync(dir, { recursive: true });
  writeRecord(dir, `${ID}.json`, legacyRecord);
  const list = await createProjectStore({ paths }).list(GAME);
  assert.deepEqual(list, [{
    id: ID,
    gameId: 'bg3',
    name: 'Homebrew Spells',
    sourceFile: 'HomebrewSpells.pak',
    targetLanguage: 'ru',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    stats: { total: null, translated: 2 },
  }]);
});

test('invalid ids, mismatched ids, broken files and folders are skipped', async (t) => {
  const paths = createPaths(tempDir(t));
  const dir = paths.workspaceDir('BG3');
  fs.mkdirSync(path.join(dir, 'HomebrewSpells_ab12'), { recursive: true }); // a mod working folder
  t.mock.method(console, 'warn', () => {});
  writeRecord(dir, `${ID}.json`, legacyRecord);
  writeRecord(dir, 'bad id.json', { ...legacyRecord, id: 'bad id' });
  writeRecord(dir, 'escape.json', { ...legacyRecord, id: '..\\..\\..\\ESCAPED' });
  writeRecord(dir, 'other.json', { ...legacyRecord, id: '9b2f4a1e-6c3d-4e8f-9a7b-1c2d3e4f5a6b' });
  writeRecord(dir, 'broken.json', '{ not json');
  writeRecord(dir, 'array.json', '[1,2]');
  writeRecord(dir, 'notes.txt', 'ignored');
  const list = await createProjectStore({ paths }).list(GAME);
  assert.deepEqual(list.map((p) => p.id), [ID]);
});

test('records without name/dates fall back to the file name and mtime; stored totals are used', async (t) => {
  const paths = createPaths(tempDir(t));
  const dir = paths.workspaceDir('BG3');
  fs.mkdirSync(dir, { recursive: true });
  const id = 'abc-123';
  writeRecord(dir, `${id}.json`, { id, pakPath: 'C:\\x\\Cool Mod.pak', translations: { a: 'b' }, totalStrings: 10, targetLanguage: 'XX!' });
  const [summary] = await createProjectStore({ paths }).list(GAME);
  assert.equal(summary.name, 'Cool Mod');
  assert.equal(summary.sourceFile, 'Cool Mod.pak');
  assert.equal(summary.targetLanguage, 'ru');
  assert.deepEqual(summary.stats, { total: 10, translated: 1 });
  assert.ok(!Number.isNaN(Date.parse(summary.createdAt)));
});

test('missing workspace folder yields an empty list', async (t) => {
  const paths = createPaths(tempDir(t));
  assert.deepEqual(await createProjectStore({ paths }).list({ id: 'mysummercar', folder: 'MSC' }), []);
});
