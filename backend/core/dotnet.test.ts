import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTempDir } from '../../tests/helpers/temp';
import { dotnetRoots, hasRuntime, parseListRuntimes, scanSharedFolders } from './dotnet';

const listRuntimes = [
  'Microsoft.AspNetCore.App 8.0.30 [C:\\Program Files\\dotnet\\shared\\Microsoft.AspNetCore.App]',
  'Microsoft.NETCore.App 6.0.36 [C:\\Program Files\\dotnet\\shared\\Microsoft.NETCore.App]',
  'Microsoft.NETCore.App 8.0.30 [C:\\Program Files\\dotnet\\shared\\Microsoft.NETCore.App]',
  'Microsoft.WindowsDesktop.App 9.0.11 [C:\\Program Files\\dotnet\\shared\\Microsoft.WindowsDesktop.App]',
  'Microsoft.NETCore.App 10.0.0-rc.2.25502.107 [C:\\Program Files\\dotnet\\shared\\Microsoft.NETCore.App]',
  '',
].join('\r\n');

describe('parseListRuntimes', () => {
  it('разбирает имя, версию, мажорную версию и папку', () => {
    const runtimes = parseListRuntimes(listRuntimes);
    expect(runtimes).toHaveLength(5);
    expect(runtimes[2]).toEqual({
      name: 'Microsoft.NETCore.App',
      version: '8.0.30',
      major: 8,
      location: 'C:\\Program Files\\dotnet\\shared\\Microsoft.NETCore.App',
    });
    expect(runtimes[4]?.version).toBe('10.0.0-rc.2.25502.107');
  });

  // BG3-13: Divine нужен именно NETCore 8, а не WindowsDesktop.
  it('NETCore 8 есть, WindowsDesktop 8 — нет', () => {
    const runtimes = parseListRuntimes(listRuntimes);
    expect(hasRuntime(runtimes, 'Microsoft.NETCore.App', 8)).toBe(true);
    expect(hasRuntime(runtimes, 'Microsoft.WindowsDesktop.App', 8)).toBe(false);
    expect(hasRuntime(runtimes, 'Microsoft.NETCore.App', 7)).toBe(false);
  });
});

describe('scanSharedFolders', () => {
  let temp: Awaited<ReturnType<typeof createTempDir>>;

  beforeEach(async () => {
    temp = await createTempDir();
  });

  afterEach(async () => {
    await temp.cleanup();
  });

  it('находит версии вида 8.0.30 по папкам (в 1.x искалась папка 8.0)', async () => {
    const root = join(temp.dir, 'dotnet');
    await mkdir(join(root, 'shared', 'Microsoft.NETCore.App', '8.0.30'), { recursive: true });
    await mkdir(join(root, 'shared', 'Microsoft.NETCore.App', 'not-a-version'), {
      recursive: true,
    });

    const runtimes = await scanSharedFolders([root, join(temp.dir, 'missing')]);
    expect(runtimes.map((runtime) => `${runtime.name} ${runtime.version}`)).toEqual([
      'Microsoft.NETCore.App 8.0.30',
    ]);
    expect(hasRuntime(runtimes, 'Microsoft.NETCore.App', 8)).toBe(true);
  });
});

describe('dotnetRoots', () => {
  it('DOTNET_ROOT и Program Files без повторов', () => {
    expect(
      dotnetRoots({ DOTNET_ROOT: 'C:\\Program Files\\dotnet', ProgramFiles: 'C:\\Program Files' }),
    ).toEqual(['C:\\Program Files\\dotnet']);
  });
});
