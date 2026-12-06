const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { resolveInside, safeSegment, isUuid, atomicWriteJson, readJson } = require('../../core/fsSafe');
const { tempDir } = require('./helpers');

const ROOT = 'C:\\data\\root';
const isValidation = (err) => err.code === 'VALIDATION';

test('resolveInside keeps normal nested paths', () => {
  assert.equal(resolveInside(ROOT, 'BG3', 'a.json'), 'C:\\data\\root\\BG3\\a.json');
  assert.equal(resolveInside(ROOT, 'BG3/sub/../a.json'), 'C:\\data\\root\\BG3\\a.json');
  assert.equal(resolveInside(ROOT), 'C:\\data\\root');
});

test('resolveInside rejects escapes', () => {
  const attempts = [
    ['..\\..\\x'],
    ['../x'],
    ['BG3', '..', '..', 'x'],
    ['..'],
    ['C:\\Windows\\System32'],
    ['C:\\'],
    ['D:\\x'],
    ['D:x'],
    ['\\\\server\\share\\x'],
    ['\\x'],
    ['/etc/passwd'],
    ['.'],
    [''],
    ['a\0b'],
  ];
  for (const segments of attempts) {
    assert.throws(() => resolveInside(ROOT, ...segments), isValidation, `should reject ${JSON.stringify(segments)}`);
  }
  assert.throws(() => resolveInside(ROOT, 42), isValidation);
  assert.throws(() => resolveInside('', 'a'), isValidation);
});

test('resolveInside does not accept a sibling folder with the same prefix', () => {
  assert.throws(() => resolveInside(ROOT, '..\\root2\\x'), isValidation);
});

test('safeSegment', () => {
  assert.equal(safeSegment('bg3-divine'), 'bg3-divine');
  assert.equal(safeSegment('0b2f4a1e-6c3d-4e8f-9a7b-1c2d3e4f5a6b'), '0b2f4a1e-6c3d-4e8f-9a7b-1c2d3e4f5a6b');
  for (const bad of ['..', '.', 'a/b', 'a\\b', 'a.json', '', 'x'.repeat(81), 'CON', 'nul', 'COM1', null, 5]) {
    assert.throws(() => safeSegment(bad), isValidation, `should reject ${String(bad)}`);
  }
  assert.equal(safeSegment('1.20.4', { pattern: /^[0-9.]+$/ }), '1.20.4');
  assert.throws(() => safeSegment('..', { pattern: /^[0-9.]+$/ }), isValidation);
});

test('isUuid', () => {
  assert.equal(isUuid('0b2f4a1e-6c3d-4e8f-9a7b-1c2d3e4f5a6b'), true);
  assert.equal(isUuid('0B2F4A1E-6C3D-4E8F-9A7B-1C2D3E4F5A6B'), true);
  assert.equal(isUuid('..\\..\\ESCAPED'), false);
  assert.equal(isUuid('0b2f4a1e6c3d4e8f9a7b1c2d3e4f5a6b'), false);
  assert.equal(isUuid(undefined), false);
});

test('atomicWriteJson + readJson round trip, no temp files left', async (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, 'nested', 'settings.json');
  await atomicWriteJson(file, { a: 1 });
  await atomicWriteJson(file, { a: 2, b: [1, 2] });
  assert.deepEqual(await readJson(file, null), { a: 2, b: [1, 2] });
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['settings.json']);
});

test('readJson returns the fallback for missing or unparsable files', async (t) => {
  const dir = tempDir(t);
  assert.equal(await readJson(path.join(dir, 'missing.json'), 'fb'), 'fb');
  const bad = path.join(dir, 'bad.json');
  fs.writeFileSync(bad, '{ not json');
  t.mock.method(console, 'warn', () => {});
  assert.equal(await readJson(bad, null), null);
  const bom = path.join(dir, 'bom.json');
  fs.writeFileSync(bom, '\uFEFF{"x":1}');
  assert.deepEqual(await readJson(bom, null), { x: 1 });
});
