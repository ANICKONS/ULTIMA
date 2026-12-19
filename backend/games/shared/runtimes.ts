import { detectDotnetRuntimes, hasRuntime, type DotnetRuntime } from '../../core/dotnet';
import { AppError } from '../../core/errors';
import { wingetInstall } from '../../core/winget';
import type { RuntimeRequirement } from '../contract';

const CACHE_MS = 30_000;

export interface DotnetRuntimeOptions {
  /** Пакет winget, которым ULTIMA может поставить среду сама (`Microsoft.DotNet.Runtime.8`). */
  wingetId?: string;
  /** Для тестов: поиск сред и winget. */
  detect?: () => Promise<DotnetRuntime[]>;
  winget?: typeof wingetInstall;
}

/**
 * .NET `Microsoft.NETCore.App <major>.x`. Результат кэшируется на 30 с: статус интеграции
 * запрашивается часто, а `dotnet --list-runtimes` — это запуск процесса.
 * `false` надолго не кэшируется: после установки .NET статус обновится сам.
 * С `wingetId` среду можно поставить из панели: итог — повторный поиск, а не код winget (в 1.x
 * код не проверялся, и неудачная установка считалась успешной).
 */
export function dotnetRuntime(
  id: string,
  major: number,
  options: DotnetRuntimeOptions = {},
): RuntimeRequirement {
  const detect = options.detect ?? (() => detectDotnetRuntimes());
  let cached: { at: number; runtimes: DotnetRuntime[] } | null = null;

  async function check(): ReturnType<RuntimeRequirement['check']> {
    if (cached === null || Date.now() - cached.at > CACHE_MS) {
      cached = { at: Date.now(), runtimes: await detect() };
    }
    const runtimes = cached.runtimes;
    if (!hasRuntime(runtimes, 'Microsoft.NETCore.App', major)) {
      cached = null;
      return { state: 'missing', installedVersion: null };
    }
    const version =
      runtimes
        .filter((runtime) => runtime.name === 'Microsoft.NETCore.App' && runtime.major === major)
        .map((runtime) => runtime.version)
        .sort()
        .at(-1) ?? null;
    return { state: 'installed', installedVersion: version };
  }

  const wingetId = options.wingetId;
  if (wingetId === undefined) return { id, check };
  const winget = options.winget ?? wingetInstall;
  return {
    id,
    check,
    async install({ signal }) {
      if ((await check()).state === 'installed') return;
      const { exitCode } = await winget(wingetId, { signal });
      cached = null;
      if ((await check()).state !== 'installed') {
        throw new AppError('TOOL_FAILED', '.NET was not installed', {
          reason: 'install-failed',
          exitCode,
        });
      }
    },
  };
}
