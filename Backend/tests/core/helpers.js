// Shared helpers for Backend/tests/core (not a test file itself).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

/** Fresh temp folder, removed after the test. */
function tempDir(t, prefix = 'ultima-test-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/**
 * Local http server on 127.0.0.1 with a route table: path → (req, res) => void.
 * @returns {Promise<{ base: string, hits: Map<string, number>, close: () => Promise<void> }>}
 */
async function startServer(t, routes) {
  const hits = new Map();
  const sockets = new Set();
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    hits.set(url.pathname, (hits.get(url.pathname) || 0) + 1);
    const route = routes[url.pathname];
    if (route) route(req, res);
    else { res.statusCode = 404; res.end('not found'); }
  });
  server.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const close = () => new Promise((resolve) => {
    for (const s of sockets) s.destroy();
    server.close(() => resolve());
  });
  t.after(close);
  return { base: `http://127.0.0.1:${server.address().port}`, hits, close };
}

/** Route that serves `body` with Content-Length. */
const serve = (body) => (_req, res) => {
  res.writeHead(200, { 'Content-Length': body.length, 'Content-Type': 'application/octet-stream' });
  res.end(body);
};

module.exports = { tempDir, sha256, startServer, serve };
