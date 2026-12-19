// Бэкап файлов игры перед изменением: копии и манифест. Восстановление возвращает
// старое содержимое, а файлы, которых до изменения не было, удаляет.

import { randomBytes } from 'node:crypto';
import { copyFile, mkdir, readdir, rm, stat } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { z } from 'zod';
import { readJsonFile, renameWithRetry, writeJsonAtomic } from './atomic';
import { AppError, errnoCode } from './errors';
import { resolveInside, sanitizeFileName } from './fs-safe';
import { hashFile } from './hash';

const BACKUP_ID = /^\d{8}T\d{6}Z-[0-9a-f]{8}$/;
const MANIFEST = 'manifest.json';

const BackupManifestSchema = z.strictObject({
  id: z.string().regex(BACKUP_ID),
  label: z.string().max(200),
  createdAt: z.iso.datetime(),
  entries: z.array(
    z.strictObject({
      original: z.string(),
      stored: z.string(),
      size: z.number().int().nonnegative(),
      sha256: z.string().regex(/^[0-9a-f]{64}$/),
    }),
  ),
  /** Файлы, которых не было на момент бэкапа: при восстановлении удаляются. */
  absent: z.array(z.string()),
});

export type BackupManifest = z.infer<typeof BackupManifestSchema>;

export interface BackupStore {
  snapshot(files: readonly string[], label: string): Promise<BackupManifest>;
  list(): Promise<BackupManifest[]>;
  restore(id: string): Promise<BackupManifest>;
  remove(id: string): Promise<void>;
}

export function createBackupStore(options: { root: string; now?: () => Date }): BackupStore {
  const now = options.now ?? (() => new Date());

  async function read(id: string): Promise<BackupManifest> {
    if (!BACKUP_ID.test(id)) throw new AppError('VALIDATION', 'Invalid backup id', { id });
    const result = await readJsonFile(
      resolveInside(options.root, id, MANIFEST),
      BackupManifestSchema,
    );
    if (result.status === 'ok') return result.value;
    if (result.status === 'missing') throw new AppError('NOT_FOUND', 'Backup not found', { id });
    throw new AppError('DATA_CORRUPT', 'Backup manifest is damaged', { id, reason: result.reason });
  }

  return {
    async snapshot(files, label) {
      const unique = [...new Map(files.map((file) => [file.toLowerCase(), file])).values()];
      for (const file of unique) {
        if (!isAbsolute(file))
          throw new AppError('VALIDATION', 'Backup path must be absolute', { file });
      }

      const createdAt = now();
      const id = `${createdAt
        .toISOString()
        .replace(/[-:]/g, '')
        .replace(/\.\d+Z$/, 'Z')}-${randomBytes(4).toString('hex')}`;
      const dir = resolveInside(options.root, id);
      await mkdir(join(dir, 'files'), { recursive: true });

      const manifest: BackupManifest = {
        id,
        label,
        createdAt: createdAt.toISOString(),
        entries: [],
        absent: [],
      };
      try {
        for (const [index, original] of unique.entries()) {
          try {
            const info = await stat(original);
            if (!info.isFile())
              throw new AppError('VALIDATION', 'Only files can be backed up', { original });
          } catch (error) {
            if (errnoCode(error) !== 'ENOENT') throw error;
            manifest.absent.push(original);
            continue;
          }
          const stored = `files/${index}-${sanitizeFileName(basename(original), 'file')}`;
          const copy = resolveInside(dir, stored);
          await copyFile(original, copy);
          const digest = await hashFile(copy);
          manifest.entries.push({ original, stored, size: digest.size, sha256: digest.sha256 });
        }
        // Манифест пишется последним: бэкап без манифеста считается незавершённым.
        await writeJsonAtomic(join(dir, MANIFEST), manifest);
      } catch (error) {
        await rm(dir, { recursive: true, force: true });
        throw error;
      }
      return manifest;
    },

    async list() {
      let names: string[];
      try {
        names = await readdir(options.root);
      } catch (error) {
        if (errnoCode(error) === 'ENOENT') return [];
        throw error;
      }
      const manifests: BackupManifest[] = [];
      for (const name of names.filter((item) => BACKUP_ID.test(item))) {
        const result = await readJsonFile(join(options.root, name, MANIFEST), BackupManifestSchema);
        if (result.status === 'ok') manifests.push(result.value);
      }
      return manifests.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },

    async restore(id) {
      const manifest = await read(id);
      const dir = resolveInside(options.root, id);

      // Сначала проверяем все копии, чтобы не восстановить игру наполовину.
      for (const entry of manifest.entries) {
        const digest = await hashFile(resolveInside(dir, entry.stored));
        if (digest.sha256 !== entry.sha256) {
          throw new AppError('INTEGRITY', 'Backup copy is damaged', { file: entry.original });
        }
      }
      for (const entry of manifest.entries) {
        await mkdir(dirname(entry.original), { recursive: true });
        const temp = `${entry.original}.ultima-restore`;
        await copyFile(resolveInside(dir, entry.stored), temp);
        await renameWithRetry(temp, entry.original);
      }
      for (const original of manifest.absent) {
        await rm(original, { force: true });
      }
      return manifest;
    },

    async remove(id) {
      await read(id);
      await rm(resolveInside(options.root, id), { recursive: true, force: true });
    },
  };
}
