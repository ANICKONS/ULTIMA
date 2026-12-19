import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTempDir } from '../../tests/helpers/temp';
import { pathExists } from './fs-safe';
import { createBackupStore } from './backup';

let temp: Awaited<ReturnType<typeof createTempDir>>;
let game: string;

beforeEach(async () => {
  temp = await createTempDir();
  game = join(temp.dir, 'My Summer Car', 'Mods');
  await mkdir(join(game, 'Config', 'MSCLocAPI'), { recursive: true });
});

afterEach(async () => {
  await temp.cleanup();
});

const store = () => createBackupStore({ root: join(temp.dir, 'backups', 'MSC') });

describe('backup', () => {
  it('восстанавливает перезаписанный файл и удаляет созданный', async () => {
    const patcher = join(game, 'MSCLocAPI.dll');
    const table = join(game, 'Config', 'MSCLocAPI', 'mymod.json');
    await writeFile(patcher, 'old patcher');

    const backup = await store().snapshot([patcher, table], 'install patcher');
    expect(backup.entries.map((entry) => entry.original)).toEqual([patcher]);
    expect(backup.absent).toEqual([table]);

    await writeFile(patcher, 'new patcher');
    await writeFile(table, '{"entries":{}}');

    await store().restore(backup.id);
    expect(await readFile(patcher, 'utf8')).toBe('old patcher');
    expect(await pathExists(table)).toBe(false);
  });

  it('список бэкапов от новых к старым', async () => {
    const file = join(game, 'a.txt');
    await writeFile(file, 'a');
    let time = Date.parse('2026-12-01T10:00:00Z');
    const backups = createBackupStore({
      root: join(temp.dir, 'backups', 'MSC'),
      now: () => new Date((time += 1000)),
    });

    const first = await backups.snapshot([file], 'first');
    const second = await backups.snapshot([file], 'second');
    expect((await backups.list()).map((item) => item.id)).toEqual([second.id, first.id]);
  });

  it('повреждённая копия не восстанавливается частично', async () => {
    const one = join(game, 'one.txt');
    const two = join(game, 'two.txt');
    await writeFile(one, 'one');
    await writeFile(two, 'two');
    const backup = await store().snapshot([one, two], 'two files');

    await writeFile(
      join(temp.dir, 'backups', 'MSC', backup.id, backup.entries[1]?.stored ?? ''),
      'tampered',
    );
    await writeFile(one, 'changed one');

    await expect(store().restore(backup.id)).rejects.toMatchObject({ code: 'INTEGRITY' });
    expect(await readFile(one, 'utf8')).toBe('changed one');
  });

  it('id бэкапа проверяется: выйти за пределы папки бэкапов нельзя', async () => {
    await expect(store().restore('../../secret')).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(store().remove('20261201T100000Z-zzzzzzzz')).rejects.toMatchObject({
      code: 'VALIDATION',
    });
  });

  it('относительный путь в бэкап не принимается', async () => {
    await expect(store().snapshot(['Mods/file.txt'], 'x')).rejects.toMatchObject({
      code: 'VALIDATION',
    });
  });
});
