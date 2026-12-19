// Поиск установленных сред .NET. Divine (BG3) требует `Microsoft.NETCore.App 8.x`.
// В 1.x искался WindowsDesktop runtime и папка `8.0` вместо `8.0.x` (BG3-13).

import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { errnoCode } from './errors';
import { runProcess } from './process';

export interface DotnetRuntime {
  name: string;
  version: string;
  major: number;
  location: string;
}

const LIST_TIMEOUT_MS = 15_000;

/** Разбор `dotnet --list-runtimes`: `Microsoft.NETCore.App 8.0.30 [C:\Program Files\dotnet\shared\…]`. */
export function parseListRuntimes(stdout: string): DotnetRuntime[] {
  const runtimes: DotnetRuntime[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const match = /^(\S+)\s+(\d+)\.(\d+)\.(\S+)\s+\[(.+)\]\s*$/.exec(line.trim());
    if (match === null) continue;
    const [, name, major, minor, rest, location] = match;
    if (name === undefined || major === undefined || location === undefined) continue;
    runtimes.push({
      name,
      version: `${major}.${minor ?? '0'}.${rest ?? '0'}`,
      major: Number(major),
      location,
    });
  }
  return runtimes;
}

export function hasRuntime(
  runtimes: readonly DotnetRuntime[],
  name: string,
  major: number,
): boolean {
  return runtimes.some((runtime) => runtime.name === name && runtime.major === major);
}

/** Корни установки .NET x64: `DOTNET_ROOT` и `%ProgramFiles%\dotnet`. */
export function dotnetRoots(env: NodeJS.ProcessEnv): string[] {
  const roots = [
    env.DOTNET_ROOT,
    env.ProgramFiles === undefined ? undefined : join(env.ProgramFiles, 'dotnet'),
  ];
  const unique = new Map<string, string>();
  for (const root of roots) {
    if (root !== undefined && root !== '') unique.set(root.toLowerCase(), root);
  }
  return [...unique.values()];
}

/**
 * Список сред через `dotnet --list-runtimes`; если dotnet.exe не нашёлся или упал —
 * по папкам `<корень>\shared\<имя>\<версия>`.
 */
export async function detectDotnetRuntimes(
  env: NodeJS.ProcessEnv = process.env,
): Promise<DotnetRuntime[]> {
  const roots = dotnetRoots(env);
  const executables = [...roots.map((root) => join(root, 'dotnet.exe')), 'dotnet'];

  for (const executable of executables) {
    try {
      const result = await runProcess(executable, ['--list-runtimes'], {
        timeoutMs: LIST_TIMEOUT_MS,
        env: { ...env, DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1' },
      });
      if (result.exitCode === 0) {
        const runtimes = parseListRuntimes(result.stdout);
        if (runtimes.length > 0) return runtimes;
      }
    } catch {
      // Нет такого exe — пробуем следующий способ.
    }
  }
  return scanSharedFolders(roots);
}

export async function scanSharedFolders(roots: readonly string[]): Promise<DotnetRuntime[]> {
  const runtimes: DotnetRuntime[] = [];
  for (const root of roots) {
    const shared = join(root, 'shared');
    for (const name of await listDirectories(shared)) {
      for (const version of await listDirectories(join(shared, name))) {
        const match = /^(\d+)\.\d+\.\d+/.exec(version);
        if (match?.[1] === undefined) continue;
        runtimes.push({ name, version, major: Number(match[1]), location: join(shared, name) });
      }
    }
  }
  return runtimes;
}

async function listDirectories(path: string): Promise<string[]> {
  try {
    const entries = await readdir(path, { withFileTypes: true });
    return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  } catch (error) {
    if (errnoCode(error) === 'ENOENT' || errnoCode(error) === 'ENOTDIR') return [];
    throw error;
  }
}
