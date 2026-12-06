/** Error codes shared with Backend/core/errors.js (foundation §2.1). */
export const ERROR_CODES = Object.freeze([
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
])

/** Failure of an IPC call, unwrapped from `{ ok: false, error }`. */
export class AppError extends Error {
  /**
   * @param {string} code
   * @param {string} [message]
   * @param {unknown} [details]
   */
  constructor(code, message, details) {
    super(message || code)
    this.name = 'AppError'
    this.code = ERROR_CODES.includes(code) ? code : 'INTERNAL'
    this.details = details
  }
}

/** @param {unknown} error @returns {string} */
export function errorCode(error) {
  return error instanceof AppError ? error.code : 'INTERNAL'
}
