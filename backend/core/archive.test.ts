import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTempDir } from '../../tests/helpers/temp';
import { buildZip, type ZipEntryInput } from '../../tests/helpers/zip';
import { extractZip, listZip, normalizeArchivePath } from './archive';

let temp: Awaited<ReturnType<typeof createTempDir>>;

beforeEach(async () => {
  temp = await createTempDir();
});

afterEach(async () => {
  await temp.cleanup();
});

async function zipFile(entries: ZipEntryInput[], name = 'mod.zip'): Promise<string> {
  const file = join(temp.dir, name);
  await writeFile(file, buildZip(entries));
  return file;
}

describe('normalizeArchivePath', () => {
  it.each([
    ['Mods/Alpha/meta.lsx', 'Mods/Alpha/meta.lsx'],
    ['Mods\\Alpha\\meta.lsx', 'Mods/Alpha/meta.lsx'],
    ['./Localization//English/a.loca', 'Localization/English/a.loca'],
    ['Моды/перевод.loca', 'Моды/перевод.loca'],
  ])('%s → %s', (raw, expected) => {
    expect(normalizeArchivePath(raw)).toBe(expected);
  });

  it.each([
    '../evil.dll',
    'a/../../evil',
    '..\\evil',
    'C:\\Windows\\evil.dll',
    'c:evil',
    '/abs/path',
    '',
    'a\u0000b',
  ])('отклоняет %j', (raw) => {
    expect(normalizeArchivePath(raw)).toBeNull();
  });
});

describe('listZip / extractZip', () => {
  it('перечисляет и распаковывает файлы, папки пропускаются', async () => {
    const file = await zipFile([
      { name: 'Mods/' },
      { name: 'Mods/Alpha/meta.lsx', data: '<save/>' },
      { name: 'Localization/English/alpha.loca', data: Buffer.from([1, 2, 3]), store: true },
    ]);

    expect((await listZip(file)).map((entry) => entry.path)).toEqual([
      'Mods/Alpha/meta.lsx',
      'Localization/English/alpha.loca',
    ]);

    const out = join(temp.dir, 'out');
    const result = await extractZip(file, out);
    expect(result.files).toEqual(['Mods/Alpha/meta.lsx', 'Localization/English/alpha.loca']);
    expect(await readFile(join(out, 'Mods', 'Alpha', 'meta.lsx'), 'utf8')).toBe('<save/>');
  });

  it('распаковывает только выбранные записи с новыми путями', async () => {
    const file = await zipFile([
      { name: 'Packed/Tools/Divine.exe', data: 'exe' },
      { name: 'Packed/Tools/LSLib.dll', data: 'dll' },
      { name: 'Packed/Readme.txt', data: 'readme' },
    ]);
    const out = join(temp.dir, 'out');
    const result = await extractZip(file, out, {
      select: (path) =>
        path.startsWith('Packed/Tools/') ? path.slice('Packed/Tools/'.length) : null,
    });
    expect(result.files.sort()).toEqual(['Divine.exe', 'LSLib.dll']);
    expect((await readdir(out)).sort()).toEqual(['Divine.exe', 'LSLib.dll']);
  });

  it('прогресс идёт и внутри большой записи, а не только после неё', async () => {
    const size = 20 * 1024 * 1024;
    const file = await zipFile([
      { name: 'small.txt', data: 'small' },
      { name: 'big.bin', data: Buffer.alloc(size) },
    ]);
    const calls: [number, number][] = [];
    await extractZip(file, join(temp.dir, 'out'), {
      onProgress: (bytes, total) => calls.push([bytes, total]),
    });
    // После small.txt, дважды внутри big.bin (каждые 8 МБ) и после неё.
    expect(calls.length).toBeGreaterThanOrEqual(4);
    const bytes = calls.map(([done]) => done);
    expect(bytes).toEqual([...bytes].sort((a, b) => a - b));
    expect(calls.at(-1)).toEqual([size + 5, size + 5]);
  });

  // zip-slip: запись с `../` или абсолютным путём не должна попасть за пределы папки.
  it.each([
    '../../evil.dll',
    '..\\..\\evil.dll',
    'C:/Windows/evil.dll',
    '/tmp/evil.dll',
    'ok/../../evil.dll',
  ])('отклоняет архив с путём %s и ничего не пишет', async (name) => {
    const file = await zipFile([
      { name: 'good.txt', data: 'good' },
      { name, data: 'evil' },
    ]);
    const out = join(temp.dir, 'out');

    await expect(extractZip(file, out)).rejects.toMatchObject({ code: 'ARCHIVE_UNSAFE' });
    expect(await readdir(temp.dir)).toEqual(['mod.zip']);
  });

  it('отклоняет символические ссылки', async () => {
    const file = await zipFile([{ name: 'link', data: '../../etc/passwd', symlink: true }]);
    await expect(listZip(file)).rejects.toMatchObject({ code: 'ARCHIVE_UNSAFE' });
  });

  it('отклоняет архив, который при распаковке больше предела (zip-бомба)', async () => {
    const file = await zipFile([{ name: 'zeros.bin', data: Buffer.alloc(5 * 1024 * 1024) }]);
    await expect(
      extractZip(file, join(temp.dir, 'out'), { limits: { maxTotalBytes: 1024 * 1024 } }),
    ).rejects.toMatchObject({ code: 'ARCHIVE_UNSAFE' });
  });

  it('отклоняет архив со слишком большим числом записей', async () => {
    const file = await zipFile(
      Array.from({ length: 30 }, (_, index) => ({ name: `f${index}.txt`, data: 'x' })),
    );
    await expect(listZip(file, { maxEntries: 10 })).rejects.toMatchObject({
      code: 'ARCHIVE_UNSAFE',
    });
  });

  it('не zip — UNSUPPORTED_FORMAT, нет файла — NOT_FOUND', async () => {
    const fake = join(temp.dir, 'fake.zip');
    await writeFile(fake, 'not a zip at all');
    await expect(listZip(fake)).rejects.toMatchObject({ code: 'UNSUPPORTED_FORMAT' });
    await expect(listZip(join(temp.dir, 'none.zip'))).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('отмена останавливает распаковку', async () => {
    const file = await zipFile([{ name: 'a.txt', data: 'a' }]);
    const controller = new AbortController();
    controller.abort();
    await expect(
      extractZip(file, join(temp.dir, 'out'), { signal: controller.signal }),
    ).rejects.toMatchObject({
      code: 'ABORTED',
    });
  });
});
