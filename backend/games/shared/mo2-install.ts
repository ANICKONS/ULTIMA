// Установка мода в экземпляр Mod Organizer 2 (перевод сборки). MO2 держит список модов в памяти
// и пишет `modlist.txt` заново при любом изменении и при выходе, поэтому пока он запущен,
// ничего не трогаем. Мод — папка `<mods>\<имя>` с файлами и `meta.ini`; в списке профиля он
// первой строкой (самый высокий приоритет: плагины BG3 строят порядок загрузки по приоритету,
// поэтому мод грузится последним). Прежние переводы сборки только выключаются в профиле: их
// папки могут быть нужны другим профилям. Перед записью — бэкап списка и файлов мода.
import { mkdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { writeFileAtomic } from '../../core/atomic';
import { createBackupStore } from '../../core/backup';
import { AppError, errnoCode } from '../../core/errors';
import { resolveInside } from '../../core/fs-safe';
import { profileDir, type Mo2Instance } from './mo2';

export const MO2_PROCESSES: readonly string[] = ['ModOrganizer.exe'];

/** Сколько бэкапов установки хранить на проект. */
const KEEP_BACKUPS = 10;
const LOCKED = new Set(['EBUSY', 'EPERM', 'EACCES']);
const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

export type ModListPlacement = 'added' | 'moved' | 'unchanged';

/**
 * `modlist.txt` с модом первой строкой (после комментариев), включённым; моды из `disable`
 * выключаются. Остальные строки, кодировка и переводы строк — как были.
 */
export function placeFirstInModList(
  text: string,
  mod: string,
  disable: readonly string[],
): { text: string; status: ModListPlacement; disabled: string[] } {
  const bom = text.startsWith('\uFEFF');
  const body = bom ? text.slice(1) : text;
  const newline = body.includes('\n') && !body.includes('\r\n') ? '\n' : '\r\n';
  const lines = body === '' ? [] : body.split(/\r?\n/);
  const trailing = lines.at(-1) === '';
  if (trailing) lines.pop();

  const nameOf = (line: string): string | null => (/^[+\-*]/.test(line) ? line.slice(1) : null);
  let header = 0;
  while (header < lines.length && lines[header]?.startsWith('#') === true) header += 1;
  const existing = lines.findIndex((line) => {
    const name = nameOf(line);
    return name !== null && same(name, mod);
  });
  const status: ModListPlacement =
    existing === -1
      ? 'added'
      : existing === header &&
          lines[header] === `+${mod}` &&
          lines.filter((line) => {
            const name = nameOf(line);
            return name !== null && same(name, mod);
          }).length === 1
        ? 'unchanged'
        : 'moved';

  const disabled: string[] = [];
  const rest = lines.filter((line) => {
    const name = nameOf(line);
    return name === null || !same(name, mod);
  });
  const next = rest.map((line) => {
    const name = nameOf(line);
    if (line.startsWith('+') && name !== null && disable.some((item) => same(item, name))) {
      disabled.push(name);
      return `-${name}`;
    }
    return line;
  });
  next.splice(header, 0, `+${mod}`);
  const out = next.join(newline) + (trailing || lines.length === 0 ? newline : '');
  return { text: (bom ? '\uFEFF' : '') + out, status, disabled };
}

/** `meta.ini` мода: новый — как у MO2 для мода без страницы на Nexus; есть — меняется версия. */
export function buildMetaIni(
  existing: string | null,
  meta: { gameName: string; version: string; comments: string },
): string {
  if (existing !== null && /^\[General\]\s*$/im.test(existing)) {
    const newline = existing.includes('\r\n') ? '\r\n' : '\n';
    const lines = existing.split(/\r?\n/);
    const start = lines.findIndex((line) => /^\[General\]\s*$/i.test(line));
    let end = lines.findIndex((line, index) => index > start && /^\[.+\]\s*$/.test(line));
    if (end === -1) end = lines.length;
    const at = lines.findIndex(
      (line, index) => index > start && index < end && /^version\s*=/i.test(line),
    );
    if (at === -1) lines.splice(start + 1, 0, `version=${meta.version}`);
    else {
      const spaced = /^version\s+=/i.test(lines[at] ?? '');
      lines[at] = spaced ? `version = ${meta.version}` : `version=${meta.version}`;
    }
    return lines.join(newline);
  }
  return [
    '[General]',
    `gameName=${meta.gameName}`,
    'modid=0',
    `version=${meta.version}`,
    'newestVersion=',
    'category=""',
    'installationFile=',
    'repository=',
    `comments=${meta.comments}`,
    'notes=',
    '',
  ].join('\r\n');
}

export interface Mo2InstallInput {
  instance: Mo2Instance;
  profile: string;
  /** Имя мода в MO2 — папка в `mods`. */
  mod: string;
  /** Файлы мода: путь внутри его папки (`PAK_FILES/X.pak`) и содержимое. */
  files: readonly { path: string; data: Uint8Array }[];
  meta: { gameName: string; version: string; comments: string };
  /** Моды, которые выключить в профиле (прежние переводы). */
  disable: readonly string[];
}

export interface Mo2InstallContext {
  /** Папка бэкапов этой установки (проекта). */
  backupsDir: string;
  isRunning(images: readonly string[]): Promise<boolean>;
  now(): Date;
  /** Процессы игры: пока она запущена, её файлы держит виртуальная папка MO2. */
  gameProcesses: readonly string[];
}

export interface Mo2InstallResult {
  modDir: string;
  files: string[];
  order: ModListPlacement;
  disabled: string[];
  backupPath: string;
}

/** Запущен MO2 или игра — FILE_LOCKED (`mo2-running`, `game-running`). */
export async function assertMo2Idle(
  context: Pick<Mo2InstallContext, 'isRunning' | 'gameProcesses'>,
): Promise<void> {
  if (await context.isRunning(MO2_PROCESSES)) {
    throw new AppError('FILE_LOCKED', 'Mod Organizer 2 is running', { reason: 'mo2-running' });
  }
  if (await context.isRunning(context.gameProcesses)) {
    throw new AppError('FILE_LOCKED', 'The game is running', { reason: 'game-running' });
  }
}

export async function installMo2Mod(
  input: Mo2InstallInput,
  context: Mo2InstallContext,
): Promise<Mo2InstallResult> {
  await assertMo2Idle(context);
  const modDir = resolveInside(input.instance.modsDir, input.mod);
  const listPath = join(profileDir(input.instance, input.profile), 'modlist.txt');
  let list: string;
  try {
    list = await readFile(listPath, 'utf8');
  } catch (error) {
    if (errnoCode(error) === 'ENOENT') {
      throw new AppError('NOT_FOUND', 'modlist.txt is not in the profile', {
        reason: 'no-modlist',
      });
    }
    throw error;
  }
  // Всё считается до записи: ошибка не должна оставить мод без строки в списке.
  const placed = placeFirstInModList(
    list,
    input.mod,
    input.disable.filter((name) => !same(name, input.mod)),
  );
  const metaPath = join(modDir, 'meta.ini');
  let meta: string | null = null;
  try {
    meta = await readFile(metaPath, 'utf8');
  } catch (error) {
    if (errnoCode(error) !== 'ENOENT') throw error;
  }
  const targets = input.files.map((file) => resolveInside(modDir, ...file.path.split('/')));

  const store = createBackupStore({ root: context.backupsDir, now: context.now });
  const manifest = await store.snapshot([listPath, metaPath, ...targets], `MO2: ${input.mod}`);
  for (const old of (await store.list()).slice(KEEP_BACKUPS)) await store.remove(old.id);

  try {
    for (const [index, file] of input.files.entries()) {
      const target = targets[index] ?? '';
      await mkdir(dirname(target), { recursive: true });
      await writeFileAtomic(target, file.data);
    }
    await writeFileAtomic(metaPath, buildMetaIni(meta, input.meta));
  } catch (error) {
    if (LOCKED.has(errnoCode(error) ?? '')) {
      throw new AppError(
        'FILE_LOCKED',
        'Mod file is locked',
        { reason: 'pak-locked' },
        { cause: error },
      );
    }
    throw error;
  }
  if (placed.text !== list) await writeFileAtomic(listPath, placed.text);
  return {
    modDir,
    files: targets,
    order: placed.status,
    disabled: placed.disabled,
    backupPath: join(context.backupsDir, manifest.id),
  };
}
