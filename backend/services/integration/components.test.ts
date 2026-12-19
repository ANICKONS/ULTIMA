import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createMemoryLogger, createTempDir } from '../../../tests/helpers/temp';
import { createBackupStore } from '../../core/backup';
import type { ComponentLocation, GameComponent, GameModule } from '../../games/contract';
import type { ToolManager, ToolPackage } from '../tools/tool-manager';
import {
  componentStatus,
  installComponent,
  KEEP_COMPONENT_BACKUPS,
  removeComponent,
  type ComponentDeps,
} from './components';

const NEW = Buffer.from('patcher 1.1.1');
const OLD = Buffer.from('patcher 1.1.0');
const sha = (data: Buffer) => createHash('sha256').update(data).digest('hex');
const operation = () => ({ signal: new AbortController().signal, onProgress: () => undefined });

describe('компоненты в папке игры', () => {
  let temp: Awaited<ReturnType<typeof createTempDir>>;
  let game: string;
  let mods: string;
  let running: boolean;
  let location: ComponentLocation;
  let downloads: number;

  const PACKAGE: ToolPackage = {
    id: 'mscloc-api',
    name: 'MSCLoc API',
    version: '1.1.1',
    sources: ['https://example.com/MSCLocAPI.dll'],
    sha256: sha(NEW),
    sizeBytes: NEW.length,
    archive: null,
    entry: 'MSCLocAPI.dll',
  };
  const component: GameComponent = {
    id: 'mscloc-api',
    package: PACKAGE,
    fileName: 'MSCLocAPI.dll',
    knownVersions: { [sha(OLD)]: '1.1.0' },
    leftovers: ['MSCLocAPI.version'],
    processes: ['mysummercar.exe'],
    locate: () => Promise.resolve(location),
  };
  const module = { folder: 'MSC', descriptor: { id: 'mysummercar' } } as unknown as GameModule;

  const deps = (): ComponentDeps => {
    const entry = join(temp.dir, 'Tools', 'MSCLocAPI.dll');
    let installed = false;
    const tools: ToolManager = {
      status: () =>
        Promise.resolve({
          state: installed ? 'installed' : 'missing',
          installedVersion: installed ? '1.1.1' : null,
          entryPath: installed ? entry : null,
        }),
      install: async () => {
        downloads += 1;
        await mkdir(join(temp.dir, 'Tools'), { recursive: true });
        await writeFile(entry, NEW);
        installed = true;
        return { state: 'installed', installedVersion: '1.1.1', entryPath: entry };
      },
      resolve: () => Promise.resolve(entry),
      remove: () => Promise.resolve(),
    };
    return {
      tools,
      backupsDir: join(temp.dir, 'backups'),
      dirs: { documents: join(temp.dir, 'Docs'), home: join(temp.dir, 'User') },
      isRunning: () => Promise.resolve(running),
      log: createMemoryLogger(),
    };
  };
  const backups = () => createBackupStore({ root: join(temp.dir, 'backups', 'MSC', 'components') });
  const state = async (d: ComponentDeps) => (await componentStatus(component, game, d)).state;

  beforeEach(async () => {
    temp = await createTempDir();
    game = join(temp.dir, 'My Summer Car');
    mods = join(game, 'Mods');
    await mkdir(mods, { recursive: true });
    running = false;
    location = { ok: true, dir: mods };
    downloads = 0;
  });
  afterEach(() => temp.cleanup());

  it('нет файла → установка: скачан один раз, лежит в Mods, бэкапа нет (заменять было нечего)', async () => {
    const d = deps();
    expect(await componentStatus(component, game, d)).toMatchObject({
      state: 'missing',
      location: mods,
    });
    await installComponent(module, component, game, d, operation());
    expect(await readFile(join(mods, 'MSCLocAPI.dll'))).toEqual(NEW);
    expect(await componentStatus(component, game, d)).toMatchObject({
      state: 'installed',
      installedVersion: '1.1.1',
    });
    await installComponent(module, component, game, d, operation());
    expect(downloads).toBe(1);
    expect(await backups().list()).toHaveLength(1); // вторая установка заменила свою копию
    expect(await readdir(mods)).toEqual(['MSCLocAPI.dll']); // без временных файлов
  });

  it('прежняя версия → «обновить»; чужой файл → «другая», замена с бэкапом и следом 1.x', async () => {
    const d = deps();
    await writeFile(join(mods, 'MSCLocAPI.dll'), OLD);
    await writeFile(join(mods, 'MSCLocAPI.version'), '1.1.0');
    expect(await componentStatus(component, game, d)).toMatchObject({
      state: 'update',
      installedVersion: '1.1.0',
    });
    await writeFile(join(mods, 'MSCLocAPI.dll'), 'from nexus');
    expect(await state(d)).toBe('foreign');

    await installComponent(module, component, game, d, operation());
    expect(await state(d)).toBe('installed');
    expect(await readdir(mods)).toEqual(['MSCLocAPI.dll']);
    const [copy] = await backups().list();
    expect(copy?.entries).toHaveLength(2);
    // Бэкап возвращает то, что было.
    await backups().restore(copy?.id ?? '');
    expect(await readFile(join(mods, 'MSCLocAPI.dll'), 'utf8')).toBe('from nexus');
    expect(await readFile(join(mods, 'MSCLocAPI.version'), 'utf8')).toBe('1.1.0');
  });

  it('удаление: файл и след 1.x убраны, копия в бэкапе', async () => {
    const d = deps();
    await installComponent(module, component, game, d, operation());
    await writeFile(join(mods, 'MSCLocAPI.version'), '1.1.0');
    await removeComponent(module, component, game, d);
    expect(await state(d)).toBe('missing');
    expect(await readdir(mods)).toEqual([]);
    const [copy] = await backups().list();
    expect(copy).toMatchObject({ label: 'mscloc-api: remove' });
    expect(copy?.entries).toHaveLength(2);
  });

  it('бэкапов компонента не больше лимита', async () => {
    const d = deps();
    for (let index = 0; index <= KEEP_COMPONENT_BACKUPS + 1; index += 1) {
      await installComponent(module, component, game, d, operation());
    }
    expect(await backups().list()).toHaveLength(KEEP_COMPONENT_BACKUPS);
  }, 30_000);

  it('игра запущена — FILE_LOCKED, файлы не тронуты; нет загрузчика — blocked и NOT_FOUND', async () => {
    const d = deps();
    await writeFile(join(mods, 'MSCLocAPI.dll'), OLD);
    running = true;
    await expect(installComponent(module, component, game, d, operation())).rejects.toMatchObject({
      code: 'FILE_LOCKED',
      details: { reason: 'game-running' },
    });
    await expect(removeComponent(module, component, game, d)).rejects.toMatchObject({
      code: 'FILE_LOCKED',
    });
    expect(await readFile(join(mods, 'MSCLocAPI.dll'))).toEqual(OLD);
    expect(downloads).toBe(0);

    running = false;
    location = { ok: false, reason: 'loader-missing' };
    expect(await componentStatus(component, game, d)).toMatchObject({
      state: 'blocked',
      reason: 'loader-missing',
    });
    await expect(installComponent(module, component, game, d, operation())).rejects.toMatchObject({
      code: 'NOT_FOUND',
      details: { reason: 'loader-missing' },
    });
    expect(await componentStatus(component, null, d)).toMatchObject({
      state: 'unavailable',
      reason: 'no-game',
    });
  });
});
