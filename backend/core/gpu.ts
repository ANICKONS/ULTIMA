// Видеокарта и её память — чтобы советовать модель локального ИИ. Источник — класс
// видеоадаптеров в реестре: `HardwareInformation.qwMemorySize` (64 бита, верно и для карт
// больше 4 ГБ; у WMI `AdapterRAM` 32 бита и упирается в 4 ГБ). Читается через `reg export`,
// как остальной реестр (UTF-16, без зависимостей).
import { randomUUID } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { runProcess } from './process';
import { decodeRegFile } from './winreg';

export interface GpuInfo {
  name: string;
  vramBytes: number;
}

const DISPLAY_CLASS =
  'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}';

/** Программные адаптеры без своей памяти. */
const VIRTUAL = /basic display|basic render|remote display|virtual|parsec|meta|idd/i;

/** Адаптеры из экспорта класса: подключи `\0000`, `\0001`… с именем и памятью. */
export function parseDisplayAdapters(content: string): GpuInfo[] {
  const adapters: GpuInfo[] = [];
  let current: { name: string; qw: number | null; dw: number | null } | null = null;
  const flush = () => {
    if (current === null) return;
    const vram = current.qw ?? current.dw;
    if (current.name !== '' && vram !== null && vram > 0 && !VIRTUAL.test(current.name)) {
      adapters.push({ name: current.name, vramBytes: vram });
    }
    current = null;
  };
  for (const line of content.split(/\r?\n/)) {
    const header = /^\[(.+)\]$/.exec(line);
    if (header !== null) {
      flush();
      if (/\\\d{4}$/.test(header[1] ?? '')) current = { name: '', qw: null, dw: null };
      continue;
    }
    if (current === null) continue;
    const name = /^"DriverDesc"="((?:[^"\\]|\\.)*)"$/.exec(line);
    if (name !== null) current.name = (name[1] ?? '').replace(/\\(.)/g, '$1');
    const qw = /^"HardwareInformation\.qwMemorySize"=hex\(b\):([0-9a-f,]+)$/i.exec(line);
    if (qw !== null) {
      const bytes = (qw[1] ?? '').split(',').map((byte) => Number.parseInt(byte, 16));
      current.qw = bytes.reduce((sum, byte, at) => sum + byte * 2 ** (8 * at), 0);
    }
    const dw = /^"HardwareInformation\.MemorySize"=dword:([0-9a-f]{8})$/i.exec(line);
    if (dw !== null) current.dw = Number.parseInt(dw[1] ?? '0', 16);
  }
  flush();
  return adapters;
}

/** Видеокарта с наибольшей памятью; `null` — не удалось узнать. */
export async function detectGpu(options: { tempDir: string }): Promise<GpuInfo | null> {
  if (process.platform !== 'win32') return null;
  const file = join(options.tempDir, `gpu-${randomUUID()}.reg`);
  try {
    const regExe = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'reg.exe');
    const result = await runProcess(regExe, ['export', DISPLAY_CLASS, file, '/y'], {
      timeoutMs: 15_000,
    });
    if (result.exitCode !== 0) return null;
    const adapters = parseDisplayAdapters(decodeRegFile(await readFile(file)));
    return adapters.reduce<GpuInfo | null>(
      (best, adapter) => (best === null || adapter.vramBytes > best.vramBytes ? adapter : best),
      null,
    );
  } catch {
    return null;
  } finally {
    await rm(file, { force: true });
  }
}
