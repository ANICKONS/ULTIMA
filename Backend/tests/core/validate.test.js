const test = require('node:test');
const assert = require('node:assert/strict');
const contract = require('../../core/ipc/contract');
const { validatePayload, validateValue } = require('../../core/ipc/validate');
const { createIpcRegistry } = require('../../core/ipc/register');

const ctx = { isGameId: (id) => id === 'bg3' || id === 'mysummercar' };
const isValidation = (err) => err.code === 'VALIDATION';
const schema = (channel) => contract.invoke[channel];

test('valid payloads pass and are copied', () => {
  assert.deepEqual(validatePayload(schema('tools:install'), { gameId: 'bg3', toolId: 'bg3-divine' }, ctx), { gameId: 'bg3', toolId: 'bg3-divine' });
  assert.equal(validatePayload(schema('app:info'), undefined, ctx), null);
  assert.equal(validatePayload(schema('app:info'), {}, ctx), null);
});

test('unknown keys are rejected, at every level', () => {
  assert.throws(() => validatePayload(schema('integration:status'), { gameId: 'bg3', extra: 1 }, ctx), isValidation);
  assert.throws(() => validatePayload(schema('settings:update'), { patch: { general: { hacked: true } } }, ctx), isValidation);
  assert.throws(() => validatePayload(schema('settings:update'), { patch: { other: {} } }, ctx), isValidation);
  assert.throws(() => validatePayload(schema('settings:update'), { patch: { general: { dock: { left: true } } } }, ctx), isValidation);
  assert.throws(() => validatePayload(schema('app:info'), { a: 1 }, ctx), isValidation);
});

test('missing, mistyped and non-object payloads are rejected', () => {
  assert.throws(() => validatePayload(schema('integration:status'), {}, ctx), isValidation);
  assert.throws(() => validatePayload(schema('integration:status'), undefined, ctx), isValidation);
  assert.throws(() => validatePayload(schema('integration:status'), ['bg3'], ctx), isValidation);
  assert.throws(() => validatePayload(schema('tools:install'), { gameId: 'bg3', toolId: '../x' }, ctx), isValidation);
  assert.throws(() => validatePayload(schema('settings:update'), { patch: { general: { sidebarCollapsed: 'yes' } } }, ctx), isValidation);
  assert.throws(() => validatePayload(schema('settings:update'), { patch: { general: { appLanguage: 'de' } } }, ctx), isValidation);
});

test('gameId is checked against the registry', () => {
  assert.throws(() => validatePayload(schema('projects:list'), { gameId: 'skyrim' }, ctx), isValidation);
  assert.throws(() => validatePayload(schema('projects:list'), { gameId: '../../DICT' }, ctx), isValidation);
  assert.throws(() => validatePayload(schema('projects:list'), { gameId: 7 }, ctx), isValidation);
  const patch = validatePayload(schema('settings:update'), { patch: { general: { selectedGame: null } } }, ctx);
  assert.deepEqual(patch, { patch: { general: { selectedGame: null } } });
  assert.throws(() => validatePayload(schema('settings:update'), { patch: { general: { selectedGame: 'x' } } }, ctx), isValidation);
});

test('url: https and allowlisted hosts only', () => {
  const ok = ['https://github.com/ANICKON-PRO', 'https://discord.gg/SeP8GH55mJ', 'https://www.nexusmods.com/profile/ANICKON', 'https://boosty.to/anickon', 'https://ko-fi.com/x', 'https://discord.com/invite/x', 'https://nexusmods.com/'];
  for (const url of ok) assert.equal(validateValue('url', url, ctx), new URL(url).href);
  const bad = [
    'http://github.com/x',
    'file:///C:/Windows/System32/calc.exe',
    'javascript:alert(1)',
    'https://evil.com/',
    'https://github.com.evil.com/',
    'https://evil.github.com/',
    'https://user:pass@github.com/',
    'github.com',
    '',
    42,
    `https://github.com/${'a'.repeat(3000)}`,
  ];
  for (const url of bad) assert.throws(() => validateValue('url', url, ctx), isValidation, `should reject ${String(url).slice(0, 40)}`);
});

test('register: only contract channels, payload validated, envelope returned', async () => {
  const handlers = new Map();
  const ipcMain = { handle: (ch, fn) => handlers.set(ch, fn), on: () => {} };
  let trusted = true;
  const ipc = createIpcRegistry({ ipcMain, ctx, isTrustedSender: () => trusted });
  assert.throws(() => ipc.register('fs:deleteEverything', () => {}), (e) => e.code === 'INTERNAL');
  ipc.register('integration:status', ({ gameId }) => ({ gameId }));
  assert.throws(() => ipc.register('integration:status', () => {}), (e) => e.code === 'INTERNAL');
  const call = handlers.get('integration:status');
  assert.deepEqual(await call({}, { gameId: 'bg3' }), { ok: true, data: { gameId: 'bg3' } });
  const bad = await call({}, { gameId: 'nope' });
  assert.equal(bad.ok, false);
  assert.equal(bad.error.code, 'VALIDATION');
  trusted = false;
  assert.equal((await call({}, { gameId: 'bg3' })).error.code, 'VALIDATION');
  assert.throws(() => ipc.assertAllRegistered(), (e) => e.code === 'INTERNAL');
});

test('contract lists are disjoint and well formed', () => {
  const invoke = Object.keys(contract.invoke);
  for (const name of [...invoke, ...contract.send, ...contract.events]) assert.match(name, /^[a-z]+:[A-Za-z]+$/);
  assert.equal(new Set([...invoke, ...contract.send]).size, invoke.length + contract.send.length);
});
