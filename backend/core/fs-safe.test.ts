import { mkdir, symlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTempDir } from '../../tests/helpers/temp';
import { AppError } from './errors';
import {
  assertSafeSegment,
  isInside,
  resolveInside,
  resolveInsideReal,
  sanitizeFileName,
} from './fs-safe';

const root = resolve('/data/ULTIMA/workspace/BG3');

function codeOf(action: () => unknown): string | undefined {
  try {
    action();
    return undefined;
  } catch (error) {
    return error instanceof AppError ? error.code : 'not-app-error';
  }
}

describe('resolveInside', () => {
  it('склеивает путь внутри корня', () => {
    expect(resolveInside(root, 'a1b2.json')).toBe(join(root, 'a1b2.json'));
    expect(resolveInside(root, 'Mods/Alpha/meta.lsx')).toBe(
      join(root, 'Mods', 'Alpha', 'meta.lsx'),
    );
  });

  // SEC-1 (id проекта), SEC-2 (gameId словаря), SEC-3 (Folder из meta.lsx), SEC-4 (workspaceDirName).
  it.each([
    '../../victim',
    '..\\..\\victim',
    '../BG3-evil/x.json',
    'Mods/../../../../Documents',
    'C:\\Windows\\win.ini',
    '/etc/passwd',
    '\\\\server\\share\\file',
    'x/../../y',
    'name\0.json',
  ])('не выпускает наружу: %s', (segment) => {
    expect(codeOf(() => resolveInside(root, segment))).toBe('PATH_OUTSIDE');
  });

  it('проверяет регистронезависимо, как файловая система Windows', () => {
    expect(isInside('C:\\Data\\Root', 'c:\\data\\root\\file.txt')).toBe(
      process.platform === 'win32',
    );
  });

  it('соседняя папка с тем же префиксом — снаружи', () => {
    expect(isInside(root, `${root}-evil/file`)).toBe(false);
  });
});

describe('assertSafeSegment', () => {
  it.each(['project.json', 'MSC', 'Мой перевод', 'a.b-c_d'])('пропускает %s', (name) => {
    expect(assertSafeSegment(name)).toBe(name);
  });

  it.each([
    '',
    '.',
    '..',
    'a/b',
    'a\\b',
    'CON',
    'nul.txt',
    'COM1',
    'lpt9.json',
    'name.',
    'name ',
    'a:b',
    'a*b',
    'x\u0007',
  ])('отклоняет %j', (name) => {
    expect(codeOf(() => assertSafeSegment(name))).toBe('VALIDATION');
  });
});

describe('sanitizeFileName', () => {
  it('заменяет запрещённые символы и сохраняет кириллицу', () => {
    expect(sanitizeFileName('Мод: <лучший>?', 'mod')).toBe('Мод_ _лучший__');
  });

  it('убирает точки и пробелы в конце, обходит зарезервированные имена', () => {
    expect(sanitizeFileName('readme. . ', 'x')).toBe('readme');
    expect(sanitizeFileName('CON', 'x')).toBe('_CON');
  });

  it('возвращает запасное имя, если ничего не осталось', () => {
    expect(sanitizeFileName('???', 'Translated_Mod')).toBe('Translated_Mod');
    expect(sanitizeFileName('   ', 'Translated_Mod')).toBe('Translated_Mod');
  });
});

describe('resolveInsideReal', () => {
  let temp: Awaited<ReturnType<typeof createTempDir>>;

  beforeEach(async () => {
    temp = await createTempDir();
  });

  afterEach(async () => {
    await temp.cleanup();
  });

  it('ловит junction, ведущий за пределы корня', async () => {
    const inside = join(temp.dir, 'root');
    const outside = join(temp.dir, 'outside');
    await mkdir(inside);
    await mkdir(outside);
    await writeFile(join(outside, 'secret.txt'), 'secret');
    await symlink(outside, join(inside, 'link'), 'junction');

    await expect(resolveInsideReal(inside, 'link/secret.txt')).rejects.toMatchObject({
      code: 'PATH_OUTSIDE',
    });
  });

  it('пропускает обычный файл внутри', async () => {
    await writeFile(join(temp.dir, 'file.txt'), 'ok');
    await expect(resolveInsideReal(temp.dir, 'file.txt')).resolves.toMatch(/file\.txt$/);
  });
});
