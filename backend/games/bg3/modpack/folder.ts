// Сборка из папки с паками (автор сборки распаковал все моды, папка `Mods`, которую разворачивает
// Vortex, или любая другая). Каждый пак — мод; имя — из meta.lsx при скане, иначе имя файла;
// пак во вложенной папке получает её имя категорией. Порядок загрузки — `modsettings.lsx` в самой
// папке, а у папки `Mods` игры — `PlayerProfiles\Public\modsettings.lsx` рядом. Без него порядок
// по имени файла: какой из паков с одним файлом локализации действует в игре, неизвестно (скан
// считает такие файлы). Только чтение.
import { readdir, readFile, stat } from 'node:fs/promises';
import { basename, dirname, join, relative, sep } from 'node:path';
import { AppError, errnoCode } from '../../../core/errors';
import type { ModpackProfile } from '../../contract';
import { listModules } from '../modsettings';

/** Глубже не ищем: распакованная сборка — папка с паками и, может быть, подпапками. */
const MAX_DEPTH = 6;
const MAX_PAKS = 20_000;

async function findPaks(root: string): Promise<string[]> {
  const found: string[] = [];
  async function walk(dir: string, depth: number): Promise<void> {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch (error) {
      if (depth === 0) throw error;
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (depth < MAX_DEPTH) await walk(path, depth + 1);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.pak')) {
        found.push(path);
        if (found.length > MAX_PAKS) {
          throw new AppError('VALIDATION', 'Too many paks in the folder', { reason: 'too-many' });
        }
      }
    }
  }
  await walk(root, 0);
  return found;
}

/** Где лежит порядок загрузки этой папки; `null` — нет. */
async function loadOrderFile(dir: string): Promise<string | null> {
  const candidates = [join(dir, 'modsettings.lsx')];
  if (basename(dir).toLowerCase() === 'mods') {
    candidates.push(join(dirname(dir), 'PlayerProfiles', 'Public', 'modsettings.lsx'));
  }
  for (const file of candidates) {
    try {
      if ((await stat(file)).isFile()) return file;
    } catch {
      // Следующий.
    }
  }
  return null;
}

export async function readPakFolder(dir: string): Promise<ModpackProfile> {
  let paths: string[];
  try {
    paths = await findPaks(dir);
  } catch (error) {
    const code = errnoCode(error);
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      throw new AppError('NOT_FOUND', 'Folder not found', { reason: 'no-folder' });
    }
    throw error;
  }
  if (paths.length === 0) {
    throw new AppError('NOT_FOUND', 'No paks in the folder', { reason: 'no-paks' });
  }
  const rel = (path: string) => relative(dir, path).split(sep).join('/');
  paths.sort((a, b) => rel(a).toLowerCase().localeCompare(rel(b).toLowerCase()));
  const mods = await Promise.all(
    paths.map(async (path, priority) => {
      const info = await stat(path);
      const parts = rel(path).split('/');
      return {
        name: basename(path).replace(/\.pak$/i, ''),
        nameFromMeta: true,
        priority,
        category: parts.length > 1 ? (parts[0] ?? null) : null,
        paks: [{ path, size: info.size, mtimeMs: Math.floor(info.mtimeMs) }],
      };
    }),
  );
  const orderFile = await loadOrderFile(dir);
  const loadOrder =
    orderFile === null
      ? []
      : listModules(await readFile(orderFile, 'utf8')).map(({ uuid, folder, name }) => ({
          uuid,
          folder,
          name,
        }));
  return { name: basename(dir), dir, enabledMods: mods.length, mods, loadOrder };
}
