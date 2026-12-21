// LSLib Divine CLI: чтение и сборка паков, перевод `.loca` ⇄ XML. Всегда с таймаутом
// и отменой. Divine печатает `[FATAL]`/`[ERROR]` и при коде выхода 0 (BG3-5), поэтому
// проверяется и вывод, и наличие выходных файлов.
import { stat } from 'node:fs/promises';
import { dirname } from 'node:path';
import { AppError } from '../../core/errors';
import { runProcess } from '../../core/process';

export interface DivineEntry {
  /** Путь внутри пака с прямыми слэшами. */
  path: string;
  size: number;
}

export interface Divine {
  list(pak: string, signal?: AbortSignal): Promise<DivineEntry[]>;
  /** Распаковка. `expression` — регулярное выражение .NET по пути записи. */
  extract(
    pak: string,
    destination: string,
    expression?: string,
    signal?: AbortSignal,
  ): Promise<void>;
  /** Сборка пака; `priority` — приоритет пака (0–255), по умолчанию 0, как у Divine. */
  create(
    sourceDir: string,
    pak: string,
    options?: { priority?: number; signal?: AbortSignal },
  ): Promise<void>;
  /** `.loca` → `.xml` или обратно, направление по расширению. */
  convertLoca(from: string, to: string, signal?: AbortSignal): Promise<void>;
}

const RUNTIME_MISSING_RE =
  /You must install \.NET|Failed to resolve hostfxr\.dll|app-launch-failed|install or update \.NET/i;
const FAILURE_RE = /^\[(FATAL|ERROR)\]/m;

const MINUTE = 60_000;

/**
 * Приоритет пака перевода. Файл на одном пути в двух паках игра берёт из пака с большим
 * приоритетом, а не из загруженного позже: у Fix Stragglers (приоритет 100) MCM брал blueprint
 * мода, а не blueprint перевода с хэндлами (приоритет 0), и меню оставалось английским (декабрь
 * 2026). У модов бывает 0, 21, 90, 100; у перевода — наибольший: его файлы должны перекрывать
 * мод (blueprint) и русификаторы на тех же путях (сборка).
 */
export const TRANSLATION_PAK_PRIORITY = 255;

export function createDivine(exe: string): Divine {
  async function run(
    args: readonly string[],
    timeoutMs: number,
    signal?: AbortSignal,
  ): Promise<string> {
    const result = await runProcess(exe, ['-g', 'bg3', ...args], {
      cwd: dirname(exe),
      timeoutMs,
      maxOutputBytes: 256 * 1024 * 1024,
      ...(signal === undefined ? {} : { signal }),
    });
    const output = `${result.stdout}\n${result.stderr}`;
    if (RUNTIME_MISSING_RE.test(output)) {
      throw new AppError('RUNTIME_MISSING', '.NET runtime is missing for Divine', {
        runtime: 'Microsoft.NETCore.App 8',
      });
    }
    if (result.exitCode !== 0 || FAILURE_RE.test(output)) {
      throw new AppError('TOOL_FAILED', 'Divine failed', {
        tool: 'divine',
        action: args[1],
        exitCode: result.exitCode,
        output: tail(output),
      });
    }
    return result.stdout;
  }

  async function expectFile(path: string, action: string): Promise<void> {
    try {
      if ((await stat(path)).isFile()) return;
    } catch {
      // Ниже — общая ошибка.
    }
    throw new AppError('TOOL_FAILED', 'Divine did not produce the output file', {
      tool: 'divine',
      action,
    });
  }

  return {
    async list(pak, signal) {
      const stdout = await run(['-a', 'list-package', '-s', pak], 2 * MINUTE, signal);
      const entries: DivineEntry[] = [];
      for (const line of stdout.split(/\r?\n/)) {
        const [path, size] = line.split('\t');
        if (path === undefined || size === undefined || path === '' || path.startsWith('['))
          continue;
        entries.push({ path: path.replace(/\\/g, '/'), size: Number(size) || 0 });
      }
      return entries;
    },
    async extract(pak, destination, expression, signal) {
      const filter = expression === undefined ? [] : ['-x', expression, '--use-regex'];
      await run(
        ['-a', 'extract-package', '-s', pak, '-d', destination, ...filter],
        10 * MINUTE,
        signal,
      );
    },
    async create(sourceDir, pak, options = {}) {
      const priority = options.priority ?? 0;
      if (!Number.isInteger(priority) || priority < 0 || priority > 255) {
        throw new AppError('VALIDATION', 'Package priority is out of range', { priority });
      }
      await run(
        [
          '-a',
          'create-package',
          '-s',
          sourceDir,
          '-d',
          pak,
          ...(priority === 0 ? [] : ['--package-priority', String(priority)]),
        ],
        10 * MINUTE,
        options.signal,
      );
      await expectFile(pak, 'create-package');
    },
    async convertLoca(from, to, signal) {
      await run(['-a', 'convert-loca', '-s', from, '-d', to], 2 * MINUTE, signal);
      await expectFile(to, 'convert-loca');
    },
  };
}

function tail(text: string): string {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '');
  return lines.slice(-8).join('\n').slice(-2000);
}
