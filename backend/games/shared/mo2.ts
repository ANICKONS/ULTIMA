// Mod Organizer 2: экземпляр (`ModOrganizer.ini`), его профили и список модов профиля.
// Только чтение. Портативный экземпляр — папка с `ModOrganizer.exe` и `ModOrganizer.ini`,
// общий — `%LOCALAPPDATA%\ModOrganizer\<имя>`; в обоих случаях выбирается папка с ini.
// Значения ini записаны QSettings (Qt): кавычки, экранирование и `@ByteArray(…)`.
import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { AppError, errnoCode } from '../../core/errors';
import { iniValue, parseIni, type IniData } from '../../core/ini';

export interface Mo2Instance {
  /** Папка с `ModOrganizer.ini`. */
  dir: string;
  /** Версия MO2, которая последней сохраняла ini. */
  version: string | null;
  /** Игра экземпляра, как её называет плагин MO2 (`Baldur's Gate 3`). */
  gameName: string;
  gamePath: string | null;
  /** Профиль, выбранный сейчас в MO2. */
  selectedProfile: string | null;
  modsDir: string;
  profilesDir: string;
  overwriteDir: string;
  /** Папки профилей по имени. */
  profiles: string[];
}

export interface Mo2ModEntry {
  name: string;
  enabled: boolean;
  separator: boolean;
}

/** Символы, которых не бывает в имени папки мода: такая строка списка пропускается. */
const BAD_NAME = /[\\/:*?"<>|]|^\.\.?$|^\s|\s$/;

/** Снятие экранирования QSettings: `\\`, `\"`, `\n`…, `\xHHHH` и восьмеричные коды. */
function unescapeQt(raw: string): string {
  let text = raw.trim();
  if (text.length >= 2 && text.startsWith('"') && text.endsWith('"')) text = text.slice(1, -1);
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i] ?? '';
    if (ch !== '\\' || i + 1 >= text.length) {
      out += ch;
      continue;
    }
    i += 1;
    const next = text[i] ?? '';
    const simple: Record<string, string> = {
      a: '\x07',
      b: '\b',
      f: '\f',
      n: '\n',
      r: '\r',
      t: '\t',
      v: '\v',
    };
    if (next === 'x') {
      let digits = '';
      while (i + 1 < text.length && /[0-9a-fA-F]/.test(text[i + 1] ?? '')) {
        i += 1;
        digits += text[i];
      }
      out += digits === '' ? 'x' : String.fromCodePoint(Number.parseInt(digits, 16) & 0xffff);
    } else if (/[0-7]/.test(next)) {
      let digits = next;
      while (i + 1 < text.length && /[0-7]/.test(text[i + 1] ?? '')) {
        i += 1;
        digits += text[i];
      }
      out += String.fromCodePoint(Number.parseInt(digits, 8) & 0xffff);
    } else {
      out += simple[next] ?? next;
    }
  }
  return out;
}

/**
 * Значение ini, как его прочитал бы MO2. `@ByteArray(…)` — байты строки в UTF-8: Qt пишет
 * их по одному символу на байт, поэтому путь с кириллицей сначала собирается обратно в байты.
 */
export function decodeQtValue(raw: string): string {
  const text = unescapeQt(raw);
  if (text.startsWith('@@')) return text.slice(1);
  const bytes = /^@ByteArray\(([\s\S]*)\)$/.exec(text)?.[1];
  if (bytes === undefined) return text;
  if ([...bytes].some((ch) => (ch.codePointAt(0) ?? 0) > 0xff)) return bytes;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(bytes, 'latin1'));
  } catch {
    return bytes;
  }
}

function value(ini: IniData, section: string, key: string): string | null {
  const raw = iniValue(ini, section, key);
  if (raw === null) return null;
  const decoded = decodeQtValue(raw).trim();
  return decoded === '' ? null : decoded;
}

/** Папка из настроек MO2: `%BASE_DIR%` — базовая папка, относительный путь — от неё же. */
function configuredDir(ini: IniData, key: string, baseDir: string, fallback: string): string {
  const configured = value(ini, 'Settings', key);
  if (configured === null) return join(baseDir, fallback);
  return resolve(baseDir, configured.replace(/%BASE_DIR%/gi, baseDir));
}

async function listDirs(dir: string): Promise<string[]> {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isDirectory() && !BAD_NAME.test(entry.name))
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b));
  } catch (error) {
    if (errnoCode(error) === 'ENOENT') return [];
    throw error;
  }
}

/** Экземпляр MO2 в папке. Нет `ModOrganizer.ini` — NOT_FOUND (`reason: not-mo2`). */
export async function readMo2Instance(dir: string): Promise<Mo2Instance> {
  let text: string;
  try {
    text = await readFile(join(dir, 'ModOrganizer.ini'), 'utf8');
  } catch (error) {
    const code = errnoCode(error);
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      throw new AppError('NOT_FOUND', 'ModOrganizer.ini is not in the folder', {
        reason: 'not-mo2',
      });
    }
    throw error;
  }
  const ini = parseIni(text);
  const baseSetting = value(ini, 'Settings', 'base_directory');
  const baseDir = baseSetting === null ? dir : resolve(dir, baseSetting);
  const profilesDir = configuredDir(ini, 'profiles_directory', baseDir, 'profiles');
  return {
    dir,
    version: value(ini, 'General', 'version'),
    gameName: value(ini, 'General', 'gameName') ?? '',
    gamePath: value(ini, 'General', 'gamePath'),
    selectedProfile: value(ini, 'General', 'selected_profile'),
    modsDir: configuredDir(ini, 'mod_directory', baseDir, 'mods'),
    profilesDir,
    overwriteDir: configuredDir(ini, 'overwrite_directory', baseDir, 'overwrite'),
    profiles: await listDirs(profilesDir),
  };
}

/** Папка профиля экземпляра. Неизвестный профиль — NOT_FOUND (`reason: no-profile`). */
export function profileDir(instance: Mo2Instance, profile: string): string {
  if (!instance.profiles.includes(profile)) {
    throw new AppError('NOT_FOUND', 'Unknown MO2 profile', { reason: 'no-profile' });
  }
  return join(instance.profilesDir, profile);
}

/**
 * `modlist.txt` профиля: первая строка — самый высокий приоритет. `+` — включён, `-` —
 * выключен, `*` — не управляется MO2 (DLC), `#` — комментарий. Разделители — `<имя>_separator`.
 */
export async function readModList(profileDirPath: string): Promise<Mo2ModEntry[]> {
  let text: string;
  try {
    text = await readFile(join(profileDirPath, 'modlist.txt'), 'utf8');
  } catch (error) {
    if (errnoCode(error) === 'ENOENT') {
      throw new AppError('NOT_FOUND', 'modlist.txt is not in the profile', {
        reason: 'no-modlist',
      });
    }
    throw error;
  }
  const entries: Mo2ModEntry[] = [];
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const flag = line[0];
    if (flag !== '+' && flag !== '-' && flag !== '*') continue;
    const name = line.slice(1);
    if (name === '' || BAD_NAME.test(name)) continue;
    entries.push({ name, enabled: flag === '+', separator: name.endsWith('_separator') });
  }
  return entries;
}
