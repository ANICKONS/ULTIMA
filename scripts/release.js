#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────────────────────
//  scripts/release.js — выпуск новой версии ULTIMA.
//
//    npm run release -- patch                         интерактивно: заголовок и заметки
//    npm run release -- minor --notes notes.md --title "v1.3.0"
//    npm run release -- patch --dry-run               только проверки, без изменений
//    npm run release -- --resume                      продолжить после сбоя сборки/загрузки
//
//  Порядок (каждый шаг начинается, только если предыдущий прошёл):
//    1. Проверки: ветка main, чистое дерево, HEAD не отстаёт от origin/main,
//       тега и релиза этой версии ещё нет, npm test проходит, есть GH_TOKEN.
//    2. Заметки → build/release-notes.md.
//    3. Версия в package.json и package-lock.json, коммит «NEW VERSION: x»,
//       аннотированный тег v<x>, один атомарный push ветки и тега.
//       Тег указывает ровно на коммит, из которого собирается установщик.
//    4. vite build + electron-builder --publish always в ЧЕРНОВИК (EP_DRAFT).
//       Черновик не виден пользователям и не вызывает событий GitHub.
//    5. Проверка, что в черновике есть .exe, .blockmap и latest.yml.
//    6. Один PATCH: заголовок, текст, draft=false. Релиз публикуется один раз,
//       сразу с файлами: автообновление и Discord видят готовый релиз.
//
//  Уже опубликованную версию скрипт не перевыпускает и опубликованные релизы
//  не удаляет. Токен: GH_TOKEN (или GITHUB_TOKEN) со scope `repo`, в .env.
// ─────────────────────────────────────────────────────────────────────────────
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const https = require('https');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const PKG_PATH = path.join(ROOT, 'package.json');
const NOTES_PATH = path.join(ROOT, 'build', 'release-notes.md');
const ENV_PATH = path.join(ROOT, '.env');
const RELEASE_BRANCH = 'main';
const VERSION_FILES = ['package.json', 'package-lock.json'];

// ─── Minimal .env loader (no external deps) ────────────────────────────────
function loadDotEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    for (const rawLine of raw.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const withoutExport = line.replace(/^export\s+/, '');
      const eq = withoutExport.indexOf('=');
      if (eq === -1) continue;
      const key = withoutExport.slice(0, eq).trim();
      let value = withoutExport.slice(eq + 1).trim();
      if ((value.startsWith('"') && value.endsWith('"')) ||
          (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      if (key && process.env[key] === undefined) process.env[key] = value;
    }
  } catch (err) {
    console.warn('[release] failed to read .env:', err?.message);
  }
}
loadDotEnv(ENV_PATH);

// ─── CLI ───────────────────────────────────────────────────────────────────
function parseArgs(argv) {
  const out = { bump: null, notesFile: null, title: null, dryRun: false, resume: false, skipTests: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (['patch', 'minor', 'major'].includes(a.toLowerCase())) out.bump = a.toLowerCase();
    else if (a === '--notes') out.notesFile = argv[++i];
    else if (a === '--title') out.title = argv[++i];
    else if (a === '--dry-run') out.dryRun = true;
    else if (a === '--resume') out.resume = true;
    else if (a === '--skip-tests') out.skipTests = true;
    else throw new Error(`Неизвестный аргумент: ${a}`);
  }
  if (out.bump && out.resume) throw new Error('--resume продолжает уже начатый выпуск, bump с ним не указывается.');
  return out;
}

// ─── Prompt helpers ────────────────────────────────────────────────────────
function ask(rl, question) {
  return new Promise((resolve) => rl.question(question, (a) => resolve(a.trim())));
}

function askMultiline(rl, question) {
  console.log(question);
  console.log('   (Закончи ввод одной строкой с одной точкой ".")');
  const lines = [];
  return new Promise((resolve) => {
    const onLine = (line) => {
      if (line.trim() === '.') {
        rl.off('line', onLine);
        resolve(lines.join('\n'));
        return;
      }
      lines.push(line);
    };
    rl.on('line', onLine);
  });
}

function bumpVersion(current, kind) {
  const [maj, min, pat] = current.split('.').map((n) => parseInt(n, 10) || 0);
  if (kind === 'major') return `${maj + 1}.0.0`;
  if (kind === 'minor') return `${maj}.${min + 1}.0`;
  return `${maj}.${min}.${pat + 1}`;
}

