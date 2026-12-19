// Установка перевода в BG3 одной кнопкой: пак в `Mods` и запись в порядке загрузки сразу
// после оригинала. Порядок загрузки — `PlayerProfiles\Public\modsettings.lsx`; перед
// изменением он копируется в бэкапы приложения. Пока игра запущена, ничего не трогаем:
// при выходе она перезаписывает modsettings.lsx своей копией.
import { copyFile, mkdir, readdir, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { renameWithRetry, writeFileAtomic } from '../../core/atomic';
import { extractZip } from '../../core/archive';
import { AppError, errnoCode } from '../../core/errors';
import type { InstallContext, InstallOutcome } from '../contract';
import { placeAfterOriginal, type ModuleEntry } from './modsettings';

/** Процессы игры: Vulkan и DirectX 11. */
export const GAME_PROCESSES: readonly string[] = ['bg3.exe', 'bg3_dx11.exe'];

/** Сколько копий modsettings.lsx хранить. */
const KEEP_BACKUPS = 10;

export function larianDataDir(localAppData: string): string {
  return join(localAppData, 'Larian Studios', "Baldur's Gate 3");
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (errnoCode(error) === 'ENOENT') return false;
    throw error;
  }
}

async function backup(source: string, dir: string, now: Date): Promise<string> {
  await mkdir(dir, { recursive: true });
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const target = join(dir, `modsettings-${stamp}.lsx`);
  await copyFile(source, target);
  const old = (await readdir(dir))
    .filter((name) => /^modsettings-.+\.lsx$/.test(name))
    .sort()
    .slice(0, -KEEP_BACKUPS);
  await Promise.all(old.map((name) => rm(join(dir, name), { force: true })));
  return target;
}

export async function installTranslation(
  input: {
    zipPath: string;
    entry: ModuleEntry;
    /** UUID оригинала; `null` — у него нет meta.lsx. */
    originalUuid: string | null;
    originalName: string;
  },
  context: InstallContext,
): Promise<InstallOutcome> {
  if (await context.isRunning(GAME_PROCESSES)) {
    throw new AppError('FILE_LOCKED', 'The game is running', { reason: 'game-running' });
  }
  const dataDir = larianDataDir(context.localAppData);
  const settingsPath = join(dataDir, 'PlayerProfiles', 'Public', 'modsettings.lsx');
  if (!(await exists(settingsPath))) {
    throw new AppError('NOT_FOUND', 'modsettings.lsx not found', { reason: 'no-game-data' });
  }
  // Порядок загрузки считаем до копирования пака: конфликт или чужой формат не должны
  // оставлять в Mods файл, который никуда не подключён.
  const raw = await readFile(settingsPath);
  const bom = raw[0] === 0xef && raw[1] === 0xbb && raw[2] === 0xbf;
  const text = raw.subarray(bom ? 3 : 0).toString('utf8');
  const placed = placeAfterOriginal(text, input.entry, input.originalUuid);

  const pakName = `${input.entry.folder}.pak`;
  const unpacked = join(context.tempDir, 'unpacked');
  await extractZip(input.zipPath, unpacked, {
    select: (path) => (path === pakName ? pakName : null),
    ...(context.signal === undefined ? {} : { signal: context.signal }),
  });
  const modsDir = join(dataDir, 'Mods');
  await mkdir(modsDir, { recursive: true });
  const pakPath = join(modsDir, pakName);
  const partial = join(modsDir, `.${pakName}.${context.now().getTime()}.tmp`);
  try {
    await copyFile(join(unpacked, pakName), partial);
    await renameWithRetry(partial, pakPath);
  } catch (error) {
    await rm(partial, { force: true });
    if (errnoCode(error) === 'EBUSY' || errnoCode(error) === 'EPERM') {
      throw new AppError(
        'FILE_LOCKED',
        'Mod file is locked',
        { reason: 'pak-locked' },
        { cause: error },
      );
    }
    throw error;
  }

  let backupPath: string | null = null;
  if (placed.xml !== text) {
    backupPath = await backup(settingsPath, context.backupsDir, context.now());
    await writeFileAtomic(settingsPath, (bom ? '\uFEFF' : '') + placed.xml);
  }
  return { pakPath, order: placed.status, originalName: input.originalName, backupPath };
}
