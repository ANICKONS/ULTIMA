import { z } from 'zod';

/**
 * Коды ошибок, которые backend отдаёт frontend. Frontend показывает текст по коду
 * из своих локалей; `message` из ответа идёт только в лог.
 */
export const ERROR_CODES = [
  'VALIDATION',
  'FORBIDDEN',
  'NOT_FOUND',
  'PATH_OUTSIDE',
  'UNSUPPORTED_FORMAT',
  'ARCHIVE_UNSAFE',
  'ARCHIVE_AMBIGUOUS',
  'TOOL_MISSING',
  'TOOL_OUTDATED',
  'RUNTIME_MISSING',
  'TOOL_FAILED',
  'TOOL_TIMEOUT',
  'INTEGRITY',
  'NETWORK',
  'RATE_LIMITED',
  'ABORTED',
  'GAME_PATH_MISSING',
  'GAME_PATH_INVALID',
  'FILE_LOCKED',
  'DATA_CORRUPT',
  'CONFLICT',
  'REVISION_CONFLICT',
  'PACK_VERIFY_FAILED',
  /** В исходнике мода нет строк для перевода. */
  'NO_STRINGS',
  'TIER_REQUIRED',
  'NOT_SUPPORTED',
  'INTERNAL',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export const AppErrorPayloadSchema = z.strictObject({
  code: z.enum(ERROR_CODES),
  message: z.string(),
  details: z.record(z.string(), z.unknown()).optional(),
  /** Номер записи в логе для ошибок INTERNAL: по нему находится полный стек. */
  logId: z.string().optional(),
});

export type AppErrorPayload = z.infer<typeof AppErrorPayloadSchema>;
