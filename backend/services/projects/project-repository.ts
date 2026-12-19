// Записи проектов: `workspace\<GAME>\<id>.json`, как в 1.x. Читаются и schema 4, и записи
// 1.x (schema 3, переводятся в памяти). Сохранение — полная замена записи (в 1.x слияние
// возвращало удалённые ключи, Q3), атомарно, с ростом ревизии. Первая запись поверх
// файла 1.x сначала копирует его в `<имя>.v3.bak.json`.
import { copyFile, readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { GameId } from '@shared/games';
import {
  ProjectSchema,
  summarizeProject,
  type Project,
  type ProjectSummary,
} from '@shared/projects';
import { readJsonRaw, writeJsonAtomic } from '../../core/atomic';
import { AppError, errnoCode } from '../../core/errors';
import { assertSafeSegment, pathExists, resolveInside } from '../../core/fs-safe';
import type { Logger } from '../../core/log-types';
import { migrateV3, recordVersion } from './project-migration';

export interface StoredProject {
  project: Project;
  /** Имя файла записи (у записей 1.x с не-UUID id оно может отличаться от `<id>.json`). */
  file: string;
  /** Запись ещё в формате 1.x: при сохранении будет бэкап. */
  legacy: boolean;
}

export interface ProjectRepository {
  list(gameId: GameId, folder: string): Promise<ProjectSummary[]>;
  get(gameId: GameId, folder: string, id: string): Promise<StoredProject>;
  findBySource(gameId: GameId, folder: string, path: string): Promise<StoredProject | null>;
  /** Новая запись. CONFLICT, если запись с этим id уже есть. */
  create(folder: string, project: Project): Promise<Project>;
  /** Полная замена. REVISION_CONFLICT, если запись изменилась после чтения. */
  save(folder: string, stored: StoredProject, next: Project): Promise<Project>;
  remove(gameId: GameId, folder: string, id: string): Promise<void>;
}

const BACKUP_SUFFIX = '.v3.bak.json';

const isRecordFile = (name: string): boolean =>
  name.toLowerCase().endsWith('.json') &&
  !name.startsWith('.') &&
  !name.toLowerCase().endsWith(BACKUP_SUFFIX) &&
  !name.includes('.corrupt-');

const samePath = (a: string, b: string): boolean =>
  a.replace(/\//g, '\\').toLowerCase() === b.replace(/\//g, '\\').toLowerCase();

export function createProjectRepository(options: {
  workspaceDir: string;
  log: Logger;
  now?: () => Date;
  /** Исходник — пробный мод из комплекта (`sample` в сводке). */
  isSample?: (path: string) => boolean;
}): ProjectRepository {
  const now = options.now ?? (() => new Date());
  const locks = new Map<string, Promise<unknown>>();

  /** Сохранения одной записи идут по очереди. */
  function exclusive<T>(key: string, task: () => Promise<T>): Promise<T> {
    const previous = locks.get(key) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(task);
    locks.set(key, next);
    const release = (): void => {
      if (locks.get(key) === next) locks.delete(key);
    };
    // Ошибку получает вызывающий через `next`; здесь только снимаем блокировку.
    next.then(release, release);
    return next;
  }

  const dirOf = (folder: string): string =>
    resolveInside(options.workspaceDir, assertSafeSegment(folder, 'folder'));

  async function readStored(
    gameId: GameId,
    dir: string,
    file: string,
  ): Promise<StoredProject | null> {
    const raw = await readJsonRaw(join(dir, file), now);
    if (raw.status === 'missing') return null;
    if (raw.status === 'corrupt') {
      options.log.warn(`Project record ${file} is not valid JSON, moved to ${raw.quarantinedTo}`);
      return null;
    }
    const version = recordVersion(raw.value);
    if (version === 'v4') {
      const parsed = ProjectSchema.safeParse(raw.value);
      if (!parsed.success || parsed.data.gameId !== gameId) {
        options.log.warn(`Project record ${file} does not match schema 4, skipped`);
        return null;
      }
      return { project: parsed.data, file, legacy: false };
    }
    if (version === 'v3') {
      const project = migrateV3(raw.value, gameId, now(), file);
      return project === null ? null : { project, file, legacy: true };
    }
    if (version === 'future')
      options.log.warn(`Project record ${file} is from a newer version, skipped`);
    return null;
  }

  async function readAll(gameId: GameId, folder: string): Promise<StoredProject[]> {
    const dir = dirOf(folder);
    let names: string[];
    try {
      names = (await readdir(dir)).filter(isRecordFile);
    } catch (error) {
      if (errnoCode(error) === 'ENOENT') return [];
      throw error;
    }
    const items = await Promise.all(names.map((name) => readStored(gameId, dir, name)));
    // Один id — одна запись; при повторе побеждает более новая.
    const byId = new Map<string, StoredProject>();
    for (const item of items) {
      if (item === null) continue;
      const current = byId.get(item.project.id);
      if (current === undefined || item.project.updatedAt > current.project.updatedAt) {
        byId.set(item.project.id, item);
      }
    }
    return [...byId.values()];
  }

  async function sourceMissing(path: string): Promise<boolean> {
    try {
      return !(await stat(path)).isFile();
    } catch {
      return true;
    }
  }

  async function get(gameId: GameId, folder: string, id: string): Promise<StoredProject> {
    const dir = dirOf(folder);
    const direct = await readStored(gameId, dir, `${assertSafeSegment(id, 'projectId')}.json`);
    if (direct !== null && direct.project.id === id) return direct;
    // Запись 1.x с id не в формате UUID получила другой id при чтении: ищем по всем.
    const found = (await readAll(gameId, folder)).find((item) => item.project.id === id);
    if (found === undefined)
      throw new AppError('NOT_FOUND', 'Project not found', { projectId: id });
    return found;
  }

  return {
    get,

    async list(gameId, folder) {
      const items = await readAll(gameId, folder);
      const summaries = await Promise.all(
        items.map(async (item) => {
          const summary = summarizeProject(
            item.project,
            await sourceMissing(item.project.source.path),
          );
          return options.isSample?.(item.project.source.path) === true
            ? { ...summary, sample: true }
            : summary;
        }),
      );
      return summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },

    async findBySource(gameId, folder, path) {
      const items = await readAll(gameId, folder);
      return (
        items
          .filter((item) => samePath(item.project.source.path, path))
          .sort((a, b) => b.project.updatedAt.localeCompare(a.project.updatedAt))[0] ?? null
      );
    },

    create(folder, project) {
      return exclusive(`${folder}/${project.id}`, async () => {
        const dir = dirOf(folder);
        const target = join(dir, `${assertSafeSegment(project.id, 'projectId')}.json`);
        if (await pathExists(target)) {
          throw new AppError('CONFLICT', 'Project already exists', { projectId: project.id });
        }
        const value = ProjectSchema.parse(project);
        await writeJsonAtomic(target, value);
        return value;
      });
    },

    save(folder, stored, next) {
      return exclusive(`${folder}/${stored.project.id}`, async () => {
        const dir = dirOf(folder);
        const current = await readStored(next.gameId, dir, stored.file);
        if (current === null) {
          throw new AppError('NOT_FOUND', 'Project not found', { projectId: stored.project.id });
        }
        if (!current.legacy && current.project.revision !== stored.project.revision) {
          throw new AppError('REVISION_CONFLICT', 'Project changed since it was read', {
            projectId: stored.project.id,
          });
        }
        const target = join(dir, `${assertSafeSegment(next.id, 'projectId')}.json`);
        if (current.legacy) {
          // Запись 1.x остаётся рядом как есть: к ней можно вернуться.
          const backup = join(dir, `${stored.file.slice(0, -'.json'.length)}${BACKUP_SUFFIX}`);
          if (!(await pathExists(backup))) await copyFile(join(dir, stored.file), backup);
        }
        const value = ProjectSchema.parse({
          ...next,
          revision: current.legacy ? 1 : current.project.revision + 1,
          updatedAt: now().toISOString(),
        });
        await writeJsonAtomic(target, value);
        if (stored.file !== `${next.id}.json`) await rm(join(dir, stored.file), { force: true });
        return value;
      });
    },

    async remove(gameId, folder, id) {
      const stored = await get(gameId, folder, id);
      await exclusive(`${folder}/${id}`, async () => {
        await rm(join(dirOf(folder), stored.file), { force: true });
      });
    },
  };
}
