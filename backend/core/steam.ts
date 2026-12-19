// Поиск игр Steam: корень Steam из реестра → библиотеки из libraryfolders.vdf →
// appmanifest_<appId>.acf → папка установки. Всё асинхронно (MSC-5).

import { readFile, stat } from 'node:fs/promises';
import { join, win32 } from 'node:path';
import { errnoCode } from './errors';
import type { RegistryReader } from './winreg';

export type VdfValue = string | VdfObject;
export interface VdfObject {
  [key: string]: VdfValue;
}

/** Разбор формата KeyValues (VDF/ACF): `"ключ" "значение"` и `"ключ" { … }`. */
export function parseVdf(text: string): VdfObject {
  const tokens = tokenize(text);
  let position = 0;

  const readObject = (nested: boolean): VdfObject => {
    const result: VdfObject = {};
    while (position < tokens.length) {
      const token = tokens[position];
      if (token === undefined) break;
      if (token.type === 'close') {
        if (!nested) throw new SyntaxError('Unexpected } in VDF');
        position += 1;
        return result;
      }
      if (token.type !== 'string') throw new SyntaxError('Expected a key in VDF');
      position += 1;
      const next = tokens[position];
      if (next === undefined) throw new SyntaxError('Unexpected end of VDF');
      position += 1;
      if (next.type === 'open') result[token.value] = readObject(true);
      else if (next.type === 'string') result[token.value] = next.value;
      else throw new SyntaxError('Unexpected } in VDF');
    }
    if (nested) throw new SyntaxError('Unclosed { in VDF');
    return result;
  };

  return readObject(false);
}

type Token = { type: 'string'; value: string } | { type: 'open' } | { type: 'close' };

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let index = 0;
  while (index < text.length) {
    const char = text.charAt(index);
    if (/\s/.test(char)) {
      index += 1;
    } else if (char === '/' && text.charAt(index + 1) === '/') {
      const end = text.indexOf('\n', index);
      index = end === -1 ? text.length : end + 1;
    } else if (char === '{') {
      tokens.push({ type: 'open' });
      index += 1;
    } else if (char === '}') {
      tokens.push({ type: 'close' });
      index += 1;
    } else if (char === '"') {
      let value = '';
      index += 1;
      while (index < text.length && text.charAt(index) !== '"') {
        if (text.charAt(index) === '\\' && index + 1 < text.length) {
          const escaped = text.charAt(index + 1);
          value += escaped === 'n' ? '\n' : escaped === 't' ? '\t' : escaped;
          index += 2;
        } else {
          value += text.charAt(index);
          index += 1;
        }
      }
      if (index >= text.length) throw new SyntaxError('Unterminated string in VDF');
      index += 1;
      tokens.push({ type: 'string', value });
    } else {
      // Значение без кавычек (встречается в старых файлах).
      const match = /^[^\s{}"]+/.exec(text.slice(index));
      const value = match?.[0] ?? char;
      tokens.push({ type: 'string', value });
      index += value.length;
    }
  }
  return tokens;
}

function child(object: VdfObject, key: string): VdfValue | undefined {
  const found = Object.keys(object).find((name) => name.toLowerCase() === key.toLowerCase());
  return found === undefined ? undefined : object[found];
}

/** Пути библиотек из `libraryfolders.vdf` (новый формат с `path` и старый со строками). */
export function parseLibraryFolders(text: string): string[] {
  const root = child(parseVdf(text), 'libraryfolders');
  if (root === undefined || typeof root === 'string') return [];
  const paths: string[] = [];
  for (const [key, value] of Object.entries(root)) {
    if (!/^\d+$/.test(key)) continue;
    const path = typeof value === 'string' ? value : child(value, 'path');
    if (typeof path === 'string' && path !== '') paths.push(win32.normalize(path));
  }
  return paths;
}

export interface AppManifest {
  appId: number;
  name: string;
  installDir: string;
}

export function parseAppManifest(text: string): AppManifest | null {
  const state = child(parseVdf(text), 'AppState');
  if (state === undefined || typeof state === 'string') return null;
  const appId = child(state, 'appid');
  const installDir = child(state, 'installdir');
  const name = child(state, 'name');
  if (typeof appId !== 'string' || typeof installDir !== 'string' || installDir === '') return null;
  return { appId: Number(appId), name: typeof name === 'string' ? name : '', installDir };
}

export interface SteamApp {
  appId: number;
  name: string;
  /** Папка игры: `<библиотека>\steamapps\common\<installdir>`. */
  path: string;
  library: string;
}

export interface SteamLocator {
  findRoots(): Promise<string[]>;
  findApp(appId: number): Promise<SteamApp | null>;
}

export function createSteamLocator(options: {
  registry: RegistryReader;
  env?: NodeJS.ProcessEnv;
}): SteamLocator {
  const env = options.env ?? process.env;

  async function findRoots(): Promise<string[]> {
    const fromRegistry = await Promise.all([
      options.registry
        .readStrings('HKEY_CURRENT_USER\\Software\\Valve\\Steam')
        .then((v) => v.get('SteamPath')),
      options.registry
        .readStrings('HKEY_LOCAL_MACHINE\\SOFTWARE\\WOW6432Node\\Valve\\Steam')
        .then((v) => v.get('InstallPath')),
      options.registry
        .readStrings('HKEY_LOCAL_MACHINE\\SOFTWARE\\Valve\\Steam')
        .then((v) => v.get('InstallPath')),
    ]);
    const fallbacks = [env['ProgramFiles(x86)'], env.ProgramFiles].map((base) =>
      base === undefined ? undefined : join(base, 'Steam'),
    );

    const candidates = [...fromRegistry, ...fallbacks]
      .filter((path): path is string => path !== undefined && path !== '')
      .map((path) => win32.normalize(path));
    const unique = [...new Map(candidates.map((path) => [path.toLowerCase(), path])).values()];
    const existing = await Promise.all(
      unique.map(async (path) => ((await isDirectory(path)) ? path : null)),
    );
    return existing.filter((path): path is string => path !== null);
  }

  async function libraries(root: string): Promise<string[]> {
    const text = await readText(join(root, 'steamapps', 'libraryfolders.vdf'));
    let paths: string[] = [];
    if (text !== null) {
      try {
        paths = parseLibraryFolders(text);
      } catch {
        paths = [];
      }
    }
    return [root, ...paths];
  }

  return {
    findRoots,
    async findApp(appId) {
      const roots = await findRoots();
      const all = (await Promise.all(roots.map(libraries))).flat();
      const unique = [...new Map(all.map((path) => [path.toLowerCase(), path])).values()];

      for (const library of unique) {
        const text = await readText(join(library, 'steamapps', `appmanifest_${appId}.acf`));
        if (text === null) continue;
        let manifest: AppManifest | null;
        try {
          manifest = parseAppManifest(text);
        } catch {
          continue;
        }
        if (manifest?.appId !== appId) continue;
        const path = join(library, 'steamapps', 'common', manifest.installDir);
        if (await isDirectory(path)) return { appId, name: manifest.name, path, library };
      }
      return null;
    },
  };
}

async function readText(file: string): Promise<string | null> {
  try {
    return await readFile(file, 'utf8');
  } catch (error) {
    const code = errnoCode(error);
    if (code === 'ENOENT' || code === 'ENOTDIR' || code === 'EACCES' || code === 'EPERM')
      return null;
    throw error;
  }
}

async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}
