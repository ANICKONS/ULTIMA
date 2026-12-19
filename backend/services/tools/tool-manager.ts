// Установка инструментов (Divine, MscLocTool, MSCLoc API) по манифесту.
//
// Раскладка: Tools\<GAME>\<toolId>\<version>\… и Tools\<GAME>\<toolId>\installed.json.
// Порядок установки: загрузка с проверкой SHA-256 → распаковка в <version>.partial →
// проверка entry → переименование в <version> → installed.json → удаление старых версий.
// Пока установка не закончилась, прежняя версия остаётся рабочей.

import { copyFile, mkdir, readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { readJsonFile, renameWithRetry, writeJsonAtomic } from '../../core/atomic';
import { normalizeArchivePath, extractZip } from '../../core/archive';
import { AppError, errnoCode, hasCode, throwIfAborted } from '../../core/errors';
import { assertSafeSegment, resolveInside } from '../../core/fs-safe';
import type { Logger } from '../../core/log-types';
import type { Downloader } from '../../core/net/download';
import type { AppPaths } from '../../core/paths';

export const ToolPackageSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{1,40}$/),
  name: z.string().min(1),
  version: z.string().regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/),
  /** Основной адрес и зеркала. У всех один и тот же файл, то есть один SHA-256. */
  sources: z.array(z.url({ protocol: /^https$/ })).min(1),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  sizeBytes: z.number().int().positive(),
  /** `null` — скачивается сам исполняемый файл. */
  archive: z.union([
    z.strictObject({ type: z.literal('zip'), subdir: z.string().optional() }),
    z.null(),
  ]),
  /** Путь к исполняемому файлу внутри папки версии. */
  entry: z.string().min(1),
});

export type ToolPackage = z.infer<typeof ToolPackageSchema>;

const InstalledRecordSchema = z.strictObject({
  toolId: z.string(),
  version: z.string(),
  sha256: z.string(),
  entry: z.string(),
  installedAt: z.iso.datetime(),
  files: z.array(z.strictObject({ path: z.string(), size: z.number().int().nonnegative() })),
});

type InstalledRecord = z.infer<typeof InstalledRecordSchema>;

export type ToolState = 'installed' | 'missing' | 'update' | 'corrupt';

export interface ToolStatus {
  state: ToolState;
  installedVersion: string | null;
  /** Путь к исполняемому файлу установленной версии, если она цела. */
  entryPath: string | null;
}

export interface ToolInstallProgress {
  /** `install` — установка среды в систему (winget), без долей. */
  phase: 'download' | 'extract' | 'finalize' | 'install';
  done: number;
  total: number;
}

export interface ToolInstallOptions {
  signal?: AbortSignal;
  onProgress?: (progress: ToolInstallProgress) => void;
}

export interface ToolManager {
  status(gameFolder: string, tool: ToolPackage): Promise<ToolStatus>;
  install(gameFolder: string, tool: ToolPackage, options?: ToolInstallOptions): Promise<ToolStatus>;
  /** Путь к exe нужной версии или TOOL_MISSING / TOOL_OUTDATED. */
  resolve(gameFolder: string, tool: ToolPackage): Promise<string>;
  remove(gameFolder: string, tool: ToolPackage): Promise<void>;
}

export interface ToolManagerOptions {
  paths: Pick<AppPaths, 'forGame'>;
  downloader: Downloader;
  log: Logger;
  now?: () => Date;
}

const RECORD = 'installed.json';
const RETRYABLE = new Set(['NETWORK', 'INTEGRITY']);

