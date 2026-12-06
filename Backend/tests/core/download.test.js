const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { downloadFile } = require('../../core/net/download');
const { tempDir, sha256, startServer, serve } = require('./helpers');

const BODY = crypto.randomBytes(200 * 1024);
const OTHER = crypto.randomBytes(BODY.length);
const SHA = sha256(BODY);

/** Route that sends headers + one chunk, then stalls until the socket closes. */
const stallAfterFirstChunk = (_req, res) => {
  res.writeHead(200, { 'Content-Length': BODY.length });
  res.write(BODY.subarray(0, 1024));
};
const stallBeforeBody = (_req, res) => res.writeHead(200, { 'Content-Length': BODY.length });
const redirect = (location) => (_req, res) => { res.writeHead(302, { Location: location }); res.end(); };

async function setup(t) {
  const dir = tempDir(t);
  const server = await startServer(t, {
    '/ok': serve(BODY),
    '/other': serve(OTHER),
    '/short': serve(BODY.subarray(0, 1000)),
    '/chunked-long': (_req, res) => { res.write(BODY); res.end(OTHER); },
    '/stall': stallBeforeBody,
    '/slow': stallAfterFirstChunk,
    '/relative': redirect('/ok'),
    '/to-http-elsewhere': redirect('http://localhost:1/ok'),
    '/loop': redirect('/loop'),
  });
  const dest = path.join(dir, 'file.bin');
  const opts = (urls, extra = {}) => ({
    urls: urls.map((u) => `${server.base}${u}`), dest, sha256: SHA, sizeBytes: BODY.length, allowInsecureLoopback: true, ...extra,
  });
  const noLeftovers = () => assert.equal(fs.existsSync(`${dest}.part`), false, '.part must be removed');
  return { dir, dest, server, opts, noLeftovers };
}

test('success: verified file at dest, progress reported, no .part', async (t) => {
  const { dest, opts, noLeftovers } = await setup(t);
  const phases = new Set();
  const result = await downloadFile(opts(['/ok'], { onProgress: (p) => phases.add(p.phase) }));
  assert.equal(result.sha256, SHA);
  assert.equal(result.size, BODY.length);
  assert.deepEqual(fs.readFileSync(dest), BODY);
  assert.ok(phases.has('download') && phases.has('verify'));
  noLeftovers();
});

test('relative redirect is resolved against the current URL', async (t) => {
  const { dest, opts } = await setup(t);
  const result = await downloadFile(opts(['/relative']));
  assert.match(result.url, /\/ok$/);
  assert.deepEqual(fs.readFileSync(dest), BODY);
});

test('checksum mismatch: CHECKSUM_MISMATCH, nothing written', async (t) => {
  const { dest, opts, noLeftovers } = await setup(t);
  await assert.rejects(downloadFile(opts(['/other'])), (e) => e.code === 'CHECKSUM_MISMATCH');
  assert.equal(fs.existsSync(dest), false);
  noLeftovers();
});

test('size mismatch (announced or streamed): CHECKSUM_MISMATCH', async (t) => {
  const { dest, opts, noLeftovers } = await setup(t);
  await assert.rejects(downloadFile(opts(['/short'])), (e) => e.code === 'CHECKSUM_MISMATCH' && e.details.attempts[0].reason === 'size');
  await assert.rejects(downloadFile(opts(['/chunked-long'])), (e) => e.code === 'CHECKSUM_MISMATCH' && e.details.attempts[0].reason === 'size');
  assert.equal(fs.existsSync(dest), false);
  noLeftovers();
});

test('abort: ABORTED and .part removed', async (t) => {
  const { dest, opts, noLeftovers } = await setup(t);
  const controller = new AbortController();
  // '/slow' sends one chunk and stalls: abort mid-body; '/ok' must not be tried after an abort.
  const pending = downloadFile(opts(['/slow', '/ok'], { signal: controller.signal }));
  setTimeout(() => controller.abort(), 150);
  await assert.rejects(pending, (e) => e.code === 'ABORTED');
  assert.equal(fs.existsSync(dest), false);
  noLeftovers();
  await assert.rejects(downloadFile(opts(['/ok'], { signal: AbortSignal.abort() })), (e) => e.code === 'ABORTED');
});

test('idle timeout: DOWNLOAD_FAILED with reason timeout', async (t) => {
  const { opts, noLeftovers } = await setup(t);
  await assert.rejects(downloadFile(opts(['/stall'], { timeoutMs: 200 })), (e) => e.code === 'DOWNLOAD_FAILED' && e.details.attempts[0].reason === 'timeout');
  await assert.rejects(downloadFile(opts(['/slow'], { timeoutMs: 200 })), (e) => e.code === 'DOWNLOAD_FAILED' && e.details.attempts[0].reason === 'timeout');
  noLeftovers();
});

test('non-https is refused: plain http without the flag, http redirect hop with it', async (t) => {
  const { server, opts } = await setup(t);
  await assert.rejects(downloadFile(opts(['/ok'], { allowInsecureLoopback: false })), (e) => e.code === 'DOWNLOAD_FAILED' && e.details.attempts[0].reason === 'insecure-url');
  assert.equal(server.hits.get('/ok') ?? 0, 0, 'no request may be made over http');
  await assert.rejects(downloadFile(opts(['/to-http-elsewhere'])), (e) => e.code === 'DOWNLOAD_FAILED' && e.details.attempts[0].reason === 'insecure-url');
});

test('too many redirects: DOWNLOAD_FAILED', async (t) => {
  const { server, opts } = await setup(t);
  await assert.rejects(downloadFile(opts(['/loop'])), (e) => e.code === 'DOWNLOAD_FAILED' && e.details.attempts[0].reason === 'too-many-redirects');
  assert.equal(server.hits.get('/loop'), 6);
});

test('falls back to the next url after a failure', async (t) => {
  const { dest, server, opts } = await setup(t);
  const result = await downloadFile(opts(['/missing', '/other', '/ok']));
  assert.match(result.url, /\/ok$/);
  assert.deepEqual(fs.readFileSync(dest), BODY);
  assert.equal(server.hits.get('/missing'), 1);
  assert.equal(server.hits.get('/other'), 1);
});

test('one in-flight download per destination: BUSY', async (t) => {
  const { opts } = await setup(t);
  const controller = new AbortController();
  const first = downloadFile(opts(['/slow'], { signal: controller.signal }));
  await assert.rejects(downloadFile(opts(['/ok'])), (e) => e.code === 'BUSY');
  controller.abort();
  await assert.rejects(first, (e) => e.code === 'ABORTED');
  await downloadFile(opts(['/ok']));
});

test('invalid options are rejected before any request', async () => {
  await assert.rejects(downloadFile({ urls: [], dest: 'C:\\x', sha256: SHA, sizeBytes: 1 }), (e) => e.code === 'VALIDATION');
  await assert.rejects(downloadFile({ urls: ['https://x'], dest: 'relative', sha256: SHA, sizeBytes: 1 }), (e) => e.code === 'VALIDATION');
  await assert.rejects(downloadFile({ urls: ['https://x'], dest: 'C:\\x', sha256: 'abc', sizeBytes: 1 }), (e) => e.code === 'VALIDATION');
});
