import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PROJECT_SCHEMA_VERSION, type Project } from '@shared/projects';
import { createMemoryLogger, createTempDir } from '../../../tests/helpers/temp';
import { createProjectRepository, type ProjectRepository } from './project-repository';

const ID = '0c1d2e3f-4a5b-4c6d-8e7f-001122334455';

function project(overrides: Partial<Project> = {}): Project {
  return {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    id: ID,
    gameId: 'bg3',
    revision: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    source: { path: 'D:\\Mods\\Mod.pak', format: 'pak', sha256: null, size: null, entry: null },
    target: { language: 'ru' },
    meta: {
      name: 'Mod_RU',
      author: '',
      description: '',
      uuid: '9b2f1c3e-5d4a-4e6b-8c7d-1e2f3a4b5c6d',
    },
    translations: { h1: 'Привет', h2: '' },
    rows: { bookmarked: [], hidden: [], technical: {}, machine: [] },
    custom: [],
    stats: { total: 10, translated: 1 },
    ...overrides,
  };
}

describe('ProjectRepository', () => {
  let temp: { dir: string; cleanup(): Promise<void> };
  let repository: ProjectRepository;
  let dir: string;
  let clock = 0;

  beforeEach(async () => {
    temp = await createTempDir();
    dir = join(temp.dir, 'BG3');
    await mkdir(dir, { recursive: true });
    clock = 0;
    repository = createProjectRepository({
      workspaceDir: temp.dir,
      log: createMemoryLogger(),
      now: () => new Date(Date.UTC(2026, 11, 9, 12, 0, (clock += 1))),
    });
  });
  afterEach(async () => {
    await temp.cleanup();
  });

  it('создаёт запись, читает её и показывает в списке', async () => {
    await repository.create('BG3', project());
    const stored = await repository.get('bg3', 'BG3', ID);
    expect(stored.legacy).toBe(false);
    expect(stored.project.translations).toEqual({ h1: 'Привет', h2: '' });
    const list = await repository.list('bg3', 'BG3');
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      id: ID,
      name: 'Mod_RU',
      translated: 1,
      total: 10,
      sourceMissing: true,
    });
    await expect(repository.create('BG3', project())).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('сохранение — полная замена: удалённые ключи не возвращаются; ревизия растёт', async () => {
    await repository.create('BG3', project());
    const stored = await repository.get('bg3', 'BG3', ID);
    const saved = await repository.save('BG3', stored, {
      ...stored.project,
      translations: { h2: 'Мир' },
    });
    expect(saved.revision).toBe(2);
    expect((await repository.get('bg3', 'BG3', ID)).project.translations).toEqual({ h2: 'Мир' });
    // Сохранение по устаревшему чтению отклоняется.
    await expect(repository.save('BG3', stored, stored.project)).rejects.toMatchObject({
      code: 'REVISION_CONFLICT',
    });
  });

  it('запись 1.x читается, при первом сохранении копируется в .v3.bak.json и переписывается', async () => {
    const legacy = {
      id: 'old-project',
      name: 'Old Mod',
      pakPath: 'D:\\Mods\\Old.pak',
      targetLanguage: 'ru',
      translations: { h1: 'Старый', uuid: '' },
      createdAt: 1_700_000_000_000,
    };
    await writeFile(join(dir, 'old-project.json'), JSON.stringify(legacy), 'utf8');
    const [summary] = await repository.list('bg3', 'BG3');
    expect(summary).toMatchObject({ name: 'Old Mod_RU', sourceName: 'Old.pak', translated: 1 });
    const stored = await repository.get('bg3', 'BG3', summary?.id ?? '');
    expect(stored.legacy).toBe(true);
    const saved = await repository.save('BG3', stored, stored.project);
    const files = (await readdir(dir)).sort();
    expect(files).toEqual([`${saved.id}.json`, 'old-project.v3.bak.json'].sort());
    expect(JSON.parse(await readFile(join(dir, 'old-project.v3.bak.json'), 'utf8'))).toEqual(
      legacy,
    );
    // Бэкап не попадает в список проектов.
    expect(await repository.list('bg3', 'BG3')).toHaveLength(1);
    expect((await repository.get('bg3', 'BG3', saved.id)).legacy).toBe(false);
  });

  it('ищет проект по исходнику без учёта регистра и разделителей', async () => {
    await repository.create('BG3', project());
    expect((await repository.findBySource('bg3', 'BG3', 'd:/mods/MOD.pak'))?.project.id).toBe(ID);
    expect(await repository.findBySource('bg3', 'BG3', 'D:\\Mods\\Other.pak')).toBeNull();
  });

  it('битый JSON уходит в карантин и не ломает список; удаление убирает запись', async () => {
    await repository.create('BG3', project());
    await writeFile(join(dir, 'broken.json'), '{ nope', 'utf8');
    expect(await repository.list('bg3', 'BG3')).toHaveLength(1);
    expect((await readdir(dir)).some((name) => name.startsWith('broken.corrupt-'))).toBe(true);
    await repository.remove('bg3', 'BG3', ID);
    expect(await repository.list('bg3', 'BG3')).toEqual([]);
    await expect(repository.get('bg3', 'BG3', ID)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
