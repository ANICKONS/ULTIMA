// «Установить в игру» для MSC: таблица из собранного архива — в `<папка модов>\Config\MSCLocAPI\`.
// Папка модов — по `doorstop_config.ini` (в 1.x всегда `<игра>\Mods`, MSC-1); без патчера в игре
// таблица бесполезна — сначала MSCLoc API. Прежняя таблица сохраняется в бэкап (в 1.x
// перезаписывалась молча, DATA-9). Пока игра запущена, ничего не трогаем.
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { writeFileAtomic } from '../../core/atomic';
import { extractZip } from '../../core/archive';
import { createBackupStore } from '../../core/backup';
import { AppError, errnoCode } from '../../core/errors';
import type { InstallContext, InstallOutcome, ModInstaller } from '../contract';
import { locateMods } from './loader';

const PATCHER = 'MSCLocAPI.dll';
const PROCESSES = ['mysummercar.exe'];
const KEEP_BACKUPS = 10;
const LOCKED = new Set(['EBUSY', 'EPERM', 'EACCES']);

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

export const installTable: ModInstaller['install'] = async (
  { zipPath, snapshot },
  context: InstallContext,
): Promise<InstallOutcome> => {
  if (context.gamePath === null) {
    throw new AppError('GAME_PATH_MISSING', 'Game folder is not set');
  }
  const where = await locateMods(context.gamePath, context.userDirs);
  if (!where.ok) {
    throw new AppError('NOT_FOUND', 'The game has no supported mod loader', {
      reason: where.reason,
    });
  }
  if (!(await exists(join(where.dir, PATCHER)))) {
    throw new AppError('TOOL_MISSING', 'MSCLoc API is not installed in the game', {
      reason: 'patcher-missing',
    });
  }
  if (await context.isRunning(PROCESSES)) {
    throw new AppError('FILE_LOCKED', 'The game is running', { reason: 'game-running' });
  }

  const unpacked = join(context.tempDir, 'table');
  await extractZip(zipPath, unpacked);
  const tablesDir = join(unpacked, 'Mods', 'Config', 'MSCLocAPI');
  const name = (await readdir(tablesDir)).find((file) => file.toLowerCase().endsWith('.json'));
  if (name === undefined) {
    throw new AppError('PACK_VERIFY_FAILED', 'The built archive has no translation table');
  }
  const content = await readFile(join(tablesDir, name));
  const target = join(where.dir, 'Config', 'MSCLocAPI', name);

  let backupPath: string | null = null;
  if (await exists(target)) {
    const root = join(context.backupsDir, 'tables');
    const store = createBackupStore({ root, now: context.now });
    const manifest = await store.snapshot([target], `table: ${name}`);
    backupPath = join(root, manifest.id);
    for (const old of (await store.list()).slice(KEEP_BACKUPS)) await store.remove(old.id);
  }
  try {
    await writeFileAtomic(target, content);
  } catch (error) {
    if (LOCKED.has(errnoCode(error) ?? '')) {
      throw new AppError('FILE_LOCKED', 'The translation table is in use', {
        reason: 'file-locked',
      });
    }
    throw error;
  }
  return { pakPath: target, order: 'none', originalName: snapshot.mod.name, backupPath };
};
