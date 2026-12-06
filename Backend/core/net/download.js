// ─────────────────────────────────────────────────────────────────────────────
//  core/net/download.js — the only file downloader of the app.
//
//  Guarantees: https on every hop (redirects followed manually, max 5,
//  relative Location resolved against the current URL), connection/idle
//  timeout, cancellation, `<dest>.part` while streaming, streaming SHA-256,
//  exact size check, atomic rename, `.part` removed on any failure, next
//  source tried on failure, one in-flight download per destination.
// ─────────────────────────────────────────────────────────────────────────────
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const https = require('node:https');
const crypto = require('node:crypto');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { AppError } = require('../errors');
const { renameWithRetry, removeBestEffort } = require('../fsSafe');

const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_REDIRECTS = 5;
const PROGRESS_INTERVAL_MS = 100;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const SHA256_RE = /^[0-9a-f]{64}$/;

const inflight = new Set();

function fail(message, details) {
  return new AppError('DOWNLOAD_FAILED', message, details);
}

/** Parse `raw` and allow only https (or http://127.0.0.1 when explicitly permitted for tests). */
function parseAllowedUrl(raw, allowInsecureLoopback) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw fail(`Invalid URL: ${raw}`, { reason: 'invalid-url', url: String(raw) });
  }
  const loopbackHttp = allowInsecureLoopback && url.protocol === 'http:' && url.hostname === '127.0.0.1';
  if ((url.protocol !== 'https:' && !loopbackHttp) || url.username || url.password) {
    throw fail(`Refusing non-https URL: ${url.href}`, { reason: 'insecure-url', url: url.href });
  }
  return url;
}

function request(url, { signal, timeoutMs, state }) {
  return new Promise((resolve, reject) => {
    const mod = url.protocol === 'https:' ? https : http;
    const req = mod.request(url, {
      method: 'GET',
      headers: { 'User-Agent': 'ULTIMA', Accept: '*/*' },
      agent: false, // no pooled sockets: the idle timeout below always belongs to this request
      signal,
    }, resolve);
    // Socket inactivity, both while connecting and while the body streams.
    req.setTimeout(timeoutMs, () => {
      state.timedOut = true;
      req.destroy(new Error(`No data for ${timeoutMs} ms`));
    });
    req.on('error', reject);
    req.end();
  });
}

async function openResponse(startUrl, options) {
  let current = startUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const url = parseAllowedUrl(current, options.allowInsecureLoopback);
    const res = await request(url, options);
    if (REDIRECT_STATUSES.has(res.statusCode)) {
      res.destroy(); // body not needed; agent:false so the socket is not reused
      const location = res.headers.location;
      if (!location) throw fail('Redirect without Location', { reason: 'bad-redirect', url: url.href });
      current = new URL(location, url).href;
      continue;
    }
    if (res.statusCode !== 200) {
      res.destroy(); // body not needed; agent:false so the socket is not reused
      throw fail(`HTTP ${res.statusCode} for ${url.href}`, { reason: 'http-status', status: res.statusCode, url: url.href });
    }
    return { res, finalUrl: url.href };
  }
  throw fail(`Too many redirects from ${startUrl}`, { reason: 'too-many-redirects', url: startUrl });
}

function normalizeError(err, { signal, state, url }) {
  if (signal?.aborted) return new AppError('ABORTED', 'Download cancelled', { url });
  if (err instanceof AppError) return err;
  if (state.timedOut) return fail(`Download timed out: ${url}`, { reason: 'timeout', url });
  return fail(`Download failed: ${err?.message || err}`, { reason: 'network', url, cause: err?.code || null });
}

