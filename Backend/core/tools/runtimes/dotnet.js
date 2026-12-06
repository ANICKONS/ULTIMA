// ─────────────────────────────────────────────────────────────────────────────
//  core/tools/runtimes/dotnet.js — detect / install a .NET shared framework.
//
//  Detection: `dotnet --list-runtimes` (async, with timeout), then a scan of
//  %ProgramFiles%\dotnet\shared\<framework>\<major>.* sub-folders. Results are
//  cached per framework+major until invalidate(). Installation goes through
//  winget with an exit-code check and a fresh detection afterwards.
// ─────────────────────────────────────────────────────────────────────────────
const fs = require('node:fs');
const path = require('node:path');
const { AppError } = require('../../errors');
const { runTool } = require('../../process');
const { toToolStatus } = require('../manifest');

const LIST_TIMEOUT_MS = 10_000;
const INSTALL_TIMEOUT_MS = 20 * 60 * 1000;
const DEFAULT_FRAMEWORK = 'Microsoft.NETCore.App';
// winget: UPDATE_NOT_APPLICABLE and PACKAGE_ALREADY_INSTALLED mean "already there",
// a success for us. Compared as unsigned 32-bit values.
const WINGET_OK_EXIT_CODES = new Set([0, 0x8A15002B, 0x8A150061]);

const cache = new Map();
const installing = new Set();

/**
 * Parse `dotnet --list-runtimes` output.
 * @param {string} text
 * @returns {Array<{ framework: string, version: string, dir: string }>}
 */
function parseListRuntimes(text) {
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = /^(\S+)\s+(\d+\.\d+\.\d+\S*)\s+\[(.+)\]\s*$/.exec(line.trim());
    if (m) out.push({ framework: m[1], version: m[2], dir: m[3] });
  }
  return out;
}

function compareVersions(a, b) {
  const pa = a.split(/[.-]/).map((n) => parseInt(n, 10) || 0);
  const pb = b.split(/[.-]/).map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  }
  return 0;
}

const matchesMajor = (version, major) => new RegExp(`^${major}\\.\\d+\\.\\d+`).test(version);

async function listViaCli(framework, major) {
  try {
    const { stdout } = await runTool('dotnet', ['--list-runtimes'], { timeoutMs: LIST_TIMEOUT_MS });
    return parseListRuntimes(stdout)
      .filter((r) => r.framework === framework && matchesMajor(r.version, major))
      .map((r) => r.version);
  } catch {
    return []; // no dotnet host on PATH (or it failed): fall back to the folder scan
  }
}

async function listViaFolders(framework, major) {
  const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
  const dir = path.join(programFiles, 'dotnet', 'shared', framework);
  try {
    const entries = await fs.promises.readdir(dir, { withFileTypes: true });
    return entries.filter((e) => e.isDirectory() && matchesMajor(e.name, major)).map((e) => e.name);
  } catch {
    return []; // folder absent: framework not installed machine-wide
  }
}

async function detect(framework, major) {
  let versions = await listViaCli(framework, major);
  if (!versions.length) versions = await listViaFolders(framework, major);
  versions.sort(compareVersions);
  return versions.length ? versions[versions.length - 1] : null;
}

function runtimeManifest({ framework = DEFAULT_FRAMEWORK, major = 8, id, name, description, required } = {}) {
  return {
    id: id || `dotnet-${major}`,
    name: name || `.NET ${major} Runtime`,
    kind: 'runtime',
    required: required !== false,
    version: `${major}.0`,
    sizeBytes: null,
    description: description || '',
    framework,
    major,
  };
}

/**
 * Status of a .NET shared framework as a ToolStatus of kind 'runtime'.
 * @param {{ framework?: string, major?: number, id?: string, name?: string, description?: string, required?: boolean }} spec
 * @returns {Promise<import('../manifest').ToolStatus>}
 */
async function checkDotnet(spec = {}) {
  const manifest = runtimeManifest(spec);
  const key = `${manifest.framework}@${manifest.major}`;
  if (!cache.has(key)) cache.set(key, detect(manifest.framework, manifest.major));
  const installedVersion = await cache.get(key);
  const state = installing.has(manifest.major) ? 'installing' : installedVersion ? 'installed' : 'missing';
  return toToolStatus(manifest, { state, installedVersion });
}

/** Forget cached detection results (call after an install outside the app). */
function invalidate() {
  cache.clear();
}

/**
 * Install the .NET runtime `major` via winget, then re-check.
 * @param {number} major
 * @param {{ signal?: AbortSignal, spec?: object }} [options] `spec` as in checkDotnet
 * @returns {Promise<import('../manifest').ToolStatus>}
 * @throws {AppError} BUSY | TOOL_MISSING (no winget) | TOOL_FAILED | RUNTIME_MISSING | ABORTED
 */
async function installDotnet(major, { signal, spec = {} } = {}) {
  if (!Number.isInteger(major) || major < 6 || major > 99) throw new AppError('VALIDATION', 'Invalid .NET major version');
  if (installing.has(major)) throw new AppError('BUSY', `.NET ${major} is already being installed`);
  installing.add(major);
  try {
    await runTool('winget', [
      'install', '--id', `Microsoft.DotNet.Runtime.${major}`, '-e', '--silent',
      '--accept-package-agreements', '--accept-source-agreements',
    ], { timeoutMs: INSTALL_TIMEOUT_MS, signal });
  } catch (err) {
    const exitCode = err.code === 'TOOL_FAILED' ? err.details?.exitCode : null;
    const okExit = typeof exitCode === 'number' && WINGET_OK_EXIT_CODES.has(exitCode >>> 0);
    if (!okExit) throw err;
  } finally {
    installing.delete(major);
    invalidate();
  }
  const status = await checkDotnet({ ...spec, major, framework: spec.framework || DEFAULT_FRAMEWORK });
  if (status.state !== 'installed') {
    throw new AppError('RUNTIME_MISSING', `.NET ${major} is still not detected after installation`, { runtime: 'dotnet', major });
  }
  return status;
}

module.exports = { checkDotnet, installDotnet, invalidate, parseListRuntimes };
