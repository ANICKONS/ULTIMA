import { readdir, readFile, writeFile } from 'node:fs/promises';
import * as fsPromises from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { createTempDir } from '../../tests/helpers/temp';
import { readJsonFile, writeFileAtomic, writeJsonAtomic } from './atomic';

vi.mock('node:fs/promises', { spy: true });

let temp: Awaited<ReturnType<typeof createTempDir>>;

beforeEach(async () => {
  temp = await createTempDir();
});

afterEach(async () => {
  await temp.cleanup();
});

const Project = z.strictObject({ id: z.string(), name: z.string() });

describe('writeFileAtomic', () => {
  it('пишет файл и не оставляет временных файлов', async () => {
    const file = join(temp.dir, 'nested', 'project.json');
    await writeJsonAtomic(file, { id: '1', name: 'Мод' });

    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ id: '1', name: 'Мод' });
    expect(await readdir(join(temp.dir, 'nested'))).toEqual(['project.json']);
  });

  it('при сбое переименования старый файл остаётся целым, а временный удаляется', async () => {
    const file = join(temp.dir, 'project.json');
    await writeFile(file, 'old content');
    vi.mocked(fsPromises.rename).mockRejectedValueOnce(
      Object.assign(new Error('disk full'), { code: 'ENOSPC' }),
    );

    await expect(writeFileAtomic(file, 'new content')).rejects.toThrow('disk full');
    expect(await readFile(file, 'utf8')).toBe('old content');
    expect(await readdir(temp.dir)).toEqual(['project.json']);
  });

  it('повторяет переименование, пока файл держит антивирус (EPERM)', async () => {
    const file = join(temp.dir, 'project.json');
    const busy = Object.assign(new Error('busy'), { code: 'EPERM' });
    vi.mocked(fsPromises.rename).mockRejectedValueOnce(busy).mockRejectedValueOnce(busy);

    await writeFileAtomic(file, 'content');
    expect(await readFile(file, 'utf8')).toBe('content');
  });

  it('параллельные записи дают один целый файл', async () => {
    const file = join(temp.dir, 'project.json');
    await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        writeJsonAtomic(file, { id: String(index), name: 'x'.repeat(1000) }),
      ),
    );
    expect(Project.safeParse(JSON.parse(await readFile(file, 'utf8'))).success).toBe(true);
    expect(await readdir(temp.dir)).toEqual(['project.json']);
  });
});

describe('readJsonFile', () => {
  const fixedNow = () => new Date('2026-12-07T10:20:30.000Z');

  it('читает файл по схеме, в том числе с BOM', async () => {
    const file = join(temp.dir, 'p.json');
    await writeFile(file, '\uFEFF{"id":"1","name":"a"}');
    expect(await readJsonFile(file, Project)).toEqual({
      status: 'ok',
      value: { id: '1', name: 'a' },
    });
  });

  it('сообщает об отсутствии файла', async () => {
    expect(await readJsonFile(join(temp.dir, 'none.json'), Project)).toEqual({ status: 'missing' });
  });

  it('битый JSON уходит в карантин и не перезаписывается молча (DATA-6)', async () => {
    const file = join(temp.dir, 'glossary.json');
    await writeFile(file, '{"id": "1", "name":');

    const result = await readJsonFile(file, Project, fixedNow);

    expect(result.status).toBe('corrupt');
    expect(await readdir(temp.dir)).toEqual(['glossary.corrupt-2026-12-07T10-20-30-000Z.json']);
    expect(
      await readFile(join(temp.dir, 'glossary.corrupt-2026-12-07T10-20-30-000Z.json'), 'utf8'),
    ).toBe('{"id": "1", "name":');
  });

  it('JSON не по схеме тоже уходит в карантин с понятной причиной', async () => {
    const file = join(temp.dir, 'p.json');
    await writeFile(file, '{"id": 1}');

    const result = await readJsonFile(file, Project, fixedNow);
    expect(result).toMatchObject({ status: 'corrupt' });
    if (result.status === 'corrupt') expect(result.reason).toContain('id');
  });
});
