// Защита от выхода за пределы папки (path traversal): id проекта, имя игры,
// пути из архивов и `meta.lsx` чужих модов никогда не используются как путь напрямую.

import { realpath } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { AppError, errnoCode } from './errors';

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(\..*)?$/i;
// eslint-disable-next-line no-control-regex -- управляющие символы и есть то, что запрещаем
const FORBIDDEN_CHARS = /[<>:"/\\|?*\u0000-\u001f]/;
// eslint-disable-next-line no-control-regex -- то же для замены
const FORBIDDEN_CHARS_GLOBAL = /[<>:"/\\|?*\u0000-\u001f]/g;
const MAX_SEGMENT_LENGTH = 255;

/** `candidate` лежит внутри `root` (или совпадает с ним). Сравнение лексическое. */
export function isInside(root: string, candidate: string): boolean {
  const fromRoot = relative(resolve(root), resolve(candidate));
  return (
    fromRoot === '' ||
    (!fromRoot.startsWith(`..${sep}`) && fromRoot !== '..' && !isAbsolute(fromRoot))
  );
}

/**
 * Склеивает путь внутри `root` и проверяет, что результат не вышел наружу.
 * Сегменты могут содержать `/` (относительные пути из архивов).
 */
export function resolveInside(root: string, ...segments: string[]): string {
  for (const segment of segments) {
    if (segment.includes('\0')) throw outside(root, segments);
  }
  const target = resolve(root, ...segments);
  if (!isInside(root, target)) throw outside(root, segments);
  return target;
}

/**
 * То же, что `resolveInside`, но с разрешением ссылок и junction: файл, на который
 * указывает путь, тоже должен лежать внутри `root`. Путь должен существовать.
 */
export async function resolveInsideReal(root: string, candidate: string): Promise<string> {
  const lexical = resolveInside(root, candidate);
  const [realRoot, realTarget] = await Promise.all([realpath(root), realpath(lexical)]);
  if (!isInside(realRoot, realTarget)) throw outside(root, [candidate]);
  return realTarget;
}

/**
 * Проверяет, что строка — одно безопасное имя файла или папки: без разделителей,
 * `..`, запрещённых в Windows символов и зарезервированных имён (CON, NUL, COM1…).
 */
export function assertSafeSegment(segment: string, label = 'name'): string {
  const invalid =
    segment === '' ||
    segment === '.' ||
    segment === '..' ||
    segment.length > MAX_SEGMENT_LENGTH ||
    FORBIDDEN_CHARS.test(segment) ||
    WINDOWS_RESERVED.test(segment) ||
    /[. ]$/.test(segment);
  if (invalid) throw new AppError('VALIDATION', `Unsafe ${label}`, { [label]: segment });
  return segment;
}

/**
 * Делает из произвольной строки (имя мода, имя проекта) допустимое имя файла.
 * Возвращает `fallback`, если от строки ничего не осталось.
 */
export function sanitizeFileName(name: string, fallback: string, maxLength = 120): string {
  let result = name.normalize('NFC').replace(FORBIDDEN_CHARS_GLOBAL, '_').trim();
  result = result
    .replace(/[. ]+$/, '')
    .slice(0, maxLength)
    .replace(/[. ]+$/, '');
  if (result === '' || /^_+$/.test(result)) return fallback;
  if (WINDOWS_RESERVED.test(result)) return `_${result}`;
  return result;
}

/** Есть ли файл или папка. Остальные ошибки (нет доступа) пробрасываются. */
export async function pathExists(path: string): Promise<boolean> {
  try {
    await realpath(path);
    return true;
  } catch (error) {
    if (errnoCode(error) === 'ENOENT' || errnoCode(error) === 'ENOTDIR') return false;
    throw error;
  }
}

function outside(root: string, segments: readonly string[]): AppError {
  return new AppError('PATH_OUTSIDE', 'Path escapes its root folder', {
    root,
    path: segments.join('/'),
  });
}
