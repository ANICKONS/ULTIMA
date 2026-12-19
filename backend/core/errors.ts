import type { AppErrorPayload, ErrorCode } from '@shared/errors';

/**
 * Единственный тип ошибок backend. Код уходит во frontend, сообщение и причина — в лог.
 */
export class AppError extends Error {
  override readonly name = 'AppError';
  readonly code: ErrorCode;
  readonly details: Record<string, unknown> | undefined;

  constructor(
    code: ErrorCode,
    message: string,
    details?: Record<string, unknown>,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.code = code;
    this.details = details;
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

export function hasCode(error: unknown, code: ErrorCode): boolean {
  return isAppError(error) && error.code === code;
}

export function abortError(): AppError {
  return new AppError('ABORTED', 'Operation was cancelled');
}

export function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted === true) throw abortError();
}

/** Отмена приходит в разных видах: наша AppError, DOMException AbortError, причина signal. */
export function isAbortLike(error: unknown): boolean {
  if (hasCode(error, 'ABORTED')) return true;
  return error instanceof Error && error.name === 'AbortError';
}

/** Код ошибки Node (`ENOENT`, `EPERM`…) или `undefined`. */
export function errnoCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined;
  const code = error.code;
  return typeof code === 'string' ? code : undefined;
}

export function toErrorPayload(error: unknown, logId?: string): AppErrorPayload {
  if (isAppError(error)) {
    return {
      code: error.code,
      message: error.message,
      ...(error.details === undefined ? {} : { details: error.details }),
      ...(logId === undefined ? {} : { logId }),
    };
  }
  if (isAbortLike(error)) return { code: 'ABORTED', message: 'Operation was cancelled' };
  return {
    code: 'INTERNAL',
    message: 'Unexpected error',
    ...(logId === undefined ? {} : { logId }),
  };
}

export function fromErrorPayload(payload: AppErrorPayload): AppError {
  return new AppError(payload.code, payload.message, payload.details);
}
