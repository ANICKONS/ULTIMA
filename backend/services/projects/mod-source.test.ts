import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listZip } from '../../core/archive';
import { buildZip as buildZipForOutput } from '../../core/zip-write';
import { createTempDir } from '../../../tests/helpers/temp';
import { buildZip } from '../../../tests/helpers/zip';
import { resolveModFile } from './mod-source';

describe('файл мода из исходника', () => {
  let temp: { dir: string; cleanup(): Promise<void> };
  beforeEach(async () => {
    temp = await createTempDir();
  });
  afterEach(async () => {
    await temp.cleanup();
  });

  const resolve = (sourcePath: string, entry: string | null = null) =>
    resolveModFile({
      sourcePath,
      format: sourcePath.endsWith('.zip') ? 'zip' : 'pak',
      entry,
      extensions: ['.pak'],
      tempDir: join(temp.dir, 'tmp'),
    });

  it('пак берётся как есть', async () => {
    const pak = join(temp.dir, 'Mod.pak');
    await writeFile(pak, 'pak');
    expect(await resolve(pak)).toEqual({ path: pak, entry: null });
  });

  it('из zip распаковывается единственный пак', async () => {
    const zip = join(temp.dir, 'Mod.zip');
    await writeFile(
      zip,
      buildZip([
        { name: 'readme.txt', data: 'hi' },
        { name: 'Mods/Mod.pak', data: 'PAK!' },
      ]),
    );
    const result = await resolve(zip);
    expect(result.entry).toBe('Mods/Mod.pak');
    expect(await readFile(result.path, 'utf8')).toBe('PAK!');
  });

  it('несколько паков — выбор за пользователем; без пака — ошибка формата', async () => {
    const many = join(temp.dir, 'Many.zip');
    await writeFile(
      many,
      buildZip([
        { name: 'A.pak', data: 'a' },
        { name: 'B/B.pak', data: 'b' },
      ]),
    );
    await expect(resolve(many)).rejects.toMatchObject({
      code: 'ARCHIVE_AMBIGUOUS',
      details: { entries: ['A.pak', 'B/B.pak'] },
    });
    expect(await readFile((await resolve(many, 'B/B.pak')).path, 'utf8')).toBe('b');
    await expect(resolve(many, 'C.pak')).rejects.toMatchObject({ code: 'NOT_FOUND' });

    const none = join(temp.dir, 'None.zip');
    await writeFile(none, buildZip([{ name: 'readme.txt', data: 'hi' }]));
    await expect(resolve(none)).rejects.toMatchObject({ code: 'UNSUPPORTED_FORMAT' });
  });

  it('zip, записанный ULTIMA, читается обратно', async () => {
    const out = join(temp.dir, 'out.zip');
    await writeFile(
      out,
      buildZipForOutput([
        { name: 'Перевод.pak', data: Buffer.from([1, 2, 3]) },
        { name: 'info.json', data: '{"Mods":[]}' },
      ]),
    );
    expect((await listZip(out)).map((entry) => [entry.path, entry.size])).toEqual([
      ['Перевод.pak', 3],
      ['info.json', 11],
    ]);
  });
});
