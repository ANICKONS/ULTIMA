import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTempDir } from '../../../tests/helpers/temp';
import { parseIni, iniValue } from '../../core/ini';
import { locateMods } from './loader';

// Как в настоящей игре с MSCLoader 1.4.2 (doorstop 4).
const CONFIG = (mods: string | null) =>
  [
    '[General]',
    'enabled = true',
    'target_assembly = mysummercar_Data\\Managed\\MSCLoader.Preloader.dll',
    '[MSCLoader]',
    ...(mods === null ? [] : [`mods = ${mods}`]),
    'skipIntro = false',
  ].join('\r\n');

describe('MSCLoader: папка модов', () => {
  let temp: Awaited<ReturnType<typeof createTempDir>>;
  let game: string;
  const dirs = () => ({ documents: join(temp.dir, 'Docs'), home: join(temp.dir, 'User') });

  beforeEach(async () => {
    temp = await createTempDir();
    game = join(temp.dir, 'My Summer Car');
    await mkdir(join(game, 'mysummercar_Data', 'Managed'), { recursive: true });
    await writeFile(join(game, 'mysummercar.exe'), '');
  });
  afterEach(() => temp.cleanup());

  const installLoader = async (mods: string | null) => {
    await writeFile(join(game, 'mysummercar_Data', 'Managed', 'MSCLoader.Preloader.dll'), '');
    await writeFile(join(game, 'winhttp.dll'), '');
    await writeFile(join(game, 'doorstop_config.ini'), CONFIG(mods));
  };

  it('без MSCLoader — loader-missing', async () => {
    expect(await locateMods(game, dirs())).toEqual({ ok: false, reason: 'loader-missing' });
    await writeFile(join(game, 'doorstop_config.ini'), CONFIG('GF')); // одного конфига мало
    expect(await locateMods(game, dirs())).toEqual({ ok: false, reason: 'loader-missing' });
  });

  it('GF и без ключа — папка игры, MD — «Документы», AD — LocalLow', async () => {
    await installLoader('GF');
    expect(await locateMods(game, dirs())).toEqual({ ok: true, dir: join(game, 'Mods') });
    await installLoader(null);
    expect(await locateMods(game, dirs())).toEqual({ ok: true, dir: join(game, 'Mods') });
    await installLoader('MD');
    expect(await locateMods(game, dirs())).toEqual({
      ok: true,
      dir: join(temp.dir, 'Docs', 'MySummerCar', 'Mods'),
    });
    await installLoader('ad');
    expect(await locateMods(game, dirs())).toEqual({
      ok: true,
      dir: join(temp.dir, 'User', 'AppData', 'LocalLow', 'Amistech', 'My Summer Car', 'Mods'),
    });
  });

  it('MelonLoader — loader-unsupported', async () => {
    await installLoader('GF');
    await mkdir(join(game, 'MelonLoader'));
    expect(await locateMods(game, dirs())).toEqual({ ok: false, reason: 'loader-unsupported' });
  });
});

describe('INI', () => {
  it('секции и ключи без учёта регистра, комментарии и BOM пропускаются', () => {
    const ini = parseIni(
      '\uFEFF; комментарий\n[General]\nTarget_Assembly = a.dll\n# ещё\n[MSCLoader]\nmods=MD\nбез равно\n',
    );
    expect(iniValue(ini, 'general', 'target_assembly')).toBe('a.dll');
    expect(iniValue(ini, 'MSCLOADER', 'Mods')).toBe('MD');
    expect(iniValue(ini, 'MSCLoader', 'skipIntro')).toBeNull();
  });
});