// ─── Process helpers ───────────────────────────────────────────────────────
function git(args) {
  const res = spawnSync('git', args, { cwd: ROOT, encoding: 'utf-8', shell: false });
  return { status: res.status, stdout: (res.stdout || '').trim(), stderr: (res.stderr || '').trim() };
}

function gitOrThrow(args, label) {
  console.log(`    $ git ${args.join(' ')}`);
  const res = spawnSync('git', args, { cwd: ROOT, stdio: 'inherit', shell: false });
  if (res.status !== 0) throw new Error(`${label} завершился с кодом ${res.status}`);
}

function runStep(cmd, args, env = {}) {
  const res = spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32', env: { ...process.env, ...env } });
  if (res.status !== 0) throw new Error(`Шаг завершился с ошибкой: ${cmd} ${args.join(' ')}`);
}

// ─── GitHub API ────────────────────────────────────────────────────────────
function ghRequestOnce({ method, pathUrl, token, body }, redirects = 0) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const headers = {
      'User-Agent': 'ultima-release-script',
      'Accept': 'application/vnd.github+json',
      'Authorization': `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
    };
    if (payload) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(payload);
    }
    const req = https.request({ hostname: 'api.github.com', path: pathUrl, method, headers, timeout: 20000 }, (res) => {
      if ([301, 302, 307, 308].includes(res.statusCode) && res.headers.location && redirects < 3) {
        res.resume();
        const next = new URL(res.headers.location, 'https://api.github.com');
        if (next.hostname !== 'api.github.com') { reject(new Error(`Неожиданный редирект на ${next.hostname}`)); return; }
        resolve(ghRequestOnce({ method, pathUrl: next.pathname + next.search, token, body }, redirects + 1));
        return;
      }
      let resBody = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { resBody += c; });
      res.on('end', () => resolve({ status: res.statusCode, body: resBody }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('timeout')));
    if (payload) req.write(payload);
    req.end();
  });
}

async function ghRequest(opts) {
  let lastErr;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      return await ghRequestOnce(opts);
    } catch (err) {
      lastErr = err;
      if (attempt === 4) break;
      console.warn(`  ⚠ GitHub API, попытка ${attempt}/4: ${err.code || err.message}. Повтор через ${attempt} с...`);
      await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
  throw lastErr;
}

async function ghJson(opts, okStatuses = [200]) {
  const res = await ghRequest(opts);
  if (!okStatuses.includes(res.status)) throw new Error(`GitHub API ${opts.method} ${opts.pathUrl}: HTTP ${res.status} ${res.body.slice(0, 300)}`);
  return res.body ? JSON.parse(res.body) : null;
}

/** All releases with this tag, drafts included (drafts are only visible to an authenticated owner). */
async function findReleases({ token, owner, repo, tag }) {
  const found = [];
  for (let page = 1; page <= 10; page++) {
    const list = await ghJson({ method: 'GET', pathUrl: `/repos/${owner}/${repo}/releases?per_page=100&page=${page}`, token });
    found.push(...list.filter((r) => r.tag_name === tag));
    if (list.length < 100) break;
  }
  return found;
}

// ─── Steps ─────────────────────────────────────────────────────────────────
function readPkg() {
  return JSON.parse(fs.readFileSync(PKG_PATH, 'utf-8'));
}

async function preflight({ opts, token, owner, repo }) {
  const problems = [];
  const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']).stdout;
  if (branch !== RELEASE_BRANCH) problems.push(`текущая ветка «${branch}», выпуск делается из «${RELEASE_BRANCH}»`);

  const dirty = git(['status', '--porcelain']).stdout;
  if (dirty) problems.push(`в рабочей копии есть незакоммиченные изменения:\n${dirty.split('\n').map((l) => `      ${l}`).join('\n')}`);

  console.log('  → git fetch...');
  const fetch = git(['fetch', '--tags', 'origin', RELEASE_BRANCH]);
  if (fetch.status !== 0) problems.push(`git fetch не удался: ${fetch.stderr}`);
  const counts = git(['rev-list', '--left-right', '--count', `HEAD...origin/${RELEASE_BRANCH}`]).stdout.split(/\s+/).map(Number);
  const [ahead, behind] = counts.length === 2 ? counts : [0, 0];
  if (behind > 0) problems.push(`локальная ${RELEASE_BRANCH} отстаёт от origin/${RELEASE_BRANCH} на ${behind} коммит(ов): сначала git pull`);

  const pkg = readPkg();
  const current = pkg.version;
  let version;
  if (opts.resume) {
    version = current;
    const head = git(['rev-parse', 'HEAD']).stdout;
    const tagCommit = git(['rev-list', '-n', '1', `v${version}`]).stdout;
    if (tagCommit !== head) problems.push(`--resume: тег v${version} должен указывать на HEAD (${head.slice(0, 7)}), а указывает на «${tagCommit.slice(0, 7) || 'нет тега'}»`);
    const remoteTag = git(['ls-remote', '--tags', 'origin', `refs/tags/v${version}`]).stdout;
    if (!remoteTag) problems.push(`--resume: тега v${version} нет на GitHub`);
  } else {
    if (!opts.bump) problems.push('не указан тип версии: patch, minor или major');
    version = bumpVersion(current, opts.bump || 'patch');
    if (git(['rev-parse', '-q', '--verify', `refs/tags/v${version}`]).status === 0) problems.push(`локальный тег v${version} уже существует`);
    if (git(['ls-remote', '--tags', 'origin', `refs/tags/v${version}`]).stdout) problems.push(`тег v${version} уже есть на GitHub`);
  }

  if (!token) problems.push('GH_TOKEN (или GITHUB_TOKEN) не найден: пропиши его в .env');
  else {
    try {
      const existing = await findReleases({ token, owner, repo, tag: `v${version}` });
      const published = existing.filter((r) => !r.draft);
      if (published.length) problems.push(`релиз v${version} уже опубликован (${published[0].html_url}); перевыпуск опубликованной версии запрещён`);
      if (!opts.resume && existing.some((r) => r.draft)) problems.push(`есть черновик релиза v${version}: продолжи его через --resume или удали на GitHub`);
    } catch (err) {
      problems.push(`не удалось получить релизы с GitHub: ${err.message}`);
    }
  }

  if (!opts.skipTests && !problems.length) {
    console.log('  → npm test...');
    const t = spawnSync('npm', ['test'], { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' });
    if (t.status !== 0) problems.push('npm test не прошёл');
  }

  return { problems, current, version, ahead };
}

async function readNotes({ opts, version }) {
  if (opts.notesFile) {
    const notes = fs.readFileSync(path.resolve(opts.notesFile), 'utf-8').replace(/\r\n/g, '\n').trim();
    return { title: opts.title || `v${version}`, notes };
  }
  if (opts.resume && fs.existsSync(NOTES_PATH)) {
    const notes = fs.readFileSync(NOTES_PATH, 'utf-8').trim();
    console.log('  ℹ Заметки взяты из build/release-notes.md (--resume).');
    return { title: opts.title || `v${version}`, notes };
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const title = opts.title || (await ask(rl, `Заголовок релиза (по умолчанию "v${version}"): `)) || `v${version}`;
    const notes = (await askMultiline(rl, 'Текст релиза (Markdown):')).trim();
    return { title, notes };
  } finally {
    rl.close();
  }
}

function bumpCommitTagPush(version) {
  console.log(`  → Версия ${version}, коммит, тег и push...`);
  runStep('npm', ['version', version, '--no-git-tag-version', '--allow-same-version']);
  const tag = `v${version}`;
  let committed = false;
  try {
    gitOrThrow(['add', '--', ...VERSION_FILES], 'git add');
    gitOrThrow(['commit', '-m', `NEW VERSION: ${version}`, '--', ...VERSION_FILES], 'git commit');
    committed = true;
    gitOrThrow(['tag', '-a', tag, '-m', `ULTIMA ${tag}`], 'git tag');
    gitOrThrow(['push', '--atomic', 'origin', `HEAD:refs/heads/${RELEASE_BRANCH}`, `refs/tags/${tag}`], 'git push');
  } catch (err) {
    // Nothing reached GitHub (atomic push): undo the local commit and tag, keep the tree as before.
    console.warn(`  ⚠ ${err.message}. Откатываю локальные изменения версии.`);
    git(['tag', '-d', tag]);
    if (committed) git(['reset', '--soft', 'HEAD~1']);
    git(['restore', '--staged', '--worktree', '--', ...VERSION_FILES]);
    throw err;
  }
  console.log(`  ✔ ${tag} → ${git(['rev-parse', '--short', 'HEAD']).stdout}, ветка и тег на GitHub.`);
}

async function waitForDraft({ token, owner, repo, tag, version }) {
  const expected = [`ULTIMA-Setup-${version}.exe`, `ULTIMA-Setup-${version}.exe.blockmap`, 'latest.yml'];
  for (let attempt = 1; attempt <= 20; attempt++) {
    const drafts = (await findReleases({ token, owner, repo, tag })).filter((r) => r.draft);
    if (drafts.length > 1) throw new Error(`найдено ${drafts.length} черновика с тегом ${tag}: оставь один на GitHub и запусти --resume`);
    const draft = drafts[0];
    if (draft) {
      const uploaded = new Set((draft.assets || []).filter((a) => a.state === 'uploaded').map((a) => a.name));
      const missing = expected.filter((n) => !uploaded.has(n));
      if (!missing.length) return draft;
      if (attempt === 20) throw new Error(`в черновике ${tag} нет файлов: ${missing.join(', ')}`);
    } else if (attempt === 20) {
      throw new Error(`черновик ${tag} не найден после сборки`);
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
  throw new Error('unreachable');
}

// ─── Main flow ─────────────────────────────────────────────────────────────
async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const pkg = readPkg();
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  const owner = pkg.build?.publish?.owner;
  const repo = pkg.build?.publish?.repo;
  if (!owner || !repo) throw new Error('В package.json не задан build.publish.owner/repo');

  console.log('\n╭─────────────────────────────────────────────╮');
  console.log('│  ULTIMA — выпуск версии                     │');
  console.log('╰─────────────────────────────────────────────╯');
  console.log(`  Текущая версия: ${pkg.version}, публикация: ${owner}/${repo}${opts.dryRun ? '  [dry-run]' : ''}\n`);

  // 1. Preflight
  const pre = await preflight({ opts, token, owner, repo });
  if (pre.problems.length) {
    console.error('\n✗ Выпуск остановлен, ничего не изменено:');
    for (const p of pre.problems) console.error(`  • ${p}`);
    process.exit(1);
  }
  const version = pre.version;
  const tag = `v${version}`;
  console.log(`\n  ✔ Проверки пройдены. Выпуск ${tag}${pre.ahead ? `, на GitHub уйдут ещё ${pre.ahead} локальных коммита(ов)` : ''}.\n`);

  // 2. Notes
  const { title, notes } = await readNotes({ opts, version });
  const body = notes || '_Без описания._';
  if (opts.dryRun) {
    console.log(`\n[dry-run] Заголовок: ${title}\n[dry-run] Текст:\n${body}\n`);
    console.log(`[dry-run] Дальше были бы: версия ${pre.current} → ${version}, коммит, тег ${tag}, push, сборка в черновик, публикация.`);
    return;
  }
  fs.mkdirSync(path.dirname(NOTES_PATH), { recursive: true });
  fs.writeFileSync(NOTES_PATH, `${body}\n`, 'utf-8');
  console.log('  ✔ build/release-notes.md записан.\n');

  // 3. Version commit + tag + push (skipped on --resume: already on GitHub)
  if (!opts.resume) bumpCommitTagPush(version);

  // 4. Build into a draft
  console.log('\n  → Сборка фронтенда (vite build)...');
  runStep('npx', ['vite', 'build']);
  console.log('\n  → Сборка установщика и загрузка в черновик релиза (electron-builder)...');
  runStep('npx', ['electron-builder', '--win', '--x64', '--publish', 'always'], { EP_DRAFT: 'true', GH_TOKEN: token });

  // 5. Verify the draft
  console.log('\n  → Проверка черновика...');
  const draft = await waitForDraft({ token, owner, repo, tag, version });
  console.log(`  ✔ Черновик ${tag}: ${draft.assets.map((a) => a.name).join(', ')}`);

  // 6. Publish once
  console.log('  → Публикация...');
  const published = await ghJson({
    method: 'PATCH',
    pathUrl: `/repos/${owner}/${repo}/releases/${draft.id}`,
    token,
    body: { name: title, body, draft: false, prerelease: false, make_latest: 'true' },
  });
  console.log(`\n✓ Опубликовано: ${published.html_url}`);
  console.log(`  Тег ${tag} → ${git(['rev-parse', '--short', `${tag}^{commit}`]).stdout}\n`);
}

main().catch((err) => {
  console.error(`\n✗ ${err?.message || err}`);
  console.error('  Если тег уже на GitHub, а сборка или публикация упали: исправь причину и запусти npm run release -- --resume');
  process.exit(1);
});
