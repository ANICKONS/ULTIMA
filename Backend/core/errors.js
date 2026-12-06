// ─────────────────────────────────────────────────────────────────────────────
//  core/errors.js — typed application errors and the IPC result envelope.
//
//  Every failure that crosses the IPC boundary is an AppError with one of the
//  codes below (foundation §2.1). The renderer branches on `code`, never on the
//  message text.
// ─────────────────────────────────────────────────────────────────────────────

const ERROR_CODES = Object.freeze([
  'VALIDATION',
  'NOT_FOUND',
  'UNSUPPORTED',
  'TOOL_MISSING',
  'RUNTIME_MISSING',
  'TOOL_FAILED',
  'DOWNLOAD_FAILED',
  'CHECKSUM_MISMATCH',
  'ABORTED',
  'GAME_PATH_INVALID',
  'BUSY',
  'INTERNAL',
]);

const CODE_SET = new Set(ERROR_CODES);

class AppError extends Error {
  /**
   * @param {string} code      one of ERROR_CODES
   * @param {string} message   human-readable (developer-facing) description
   * @param {object} [details] structured-cloneable extra data for the renderer
   */
  constructor(code, message, details) {
    super(message || code);
    this.name = 'AppError';
    this.code = CODE_SET.has(code) ? code : 'INTERNAL';
    if (details !== undefined) this.details = details;
  }
}

/** @param {unknown} err @returns {err is AppError} */
function isAppError(err) {
  return err instanceof AppError;
}

/**
 * Turn any thrown value into the error half of an envelope. Non-AppErrors are
 * reported as INTERNAL; their stack only goes to the console.
 * @param {unknown} err
 * @returns {{ ok: false, error: { code: string, message: string, details?: object } }}
 */
function errorEnvelope(err) {
  if (isAppError(err)) {
    const error = { code: err.code, message: err.message };
    if (err.details !== undefined) error.details = err.details;
    return { ok: false, error };
  }
  console.error('[ipc] unexpected error:', err);
  const message = err && typeof err.message === 'string' ? err.message : String(err);
  return { ok: false, error: { code: 'INTERNAL', message } };
}

/**
 * Wrap `fn` so it always resolves to `{ ok: true, data }` or
 * `{ ok: false, error: { code, message, details } }`.
 * @template {(...args: any[]) => any} F
 * @param {F} fn
 * @returns {(...args: Parameters<F>) => Promise<object>}
 */
function toEnvelope(fn) {
  return async (...args) => {
    try {
      const data = await fn(...args);
      return { ok: true, data: data === undefined ? null : data };
    } catch (err) {
      return errorEnvelope(err);
    }
  };
}

module.exports = { AppError, ERROR_CODES, isAppError, errorEnvelope, toEnvelope };
