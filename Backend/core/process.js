// ─────────────────────────────────────────────────────────────────────────────
//  core/process.js — run an external tool without a shell.
//
//  Arguments are passed as an array (never concatenated into a command line),
//  every run has a timeout, and failures become typed AppErrors:
//    ABORTED          the caller's AbortSignal fired
//    TOOL_MISSING     the executable does not exist (ENOENT)
//    RUNTIME_MISSING  the .NET host could not start the app
//    TOOL_FAILED      non-zero exit, timeout, output too large, ...
// ─────────────────────────────────────────────────────────────────────────────
const { execFile } = require('node:child_process');
const { AppError } = require('./errors');

const DEFAULT_TIMEOUT_MS = 2 * 60 * 1000;
const DEFAULT_MAX_BUFFER = 16 * 1024 * 1024;
const DETAILS_OUTPUT_LIMIT = 8 * 1024;

// Printed by the .NET apphost / hostfxr when no suitable runtime is installed.
const DOTNET_HOST_FAILURE = [
  /You must install(?: or update)? \.NET/i,
  /hostfxr/i,
  /app-launch-failed/i,
];

/** Keep the tail of long output: errors are usually printed last. */
function clip(text) {
  const s = String(text ?? '');
  return s.length > DETAILS_OUTPUT_LIMIT ? `…${s.slice(-DETAILS_OUTPUT_LIMIT)}` : s;
}

/** @param {string} stdout @param {string} stderr */
function isDotnetHostFailure(stdout, stderr) {
  const text = `${stderr}\n${stdout}`;
  return DOTNET_HOST_FAILURE.some((re) => re.test(text));
}

function toAppError(error, { exe, args, signal, stdout, stderr }) {
  const base = { exe, args, stdout: clip(stdout), stderr: clip(stderr) };
  if (signal?.aborted || error.name === 'AbortError') {
    return new AppError('ABORTED', `${exe} was cancelled`, base);
  }
  if (error.code === 'ENOENT') {
    return new AppError('TOOL_MISSING', `Executable not found: ${exe}`, { exe });
  }
  if (isDotnetHostFailure(stdout, stderr)) {
    return new AppError('RUNTIME_MISSING', 'The .NET runtime required by this tool is not installed', {
      ...base, runtime: 'dotnet',
    });
  }
  if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
    return new AppError('TOOL_FAILED', `${exe} produced too much output`, { ...base, reason: 'maxBuffer' });
  }
  if (error.killed) {
    return new AppError('TOOL_FAILED', `${exe} timed out`, { ...base, reason: 'timeout' });
  }
  const exitCode = typeof error.code === 'number' ? error.code : null;
  return new AppError('TOOL_FAILED', `${exe} failed${exitCode !== null ? ` (exit code ${exitCode})` : ''}`, {
    ...base, exitCode, reason: exitCode !== null ? 'exit' : String(error.code || error.message),
  });
}

/**
 * Run `exe` with `args` (no shell) and collect its output.
 * @param {string} exe absolute path or a name resolvable through PATH
 * @param {string[]} [args]
 * @param {{ cwd?: string, env?: Record<string,string>, timeoutMs?: number,
 *           signal?: AbortSignal, maxBuffer?: number }} [options]
 *        `env` is merged over process.env.
 * @returns {Promise<{ stdout: string, stderr: string }>}
 */
function runTool(exe, args = [], { cwd, env, timeoutMs = DEFAULT_TIMEOUT_MS, signal, maxBuffer = DEFAULT_MAX_BUFFER } = {}) {
  if (typeof exe !== 'string' || !exe) {
    return Promise.reject(new AppError('VALIDATION', 'runTool: executable path is required'));
  }
  if (!Array.isArray(args) || args.some((a) => typeof a !== 'string')) {
    return Promise.reject(new AppError('VALIDATION', 'runTool: args must be an array of strings'));
  }
  if (signal?.aborted) {
    return Promise.reject(new AppError('ABORTED', `${exe} was cancelled`, { exe, args }));
  }
  const options = {
    cwd,
    env: env ? { ...process.env, ...env } : process.env,
    timeout: timeoutMs,
    killSignal: 'SIGTERM',
    maxBuffer,
    signal,
    windowsHide: true,
    encoding: 'utf8',
  };
  return new Promise((resolve, reject) => {
    execFile(exe, args, options, (error, stdout, stderr) => {
      if (!error) {
        resolve({ stdout, stderr });
        return;
      }
      reject(toAppError(error, { exe, args, signal, stdout, stderr }));
    });
  });
}

module.exports = { runTool, isDotnetHostFailure, DEFAULT_TIMEOUT_MS };
