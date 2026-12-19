// MSCLoader в папке My Summer Car: установлен ли он и где его папка модов. Папка игры только
// читается. Признаки — как у установщика MSCLoader 1.4.2: `MSCLoader.Preloader.dll`,
// `winhttp.dll` (doorstop) и `doorstop_config.ini` в корне игры. Папку модов задаёт ключ
// `[MSCLoader] mods`: `GF` (или нет ключа) — `<игра>\Mods`, `MD` — «Документы»\MySummerCar\Mods,
// `AD` — `AppData\LocalLow\Amistech\My Summer Car\Mods` (MSCLoader.Preloader, MainEntry.cs;
// в 1.x всегда бралась `<игра>\Mods` — MSC-1).
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { iniValue, parseIni } from '../../core/ini';
import type { ComponentLocation } from '../contract';

const PRELOADER = join('mysummercar_Data', 'Managed', 'MSCLoader.Preloader.dll');
const DOORSTOP = 'winhttp.dll';
const CONFIG = 'doorstop_config.ini';

async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

export async function locateMods(
  gamePath: string,
  dirs: { documents: string; home: string },
): Promise<ComponentLocation> {
  // MelonLoader подменяет тот же вход в игру: с ним моды MSCLoader не работают.
  if (
    (await exists(join(gamePath, 'MelonLoader'))) ||
    (await isFile(join(gamePath, 'version.dll')))
  ) {
    return { ok: false, reason: 'loader-unsupported' };
  }
  const installed = await Promise.all(
    [PRELOADER, DOORSTOP, CONFIG].map((file) => isFile(join(gamePath, file))),
  );
  if (installed.includes(false)) return { ok: false, reason: 'loader-missing' };

  let mode: string;
  try {
    const ini = parseIni(await readFile(join(gamePath, CONFIG), 'utf8'));
    mode = (iniValue(ini, 'MSCLoader', 'mods') ?? 'GF').toUpperCase();
  } catch {
    return { ok: false, reason: 'loader-missing' };
  }
  if (mode === 'MD') return { ok: true, dir: join(dirs.documents, 'MySummerCar', 'Mods') };
  if (mode === 'AD') {
    return {
      ok: true,
      dir: join(dirs.home, 'AppData', 'LocalLow', 'Amistech', 'My Summer Car', 'Mods'),
    };
  }
  return { ok: true, dir: join(gamePath, 'Mods') };
}
