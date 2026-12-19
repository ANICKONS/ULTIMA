// MscLocTool 1.1.0: строки из DLL мода (`extract`) и вставка переводов в копию DLL (`inject`).
// В 1.x вызов шёл без таймаута, а JSON разбирался без проверки (MSC-6): здесь — таймаут,
// лимит вывода, проверка схемой и понятная ошибка TOOL_FAILED.
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { AppError } from '../../core/errors';
import { runProcess } from '../../core/process';

const TIMEOUT_MS = 5 * 60_000;
/** Большие моды дают десятки мегабайт JSON (в 1.x — до 128 МБ). */
const MAX_OUTPUT_BYTES = 256 * 1024 * 1024;

const ExtractedSchema = z.array(
  z.object({
    id: z.string().min(1),
    text: z.string(),
    context: z
      .object({
        sinks: z.array(z.string()).optional(),
        fields: z.array(z.string()).optional(),
      })
      .optional(),
  }),
);
export type ExtractedString = z.infer<typeof ExtractedSchema>[number];

function parseJson<T>(stdout: string, schema: z.ZodType<T>, what: string): T {
  let value: unknown;
  try {
    value = JSON.parse(stdout);
  } catch {
    throw new AppError('TOOL_FAILED', `MscLocTool ${what}: output is not JSON`);
  }
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new AppError('TOOL_FAILED', `MscLocTool ${what}: unexpected output`);
  }
  return parsed.data;
}

function failed(what: string, result: { exitCode: number | null; stderr: string }): AppError {
  return new AppError('TOOL_FAILED', `MscLocTool ${what} failed`, {
    exitCode: result.exitCode,
    stderr: result.stderr.slice(0, 2000),
  });
}

/** Все литералы `ldstr` мода: id (`u` + SHA-256), текст и где строка используется. */
export async function extractStrings(
  tool: string,
  dll: string,
  signal?: AbortSignal,
): Promise<ExtractedString[]> {
  const result = await runProcess(tool, ['extract', dll], {
    timeoutMs: TIMEOUT_MS,
    maxOutputBytes: MAX_OUTPUT_BYTES,
    ...(signal === undefined ? {} : { signal }),
  });
  if (result.exitCode !== 0) throw failed('extract', result);
  return parseJson(result.stdout, ExtractedSchema, 'extract');
}

/** Копия DLL с переводами вместо литералов; итог — сколько литералов заменено. */
export async function injectStrings(
  tool: string,
  input: {
    dll: string;
    translations: Readonly<Record<string, string>>;
    output: string;
    tempDir: string;
  },
  signal?: AbortSignal,
): Promise<number> {
  const table = join(input.tempDir, 'inject.json');
  await writeFile(table, JSON.stringify(input.translations), 'utf8');
  const result = await runProcess(tool, ['inject', input.dll, table, input.output], {
    timeoutMs: TIMEOUT_MS,
    ...(signal === undefined ? {} : { signal }),
  });
  if (result.exitCode !== 0) throw failed('inject', result);
  return parseJson(result.stdout, z.object({ replaced: z.number().int().nonnegative() }), 'inject')
    .replaced;
}