export function createToolManager(options: ToolManagerOptions): ToolManager {
  const now = options.now ?? (() => new Date());
  const locks = new Map<string, Promise<unknown>>();

  const toolDir = (gameFolder: string, tool: ToolPackage): string =>
    resolveInside(options.paths.forGame('tools', gameFolder), assertSafeSegment(tool.id, 'toolId'));

  /** Операции над одним инструментом идут по очереди. */
  function exclusive<T>(key: string, task: () => Promise<T>): Promise<T> {
    const previous = locks.get(key) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(task);
    locks.set(key, next);
    void next
      .finally(() => {
        if (locks.get(key) === next) locks.delete(key);
      })
      .catch(() => undefined);
    return next;
  }

  async function status(gameFolder: string, tool: ToolPackage): Promise<ToolStatus> {
    const dir = toolDir(gameFolder, tool);
    const record = await readJsonFile(join(dir, RECORD), InstalledRecordSchema, now);
    if (record.status === 'missing')
      return { state: 'missing', installedVersion: null, entryPath: null };
    if (record.status === 'corrupt') {
      options.log.warn(`${tool.id}: installed.json was damaged`, record.reason);
      return { state: 'corrupt', installedVersion: null, entryPath: null };
    }

    const installed = record.value;
    const versionDir = resolveInside(dir, assertSafeSegment(installed.version, 'version'));
    const intact = await filesIntact(versionDir, installed);
    const entryPath = intact ? resolveInside(versionDir, installed.entry) : null;
    if (!intact) return { state: 'corrupt', installedVersion: installed.version, entryPath: null };
    if (installed.version !== tool.version || installed.sha256 !== tool.sha256) {
      return { state: 'update', installedVersion: installed.version, entryPath };
    }
    return { state: 'installed', installedVersion: installed.version, entryPath };
  }

  async function install(
    gameFolder: string,
    tool: ToolPackage,
    installOptions: ToolInstallOptions,
  ): Promise<ToolStatus> {
    const dir = toolDir(gameFolder, tool);
    const version = assertSafeSegment(tool.version, 'version');
    const entry = normalizeArchivePath(tool.entry);
    if (entry === null)
      throw new AppError('VALIDATION', 'Tool entry path is unsafe', { entry: tool.entry });

    const downloadDir = join(dir, '.download');
    const artifact = join(downloadDir, `${version}.bin`);
    const staging = join(dir, `${version}.partial`);
    const report = installOptions.onProgress;

    try {
      await fetchArtifact(tool, artifact, installOptions);
      throwIfAborted(installOptions.signal);

      await rm(staging, { recursive: true, force: true });
      await mkdir(staging, { recursive: true });
      report?.({ phase: 'extract', done: 0, total: 1 });
      if (tool.archive === null) {
        const target = resolveInside(staging, entry);
        await mkdir(join(target, '..'), { recursive: true });
        await copyFile(artifact, target);
      } else {
        const prefix = normalizePrefix(tool.archive.subdir);
        const result = await extractZip(artifact, staging, {
          ...(installOptions.signal === undefined ? {} : { signal: installOptions.signal }),
          select: (path) => (path.startsWith(prefix) ? path.slice(prefix.length) || null : null),
          onProgress: (done, total) => report?.({ phase: 'extract', done, total }),
        });
        if (result.files.length === 0) {
          throw new AppError('INTEGRITY', 'Tool archive has no files in the expected folder', {
            toolId: tool.id,
            subdir: tool.archive.subdir ?? '',
          });
        }
      }

      const files = await listFiles(staging);
      if (!files.some((file) => file.path.toLowerCase() === entry.toLowerCase())) {
        throw new AppError('INTEGRITY', 'Tool package does not contain its executable', {
          toolId: tool.id,
          entry,
        });
      }

      report?.({ phase: 'finalize', done: 0, total: 1 });
      const final = resolveInside(dir, version);
      await rm(final, { recursive: true, force: true });
      await renameWithRetry(staging, final);
      const record: InstalledRecord = {
        toolId: tool.id,
        version,
        sha256: tool.sha256,
        entry,
        installedAt: now().toISOString(),
        files,
      };
      await writeJsonAtomic(join(dir, RECORD), record);
      await removeOtherVersions(dir, version);
      report?.({ phase: 'finalize', done: 1, total: 1 });
      options.log.info(`${tool.id} ${version} installed for ${gameFolder}`);
    } finally {
      await rm(staging, { recursive: true, force: true });
      await rm(downloadDir, { recursive: true, force: true });
    }
    return status(gameFolder, tool);
  }

  async function fetchArtifact(
    tool: ToolPackage,
    artifact: string,
    installOptions: ToolInstallOptions,
  ): Promise<void> {
    let lastError: unknown;
    for (const source of tool.sources) {
      try {
        await options.downloader.download({
          url: source,
          destination: artifact,
          sha256: tool.sha256,
          sizeBytes: tool.sizeBytes,
          ...(installOptions.signal === undefined ? {} : { signal: installOptions.signal }),
          onProgress: (done, total) =>
            installOptions.onProgress?.({ phase: 'download', done, total }),
        });
        return;
      } catch (error) {
        lastError = error;
        const retryable = error instanceof AppError && RETRYABLE.has(error.code);
        if (!retryable) throw error;
        options.log.warn(`${tool.id}: source failed, trying the next one`, new URL(source).host);
      }
    }
    throw lastError;
  }

  return {
    status,
    install: (gameFolder, tool, installOptions = {}) =>
      exclusive(`${gameFolder}/${tool.id}`, async () => {
        // Повторный запрос (две кнопки, два окна) не скачивает инструмент заново.
        const current = await status(gameFolder, tool);
        if (current.state === 'installed') return current;
        return install(gameFolder, tool, installOptions);
      }),
    async resolve(gameFolder, tool) {
      const current = await status(gameFolder, tool);
      if (current.state === 'installed' && current.entryPath !== null) return current.entryPath;
      if (current.state === 'update') {
        throw new AppError('TOOL_OUTDATED', 'Tool needs an update', {
          toolId: tool.id,
          installed: current.installedVersion,
          required: tool.version,
        });
      }
      throw new AppError('TOOL_MISSING', 'Tool is not installed', { toolId: tool.id });
    },
    remove: (gameFolder, tool) =>
      exclusive(`${gameFolder}/${tool.id}`, async () => {
        await rm(toolDir(gameFolder, tool), { recursive: true, force: true });
      }),
  };
}

function normalizePrefix(subdir: string | undefined): string {
  if (subdir === undefined || subdir === '') return '';
  const normalized = normalizeArchivePath(subdir);
  if (normalized === null)
    throw new AppError('VALIDATION', 'Tool archive folder is unsafe', { subdir });
  return `${normalized}/`;
}

async function filesIntact(dir: string, record: InstalledRecord): Promise<boolean> {
  for (const file of record.files) {
    try {
      const info = await stat(resolveInside(dir, file.path));
      if (!info.isFile() || info.size !== file.size) return false;
    } catch (error) {
      if (hasCode(error, 'PATH_OUTSIDE') || errnoCode(error) === 'ENOENT') return false;
      throw error;
    }
  }
  return record.files.length > 0;
}

async function listFiles(root: string): Promise<{ path: string; size: number }[]> {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  const files: { path: string; size: number }[] = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const absolute = join(entry.parentPath, entry.name);
    const relative = absolute.slice(root.length + 1).replace(/\\/g, '/');
    files.push({ path: relative, size: (await stat(absolute)).size });
  }
  return files.sort((a, b) => a.path.localeCompare(b.path));
}

async function removeOtherVersions(dir: string, keep: string): Promise<void> {
  const entries = await readdir(dir, { withFileTypes: true });
  await Promise.all(
    entries
      .filter((entry) => entry.isDirectory() && entry.name !== keep && entry.name !== '.download')
      .map((entry) => rm(join(dir, entry.name), { recursive: true, force: true })),
  );
}
