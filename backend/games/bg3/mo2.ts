// Профиль Mod Organizer 2 у BG3: включённые моды с паками и порядок загрузки модулей.
// Паки лежат в `<mods>\<мод>\PAK_FILES\*.pak` (так их раскладывает плагин BG3 для MO2),
// порядок загрузки — `modsettings.lsx` профиля, его пишет тот же плагин. Чтение — для скана;
// пишет только установка перевода (`shared/mo2-install.ts`). `modsettings.lsx` она не трогает:
// плагины BG3 (официальный и неофициальный) строят его заново по приоритету модов при каждом
// запуске игры из MO2.
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { withLanguageSuffix } from '@shared/languages';
import { errnoCode } from '../../core/errors';
import { mapLimit } from '../../core/map-limit';
import type { ModpackPak, ModpackProfile, ModpackSource } from '../contract';
import { extractZip } from '../../core/archive';
import { AppError } from '../../core/errors';
import { profileDir, readModList, readMo2Instance, type Mo2Instance } from '../shared/mo2';
import { assertMo2Idle, installMo2Mod } from '../shared/mo2-install';
import { GAME_PROCESSES } from './install';
import { bg3MenuRequests } from './modpack/menu';
import { packBg3Modpack } from './modpack/pack';
import { readPakFolder } from './modpack/folder';
import { scanBg3Modpack } from './modpack/scan';
import { listModules } from './modsettings';
import { toLarianFolder } from './folder';

const PAK_DIR = 'PAK_FILES';
/** Папок модов в сборке — тысячи: читаем по 16 одновременно. */
const READ_CONCURRENCY = 16;

async function modPaks(modsDir: string, mod: string): Promise<ModpackPak[]> {
  const dir = join(modsDir, mod, PAK_DIR);
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (error) {
    const code = errnoCode(error);
    if (code === 'ENOENT' || code === 'ENOTDIR') return [];
    throw error;
  }
  const paks: ModpackPak[] = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.pak')) continue;
    const path = join(dir, entry.name);
    const info = await stat(path);
    paks.push({ path, size: info.size, mtimeMs: Math.floor(info.mtimeMs) });
  }
  return paks.sort((a, b) => a.path.localeCompare(b.path));
}

async function readLoadOrder(dir: string): Promise<ModpackProfile['loadOrder']> {
  let xml: string;
  try {
    xml = await readFile(join(dir, 'modsettings.lsx'), 'utf8');
  } catch (error) {
    if (errnoCode(error) === 'ENOENT') return [];
    throw error;
  }
  return listModules(xml).map(({ uuid, folder, name }) => ({ uuid, folder, name }));
}

export async function readBg3Profile(instance: Mo2Instance, name: string): Promise<ModpackProfile> {
  const dir = profileDir(instance, name);
  // В modlist.txt первым идёт самый высокий приоритет; приоритет 0 — самый низкий. В MO2
  // разделитель стоит над своими модами, то есть в файле — сразу после них.
  const ascending = (await readModList(dir)).reverse();
  const enabled: { name: string; category: string | null }[] = [];
  let category: string | null = null;
  for (const entry of ascending) {
    if (entry.separator) category = separatorName(entry.name) || null;
    else if (entry.enabled) enabled.push({ name: entry.name, category });
  }
  const paks = await mapLimit(enabled, READ_CONCURRENCY, (entry) =>
    modPaks(instance.modsDir, entry.name),
  );
  const mods = enabled
    .map((entry, priority) => ({ ...entry, priority, paks: paks[priority] ?? [] }))
    .filter((mod) => mod.paks.length > 0);
  return { name, dir, enabledMods: enabled.length, mods, loadOrder: await readLoadOrder(dir) };
}

/** Имя разделителя в MO2 без `_separator`. */
function separatorName(entry: string): string {
  return entry.slice(0, -'_separator'.length).trim();
}

export const bg3Modpacks: ModpackSource = {
  mo2GameNames: ["Baldur's Gate 3"],
  readInstance: readMo2Instance,
  readProfile: readBg3Profile,
  readFolder: readPakFolder,
  scan: scanBg3Modpack,
  pack: packBg3Modpack,
  menuRequests: bg3MenuRequests,
  defaultPack(name, language, uuid) {
    const packName = withLanguageSuffix(name, language);
    return { name: packName, folder: toLarianFolder(packName, uuid) };
  },
  folderOf: (name, uuid) => toLarianFolder(name, uuid),
  assertCanInstall: (isRunning) => assertMo2Idle({ isRunning, gameProcesses: GAME_PROCESSES }),
  async install(input, context) {
    const unpacked = join(context.tempDir, 'install');
    await extractZip(input.zipPath, unpacked, {
      select: (path) => (path === input.pakName ? input.pakName : null),
      ...(context.signal === undefined ? {} : { signal: context.signal }),
    });
    let data: Buffer;
    try {
      data = await readFile(join(unpacked, input.pakName));
    } catch {
      throw new AppError('PACK_VERIFY_FAILED', 'The built archive has no pak', {
        reason: 'no-pak',
      });
    }
    context.progress('mo2', 0, 1);
    const result = await installMo2Mod(
      {
        instance: input.instance,
        profile: input.profile,
        mod: input.mod,
        files: [{ path: `${PAK_DIR}/${input.pakName}`, data }],
        meta: { gameName: 'baldursgate3', version: input.version, comments: 'ULTIMA' },
        disable: input.previous,
      },
      {
        backupsDir: context.backupsDir,
        isRunning: context.isRunning,
        now: context.now,
        gameProcesses: GAME_PROCESSES,
      },
    );
    return {
      mod: input.mod,
      modDir: result.modDir,
      pakPath: result.files[0] ?? '',
      order: result.order,
      disabled: result.disabled,
      backupPath: result.backupPath,
    };
  },
};
