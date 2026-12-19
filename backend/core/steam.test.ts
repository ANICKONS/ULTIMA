import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTempDir } from '../../tests/helpers/temp';
import { createSteamLocator, parseAppManifest, parseLibraryFolders, parseVdf } from './steam';
import type { RegistryReader } from './winreg';

const libraryFoldersNew = `
"libraryfolders"
{
	"0"
	{
		"path"		"C:\\\\Program Files (x86)\\\\Steam"
		"label"		""
		"apps"
		{
			"228980"		"0"
		}
	}
	"1"
	{
		"path"		"D:\\\\Игры\\\\SteamLibrary"
		"apps"		{ "1086940" "150000000000" }
	}
}`;

const libraryFoldersOld = `
"LibraryFolders"
{
	"TimeNextStatsReport"		"1600000000"
	"ContentStatsID"		"-123"
	"1"		"E:\\\\Steam Library"
}`;

const appManifest = `
"AppState"
{
	"appid"		"516750"
	"Universe"		"1"
	"name"		"My Summer Car"
	"installdir"		"My Summer Car"
	// комментарий
	"UserConfig" { "language" "english" }
}`;

describe('VDF', () => {
  it('разбирает вложенные объекты, экранирование и комментарии', () => {
    const parsed = parseVdf(appManifest);
    expect(parsed).toEqual({
      AppState: {
        appid: '516750',
        Universe: '1',
        name: 'My Summer Car',
        installdir: 'My Summer Car',
        UserConfig: { language: 'english' },
      },
    });
  });

  it('libraryfolders.vdf: новый формат с path и старый со строками', () => {
    expect(parseLibraryFolders(libraryFoldersNew)).toEqual([
      'C:\\Program Files (x86)\\Steam',
      'D:\\Игры\\SteamLibrary',
    ]);
    expect(parseLibraryFolders(libraryFoldersOld)).toEqual(['E:\\Steam Library']);
  });

  it('appmanifest: id, имя и папка установки', () => {
    expect(parseAppManifest(appManifest)).toEqual({
      appId: 516750,
      name: 'My Summer Car',
      installDir: 'My Summer Car',
    });
  });

  it('битый файл — SyntaxError', () => {
    expect(() => parseVdf('"a" { "b" "c"')).toThrow(SyntaxError);
  });
});

describe('SteamLocator', () => {
  let temp: Awaited<ReturnType<typeof createTempDir>>;

  beforeEach(async () => {
    temp = await createTempDir();
  });

  afterEach(async () => {
    await temp.cleanup();
  });

  it('находит игру во второй библиотеке по appmanifest (кириллица в пути)', async () => {
    const steam = join(temp.dir, 'Steam');
    const library = join(temp.dir, 'Игры', 'SteamLibrary');
    await mkdir(join(steam, 'steamapps'), { recursive: true });
    await mkdir(join(library, 'steamapps', 'common', 'My Summer Car'), { recursive: true });
    await writeFile(
      join(steam, 'steamapps', 'libraryfolders.vdf'),
      `"libraryfolders" { "0" { "path" "${steam.replace(/\\/g, '\\\\')}" } "1" { "path" "${library.replace(/\\/g, '\\\\')}" } }`,
    );
    await writeFile(join(library, 'steamapps', 'appmanifest_516750.acf'), appManifest);

    const registry: RegistryReader = {
      readStrings: (key) =>
        Promise.resolve(
          key.startsWith('HKEY_CURRENT_USER')
            ? new Map([['SteamPath', steam.replace(/\\/g, '/')]])
            : new Map(),
        ),
    };
    const locator = createSteamLocator({ registry, env: {} });

    expect(await locator.findRoots()).toEqual([steam]);
    expect(await locator.findApp(516750)).toEqual({
      appId: 516750,
      name: 'My Summer Car',
      path: join(library, 'steamapps', 'common', 'My Summer Car'),
      library,
    });
    expect(await locator.findApp(1086940)).toBeNull();
  });

  it('без Steam — пустой результат, без ошибок', async () => {
    const registry: RegistryReader = { readStrings: () => Promise.resolve(new Map()) };
    const locator = createSteamLocator({ registry, env: { ProgramFiles: join(temp.dir, 'none') } });
    expect(await locator.findRoots()).toEqual([]);
    expect(await locator.findApp(516750)).toBeNull();
  });
});