async function downloadOnce(url, { dest, sha256, sizeBytes, signal, onProgress, timeoutMs, allowInsecureLoopback }) {
  const part = `${dest}.part`;
  const state = { timedOut: false };
  try {
    const { res, finalUrl } = await openResponse(url, { signal, timeoutMs, allowInsecureLoopback, state });
    const announced = res.headers['content-length'] !== undefined ? Number(res.headers['content-length']) : null;
    if (announced !== null && announced !== sizeBytes) {
      res.destroy();
      throw new AppError('CHECKSUM_MISMATCH', `Unexpected size ${announced}, expected ${sizeBytes}`, {
        reason: 'size', expected: sizeBytes, actual: announced, url: finalUrl,
      });
    }
    const hash = crypto.createHash('sha256');
    let received = 0;
    let lastReport = 0;
    const report = (phase, force) => {
      const now = Date.now();
      if (!onProgress || (!force && now - lastReport < PROGRESS_INTERVAL_MS)) return;
      lastReport = now;
      onProgress({ phase, received, total: sizeBytes });
    };
    const meter = new Transform({
      transform(chunk, _encoding, callback) {
        received += chunk.length;
        if (received > sizeBytes) {
          callback(new AppError('CHECKSUM_MISMATCH', `Body exceeds expected size ${sizeBytes}`, {
            reason: 'size', expected: sizeBytes, actual: received, url: finalUrl,
          }));
          return;
        }
        hash.update(chunk);
        report('download', false);
        callback(null, chunk);
      },
    });
    report('download', true);
    await pipeline(res, meter, fs.createWriteStream(part), { signal });
    report('download', true);
    report('verify', true);
    if (received !== sizeBytes) {
      throw new AppError('CHECKSUM_MISMATCH', `Downloaded ${received} bytes, expected ${sizeBytes}`, {
        reason: 'size', expected: sizeBytes, actual: received, url: finalUrl,
      });
    }
    const actual = hash.digest('hex');
    if (actual !== sha256) {
      throw new AppError('CHECKSUM_MISMATCH', 'SHA-256 of the downloaded file does not match', {
        reason: 'sha256', expected: sha256, actual, url: finalUrl,
      });
    }
    await renameWithRetry(part, dest);
    return { path: dest, url: finalUrl, size: received, sha256: actual };
  } catch (err) {
    await removeBestEffort(part);
    throw normalizeError(err, { signal, state, url });
  }
}

function validateOptions({ urls, dest, sha256, sizeBytes }) {
  if (!Array.isArray(urls) || urls.length === 0 || urls.some((u) => typeof u !== 'string')) {
    throw new AppError('VALIDATION', 'downloadFile: urls must be a non-empty array of strings');
  }
  if (typeof dest !== 'string' || !path.isAbsolute(dest)) {
    throw new AppError('VALIDATION', 'downloadFile: dest must be an absolute path');
  }
  if (typeof sha256 !== 'string' || !SHA256_RE.test(sha256)) {
    throw new AppError('VALIDATION', 'downloadFile: sha256 must be 64 lowercase hex characters');
  }
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes <= 0) {
    throw new AppError('VALIDATION', 'downloadFile: sizeBytes must be a positive integer');
  }
}

/**
 * Download a pinned artifact to `dest`, trying `urls` in order.
 * @param {{ urls: string[], dest: string, sha256: string, sizeBytes: number,
 *           signal?: AbortSignal, timeoutMs?: number, allowInsecureLoopback?: boolean,
 *           onProgress?: (p: { phase: 'download'|'verify', received: number, total: number }) => void }} options
 * @returns {Promise<{ path: string, url: string, size: number, sha256: string }>}
 * @throws {AppError} DOWNLOAD_FAILED | CHECKSUM_MISMATCH | ABORTED | BUSY | VALIDATION
 */
async function downloadFile(options) {
  validateOptions(options);
  const { urls, dest, signal, timeoutMs = DEFAULT_TIMEOUT_MS } = options;
  const key = path.resolve(dest).toLowerCase();
  if (inflight.has(key)) throw new AppError('BUSY', 'This file is already being downloaded', { dest });
  inflight.add(key);
  try {
    await fs.promises.mkdir(path.dirname(dest), { recursive: true });
    const attempts = [];
    for (const url of urls) {
      if (signal?.aborted) throw new AppError('ABORTED', 'Download cancelled', { url });
      try {
        return await downloadOnce(url, { ...options, timeoutMs });
      } catch (err) {
        if (err.code === 'ABORTED') throw err;
        attempts.push({ url, code: err.code, message: err.message, reason: err.details?.reason || null });
      }
    }
    const integrity = attempts.some((a) => a.code === 'CHECKSUM_MISMATCH');
    const last = attempts[attempts.length - 1];
    throw new AppError(integrity ? 'CHECKSUM_MISMATCH' : 'DOWNLOAD_FAILED', last.message, { attempts });
  } finally {
    inflight.delete(key);
  }
}

module.exports = { downloadFile, parseAllowedUrl };
