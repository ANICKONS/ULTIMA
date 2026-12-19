import type { AppErrorPayload } from '../errors';

/** Конверт ответа на любой IPC-вызов. */
export type Result<T> =
  { readonly ok: true; readonly data: T } | { readonly ok: false; readonly error: AppErrorPayload };
