// Проекты перевода сборок на диске: `workspace\<GAME>\modpacks\<id>\`.
//
//   modpack.json   запись проекта: экземпляр MO2, профиль, язык, пак перевода, итог скана
//   scan.json      строки последнего скана и данные игры для сборки (перезаписывается сканом)
//   journal.jsonl  переводы (journal.ts)
//   revisions\     что изменилось между сканами, последние пять (revisions.ts)
//
// Запись — атомарно. Повреждённый modpack.json не роняет список: проект пропускается с
// предупреждением в логе.
import { readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { GameIdSchema } from '@shared/games';
import { MenuPlaceSchema } from '@shared/mod-menu';
import {
  MODPACK_REVISIONS_KEPT,
  ModpackInstalledSchema,
  ModpackKindSchema,
  ModpackLastPackSchema,
  ModpackProgressSchema,
  ModpackScanSummarySchema,
} from '@shared/modpacks';
import { writeFileAtomic, writeJsonAtomic } from '../../core/atomic';
import { AppError, errnoCode } from '../../core/errors';
import { assertSafeSegment, resolveInside } from '../../core/fs-safe';
import type { Logger } from '../../core/log-types';
import { createJournal, type Journal } from './journal';
import { RevisionFileSchema, revisionFileName, type RevisionFile } from './revisions';

export const ModpackRecordSchema = z.strictObject({
  schemaVersion: z.literal(1),
  id: z.uuid(),
  gameId: GameIdSchema,
  /** Откуда сборка: экземпляр MO2 (`instance` + `profile`) или папка с паками (`instance`). */
  kind: ModpackKindSchema.default('mo2'),
  name: z.string(),
  instance: z.string(),
  profile: z.string(),
  language: z.string(),
  /** Пак перевода: имя, папка и UUID мода. */
  pack: z.strictObject({
    name: z.string(),
    folder: z.string(),
    uuid: z.uuid(),
    /** Номер последней сборки пака: Version64 = 1.0.<ревизия>.<номер>. */
    build: z.number().int().nonnegative().default(0),
    /** Ревизия сборки (коллекции), которую указал человек. */
    revision: z.number().int().min(0).max(0xffff).nullable().default(null),
  }),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  scan: ModpackScanSummarySchema.nullable(),
  /** Состояние строк после последнего скана или перевода. */
  progress: ModpackProgressSchema.nullable().default(null),
  lastPack: ModpackLastPackSchema.nullable().default(null),
  installed: ModpackInstalledSchema.nullable().default(null),
});
export type ModpackRecord = z.infer<typeof ModpackRecordSchema>;

/**
 * 2 — у строк перевод игры по тексту (`official`); 3 — у модов категория; 4 — у английских
 * файлов записи перевода мода на том же пути (сборка пака переносит их).
 */
export const SCAN_FILE_VERSION = 4;

const ModpackUnitSchema = z.strictObject({
  key: z.string(),
  text: z.string(),
  hash: z.string(),
  version: z.string(),
  mods: z.array(z.number().int().nonnegative()),
  vanilla: z.boolean(),
  native: z
    .strictObject({ text: z.string(), version: z.string(), mod: z.number().int() })
    .nullable(),
  official: z.string().nullable(),
  /** Строка меню настроек мода; нет — текст мода (или скан старше мест в меню). */
  menu: MenuPlaceSchema.optional(),
});

export const ScanFileSchema = z.strictObject({
  version: z.literal(SCAN_FILE_VERSION),
  scannedAt: z.iso.datetime(),
  mods: z.array(
    z.strictObject({
      name: z.string(),
      category: z.string().nullable(),
      /** Нет у сканов до ревизий: такой мод не считается обновлённым. */
      fingerprint: z.string().default(''),
    }),
  ),
  units: z.array(ModpackUnitSchema),
  data: z.unknown(),
});
export type ScanFile = z.infer<typeof ScanFileSchema>;

export interface ModpackStore {
  list(gameFolder: string): Promise<ModpackRecord[]>;
  /** Нет проекта — NOT_FOUND. */
  get(gameFolder: string, id: string): Promise<ModpackRecord>;
  save(gameFolder: string, record: ModpackRecord): Promise<void>;
  /** Последний скан; нет или не читается — `null` (скан повторяется). */
  readScan(gameFolder: string, id: string): Promise<ScanFile | null>;
  writeScan(gameFolder: string, id: string, scan: ScanFile): Promise<void>;
  /** Журнал переводов проекта (один объект на файл: записи идут по очереди). */
  journal(gameFolder: string, id: string): Journal;
  /** Записать ревизию и оставить последние `MODPACK_REVISIONS_KEPT`. */
  writeRevision(gameFolder: string, id: string, revision: RevisionFile): Promise<void>;
  /** Ревизии, новые первыми; негодные файлы пропускаются. */
  listRevisions(gameFolder: string, id: string): Promise<RevisionFile[]>;
  /** Удалить проект целиком: запись, скан, журнал, ревизии. */
  remove(gameFolder: string, id: string): Promise<void>;
}

export function createModpackStore(options: {
  /** `workspace\<GAME>`. */
  workspace: (gameFolder: string) => string;
  log: Logger;
}): ModpackStore {
  const { log } = options;
  const root = (gameFolder: string) => join(options.workspace(gameFolder), 'modpacks');
  const dirOf = (gameFolder: string, id: string) =>
    resolveInside(root(gameFolder), assertSafeSegment(id, 'modpackId'));
  const journals = new Map<string, Journal>();

  async function readRecord(file: string): Promise<ModpackRecord | null> {
    let raw: string;
    try {
      raw = await readFile(file, 'utf8');
    } catch (error) {
      if (errnoCode(error) === 'ENOENT') return null;
      throw error;
    }
    try {
      const parsed = ModpackRecordSchema.safeParse(JSON.parse(raw));
      if (parsed.success) return parsed.data;
      log.warn('modpack.json does not match the schema', { file });
    } catch {
      log.warn('modpack.json is not valid JSON', { file });
    }
    return null;
  }

  return {
    async list(gameFolder) {
      let entries;
      try {
        entries = await readdir(root(gameFolder), { withFileTypes: true });
      } catch (error) {
        if (errnoCode(error) === 'ENOENT') return [];
        throw error;
      }
      const records = await Promise.all(
        entries
          .filter((entry) => entry.isDirectory())
          .map((entry) => readRecord(join(root(gameFolder), entry.name, 'modpack.json'))),
      );
      return records
        .filter((record): record is ModpackRecord => record !== null)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },
    async get(gameFolder, id) {
      const record = await readRecord(join(dirOf(gameFolder, id), 'modpack.json'));
      if (record === null) throw new AppError('NOT_FOUND', 'Modpack project not found', { id });
      return record;
    },
    async save(gameFolder, record) {
      await writeJsonAtomic(join(dirOf(gameFolder, record.id), 'modpack.json'), record);
    },
    async readScan(gameFolder, id) {
      try {
        const raw = await readFile(join(dirOf(gameFolder, id), 'scan.json'), 'utf8');
        const parsed = ScanFileSchema.safeParse(JSON.parse(raw));
        if (parsed.success) return parsed.data;
        log.warn('scan.json does not match the schema', { id });
      } catch (error) {
        if (errnoCode(error) !== 'ENOENT') log.warn('scan.json is not readable', { id, error });
      }
      return null;
    },
    async writeScan(gameFolder, id, scan) {
      // Без отступов: в большой сборке строк — сотни тысяч.
      await writeFileAtomic(join(dirOf(gameFolder, id), 'scan.json'), JSON.stringify(scan));
    },
    async remove(gameFolder, id) {
      const dir = dirOf(gameFolder, id);
      journals.delete(join(dir, 'journal.jsonl').toLowerCase());
      await rm(dir, { recursive: true, force: true, maxRetries: 3 });
    },
    async writeRevision(gameFolder, id, revision) {
      const dir = join(dirOf(gameFolder, id), 'revisions');
      await writeFileAtomic(join(dir, revisionFileName(revision.id)), JSON.stringify(revision));
      // Имена — время скана: по алфавиту они идут по времени.
      const names = (await readdir(dir)).filter((name) => name.endsWith('.json')).sort();
      for (const name of names.slice(0, Math.max(0, names.length - MODPACK_REVISIONS_KEPT))) {
        await rm(join(dir, name), { force: true });
      }
    },
    async listRevisions(gameFolder, id) {
      const dir = join(dirOf(gameFolder, id), 'revisions');
      let names: string[];
      try {
        names = (await readdir(dir)).filter((name) => name.endsWith('.json'));
      } catch (error) {
        if (errnoCode(error) === 'ENOENT') return [];
        throw error;
      }
      const files = await Promise.all(
        names.map(async (name) => {
          try {
            const parsed = RevisionFileSchema.safeParse(
              JSON.parse(await readFile(join(dir, name), 'utf8')),
            );
            if (parsed.success) return parsed.data;
          } catch {
            // Испорченный файл ревизии — пропустить.
          }
          log.warn('Modpack revision is not readable', { name });
          return null;
        }),
      );
      return files
        .filter((file): file is RevisionFile => file !== null)
        .sort((a, b) => b.id.localeCompare(a.id));
    },
    journal(gameFolder, id) {
      const file = join(dirOf(gameFolder, id), 'journal.jsonl');
      const key = file.toLowerCase();
      let journal = journals.get(key);
      if (journal === undefined) {
        journal = createJournal(file);
        journals.set(key, journal);
      }
      return journal;
    },
  };
}
