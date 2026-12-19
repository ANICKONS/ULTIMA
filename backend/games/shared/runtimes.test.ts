import { describe, expect, it, vi } from 'vitest';
import { AppError } from '../../core/errors';
import type { DotnetRuntime } from '../../core/dotnet';
import { dotnetRuntime } from './runtimes';

const NET8: DotnetRuntime = {
  name: 'Microsoft.NETCore.App',
  version: '8.0.34',
  major: 8,
  location: 'C:\\Program Files\\dotnet\\shared\\Microsoft.NETCore.App',
};

describe('.NET через winget', () => {
  it('без пакета winget ставить нечем — только вручную', () => {
    expect(dotnetRuntime('dotnet8', 8).install).toBeUndefined();
  });

  it('успех — когда среда нашлась после winget, а не по коду winget', async () => {
    let installed = false;
    const winget = vi.fn(() => {
      installed = true;
      return Promise.resolve({ exitCode: 0 });
    });
    const runtime = dotnetRuntime('dotnet8', 8, {
      wingetId: 'Microsoft.DotNet.Runtime.8',
      detect: () => Promise.resolve(installed ? [NET8] : []),
      winget,
    });
    await runtime.install?.({ signal: new AbortController().signal });
    expect(winget).toHaveBeenCalledWith('Microsoft.DotNet.Runtime.8', expect.anything());
    expect(await runtime.check()).toEqual({ state: 'installed', installedVersion: '8.0.34' });
  });

  it('winget отработал, а среды нет (отказ в окне Windows) — TOOL_FAILED', async () => {
    const runtime = dotnetRuntime('dotnet8', 8, {
      wingetId: 'Microsoft.DotNet.Runtime.8',
      detect: () => Promise.resolve([]),
      winget: () => Promise.resolve({ exitCode: -1978335189 }),
    });
    await expect(runtime.install?.({ signal: new AbortController().signal })).rejects.toMatchObject(
      {
        code: 'TOOL_FAILED',
        details: { reason: 'install-failed' },
      },
    );
  });

  it('уже установлена — winget не запускается; нет winget — ошибка как есть', async () => {
    const winget = vi.fn(() => Promise.resolve({ exitCode: 0 }));
    const ready = dotnetRuntime('dotnet8', 8, {
      wingetId: 'Microsoft.DotNet.Runtime.8',
      detect: () => Promise.resolve([NET8]),
      winget,
    });
    await ready.install?.({ signal: new AbortController().signal });
    expect(winget).not.toHaveBeenCalled();

    const noWinget = dotnetRuntime('dotnet8', 8, {
      wingetId: 'Microsoft.DotNet.Runtime.8',
      detect: () => Promise.resolve([]),
      winget: () =>
        Promise.reject(
          new AppError('NOT_SUPPORTED', 'winget is not available', { reason: 'no-winget' }),
        ),
    });
    await expect(
      noWinget.install?.({ signal: new AbortController().signal }),
    ).rejects.toMatchObject({
      code: 'NOT_SUPPORTED',
      details: { reason: 'no-winget' },
    });
  });
});
