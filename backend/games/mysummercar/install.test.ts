import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTempDir } from '../../../tests/helpers/temp';
import { buildZip } from '../../core/zip-write';
import type { InstallContext, SourceSnapshot } from '../contract';
import { installTable } from './install';

const snapshot: SourceSnapshot = {
  mod: { name: 'MSCQualityTweaks', author: '', description: '', version: '1.0.1.0' },
  strings: [],
  data: null,
};

describe('MSC: таблица перевода в игру', () => {
  let temp: Awaited<ReturnType<typeof createTempDir>>;
  let game: string;
  let running: boolean;
  let step: number;

  const zip = async (content: string) => {
    const path = join(temp.dir, `translation-${(step += 1)}.zip`);
    await writeFile(
      path,
      buildZip([
        { name: 'Mods/Config/MSCLocAPI/mscqualitytweaks.json', data: content },
        { name: 'info.txt', data: 'readme' },
      ]),
    );
    return path;
  };
  const context = async (gamePath: string | null = game): Promise<InstallContext> => {
    const tempDir = join(temp.dir, `tmp-${(step += 1)}`);
    await mkdir(tempDir, { recursive: true });
    return {
      tempDir,
      resolveTool: () => Promise.reject(new Error('no tools')),
      progress: () => undefined,
      localAppData: join(temp.dir, 'Local'),
      backupsDir: join(temp.dir, 'backups', 'MSC'),
      isRunning: () => Promise.resolve(running),
      now: () => new Date(Date.UTC(2026, 11, 15, 10, 0, step)),
      gamePath,
      userDirs: { documents: join(temp.dir, 'Docs'), home: join(temp.dir, 'User') },
    };
  };
  const loader = async (patcher: boolean) => {
    await mkdir(join(game, 'mysummercar_Data', 'Managed'), { recursive: true });
    await writeFile(join(game, 'mysummercar_Data', 'Managed', 'MSCLoader.Preloader.dll'), '');
    await writeFile(join(game, 'winhttp.dll'), '');
    await writeFile(join(game, 'doorstop_config.ini'), '[MSCLoader]\nmods = GF\n');
    await mkdir(join(game, 'Mods'), { recursive: true });
    if (patcher) await writeFile(join(game, 'Mods', 'MSCLocAPI.dll'), 'patcher');
  };

  beforeEach(async () => {
    temp = await createTempDir();
    game = join(temp.dir, 'My Summer Car');
    running = false;
    step = 0;
  });
  afterEach(() => temp.cleanup());

  it('таблица ложится в Mods\\Config\\MSCLocAPI; прежняя — в бэкап', async () => {
    await loader(true);
    const first = await installTable(
      { zipPath: await zip('{"v":1}'), report: {} as never, snapshot },
      await context(),
    );
    const table = join(game, 'Mods', 'Config', 'MSCLocAPI', 'mscqualitytweaks.json');
    expect(first).toEqual({
      pakPath: table,
      order: 'none',
      originalName: 'MSCQualityTweaks',
      backupPath: null,
    });
    expect(await readFile(table, 'utf8')).toBe('{"v":1}');

    const second = await installTable(
      { zipPath: await zip('{"v":2}'), report: {} as never, snapshot },
      await context(),
    );
    expect(await readFile(table, 'utf8')).toBe('{"v":2}');
    expect(second.backupPath).not.toBeNull();
    expect(await readdir(join(temp.dir, 'backups', 'MSC', 'tables'))).toHaveLength(1);
  });

  it('нет папки игры, нет MSCLoader, нет патчера, игра запущена — ничего не пишется', async () => {
    const input = { zipPath: await zip('{}'), report: {} as never, snapshot };
    await expect(installTable(input, await context(null))).rejects.toMatchObject({
      code: 'GAME_PATH_MISSING',
    });
    await mkdir(game, { recursive: true });
    await expect(installTable(input, await context())).rejects.toMatchObject({
      code: 'NOT_FOUND',
      details: { reason: 'loader-missing' },
    });
    await loader(false);
    await expect(installTable(input, await context())).rejects.toMatchObject({
      code: 'TOOL_MISSING',
      details: { reason: 'patcher-missing' },
    });
    await writeFile(join(game, 'Mods', 'MSCLocAPI.dll'), 'patcher');
    running = true;
    await expect(installTable(input, await context())).rejects.toMatchObject({
      code: 'FILE_LOCKED',
      details: { reason: 'game-running' },
    });
    expect(await readdir(join(game, 'Mods'))).toEqual(['MSCLocAPI.dll']);
  });
});
