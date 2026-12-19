// Чтение строковых значений реестра через `reg export`. Экспорт всегда в UTF-16,
// поэтому пути с кириллицей читаются верно (в 1.x вывод `reg query` декодировался
// как UTF-8 и такие пути терялись — MSC-12). Вызов асинхронный, main не блокируется.

import { randomUUID } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { runProcess } from './process';

const REG_TIMEOUT_MS = 10_000;

export interface RegistryReader {
  /** Строковые значения (REG_SZ) ключа. Пустой результат — ключа нет. */
  readStrings(key: string): Promise<Map<string, string>>;
}

export function createRegistryReader(options: {
  tempDir: string;
  systemRoot?: string;
}): RegistryReader {
  const regExe = join(
    options.systemRoot ?? process.env.SystemRoot ?? 'C:\\Windows',
    'System32',
    'reg.exe',
  );

  return {
    async readStrings(key) {
      const file = join(options.tempDir, `reg-${randomUUID()}.reg`);
      try {
        const result = await runProcess(regExe, ['export', key, file, '/y'], {
          timeoutMs: REG_TIMEOUT_MS,
        });
        if (result.exitCode !== 0) return new Map();
        const buffer = await readFile(file);
        return parseRegExport(decodeRegFile(buffer)).get(key.toLowerCase()) ?? new Map();
      } finally {
        await rm(file, { force: true });
      }
    },
  };
}

export function decodeRegFile(buffer: Buffer): string {
  if (buffer[0] === 0xff && buffer[1] === 0xfe) return buffer.subarray(2).toString('utf16le');
  return buffer.toString('utf8').replace(/^\uFEFF/, '');
}

/**
 * Разбирает файл `.reg`: ключ (в нижнем регистре) → имя значения → строка.
 * Учитываются только строковые значения `"имя"="значение"`; dword, hex и прочие пропускаются.
 */
export function parseRegExport(content: string): Map<string, Map<string, string>> {
  const keys = new Map<string, Map<string, string>>();
  let current: Map<string, string> | undefined;

  for (const line of content.split(/\r?\n/)) {
    const header = /^\[(.+)\]$/.exec(line);
    if (header?.[1] !== undefined) {
      current = new Map();
      keys.set(header[1].toLowerCase(), current);
      continue;
    }
    if (current === undefined) continue;
    const value = /^(?:"((?:[^"\\]|\\.)*)"|@)="((?:[^"\\]|\\.)*)"$/.exec(line);
    if (value === null) continue;
    current.set(unescape(value[1] ?? ''), unescape(value[2] ?? ''));
  }
  return keys;
}

function unescape(text: string): string {
  return text.replace(/\\(.)/g, '$1');
}
