// Компоненты в папке игры (MSC: патчер MSCLoc API): состояние по SHA-256, установка и
// удаление с бэкапом. Файл берётся у менеджера инструментов (скачан и проверен по SHA-256),
// в игру кладётся через временный файл и переименование и сверяется ещё раз. Пока игра
// запущена, ничего не трогаем (как с порядком загрузки BG3).
import { copyFile, mkdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { ComponentStatus } from '@shared/games';
import { renameWithRetry } from '../../core/atomic';
import { createBackupStore } from '../../core/backup';
import { AppError, errnoCode } from '../../core/errors';
import { hashFile } from '../../core/hash';
import type { Logger } from '../../core/log-types';
import type { GameComponent, GameModule } from '../../games/contract';
import type { ToolInstallProgress, ToolManager } from '../tools/tool-manager';

/** Сколько бэкапов хранить на компонент. */
export const KEEP_COMPONENT_BACKUPS = 10;
const LOCKED = new Set(['EBUSY', 'EPERM', 'EACCES']);

export interface ComponentDeps {
  tools: ToolManager;
  /** Папка бэкапов приложения (`backups`): бэкапы компонентов — `backups\<GAME>\components`. */
  backupsDir: string;
  /** «Документы» и папка пользователя: туда MSCLoader может перенести папку модов. */
  dirs: { documents: string; home: string };
  isRunning(images: readonly string[]): Promise<boolean>;
  log: Logger;
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

const locked = (error: unknown): unknown =>
  LOCKED.has(errnoCode(error) ?? '')
    ? new AppError(
        'FILE_LOCKED',
        'A file in the game folder is in use',
        { reason: 'file-locked' },
        {
          cause: error,
        },
      )
    : error;

export async function componentStatus(
  component: GameComponent,
  gamePath: string | null,
  deps: Pick<ComponentDeps, 'dirs'>,
): Promise<ComponentStatus> {
  const base = { id: component.id, reason: null, installedVersion: null, location: null };
  if (gamePath === null) return { ...base, state: 'unavailable', reason: 'no-game' };
  const where = await component.locate(gamePath, deps.dirs);
  if (!where.ok) return { ...base, state: 'blocked', reason: where.reason };
  const location = where.dir;
  let sha256: string;
  try {
    sha256 = (await hashFile(join(location, component.fileName))).sha256;
  } catch (error) {
    if (errnoCode(error) === 'ENOENT') return { ...base, state: 'missing', location };
    throw error;
  }
  if (sha256 === component.package.sha256) {
    return { ...base, state: 'installed', installedVersion: component.package.version, location };
  }
  const known = component.knownVersions[sha256];
  if (known !== undefined) return { ...base, state: 'update', installedVersion: known, location };
  return { ...base, state: 'foreign', location };
}

/** Папка компонента в игре; игра запущена или загрузчика нет — ошибка. */
async function prepare(
  component: GameComponent,
  gamePath: string,
  deps: ComponentDeps,
): Promise<string> {
  const where = await component.locate(gamePath, deps.dirs);
  if (!where.ok) {
    throw new AppError('NOT_FOUND', 'The game has no supported mod loader', {
      reason: where.reason,
    });
  }
  if (await deps.isRunning(component.processes)) {
    throw new AppError('FILE_LOCKED', 'The game is running', { reason: 'game-running' });
  }
  return where.dir;
}

/** Копия файлов компонента перед изменением; старые бэкапы сверх лимита удаляются. */
async function backup(
  game: GameModule,
  component: GameComponent,
  dir: string,
  action: 'install' | 'remove',
  deps: ComponentDeps,
): Promise<string | null> {
  const files = [component.fileName, ...component.leftovers].map((name) => join(dir, name));
  const present = await Promise.all(files.map(exists));
  if (!present.includes(true)) return null;
  const store = createBackupStore({ root: join(deps.backupsDir, game.folder, 'components') });
  const manifest = await store.snapshot(files, `${component.id}: ${action}`);
  const own = (await store.list()).filter((item) => item.label.startsWith(`${component.id}:`));
  for (const old of own.slice(KEEP_COMPONENT_BACKUPS)) await store.remove(old.id);
  return manifest.id;
}

export async function installComponent(
  game: GameModule,
  component: GameComponent,
  gamePath: string,
  deps: ComponentDeps,
  options: { signal: AbortSignal; onProgress: (progress: ToolInstallProgress) => void },
): Promise<void> {
  const dir = await prepare(component, gamePath, deps);
  let tool = await deps.tools.status(game.folder, component.package);
  if (tool.state !== 'installed' || tool.entryPath === null) {
    tool = await deps.tools.install(game.folder, component.package, options);
  }
  if (tool.entryPath === null) throw new AppError('INTERNAL', 'Component file is missing');
  const backupId = await backup(game, component, dir, 'install', deps);

  const target = join(dir, component.fileName);
  const temp = `${target}.ultima-tmp`;
  try {
    await mkdir(dir, { recursive: true });
    await copyFile(tool.entryPath, temp);
    await renameWithRetry(temp, target);
    for (const name of component.leftovers) await rm(join(dir, name), { force: true });
  } catch (error) {
    await rm(temp, { force: true }).catch(() => undefined);
    throw locked(error);
  }
  if ((await hashFile(target)).sha256 !== component.package.sha256) {
    throw new AppError('INTEGRITY', 'The installed component does not match its release', {
      component: component.id,
    });
  }
  deps.log.info(`${game.descriptor.id}: component installed`, {
    component: component.id,
    version: component.package.version,
    dir,
    backup: backupId,
  });
}

export async function removeComponent(
  game: GameModule,
  component: GameComponent,
  gamePath: string,
  deps: ComponentDeps,
): Promise<void> {
  const dir = await prepare(component, gamePath, deps);
  const backupId = await backup(game, component, dir, 'remove', deps);
  try {
    for (const name of [component.fileName, ...component.leftovers]) {
      await rm(join(dir, name), { force: true });
    }
  } catch (error) {
    throw locked(error);
  }
  deps.log.info(`${game.descriptor.id}: component removed`, {
    component: component.id,
    dir,
    backup: backupId,
  });
}
