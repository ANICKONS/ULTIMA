// Проекты: открыть мод (создать проект или обновить существующий), собрать перевод,
// удалить. Исходник читается модулем игры, снимок строк и файлы для сборки лежат в кэше
// `ultima-cache\<GAME>\<projectId>\<sha256>\`: новая версия мода с тем же именем файла получает
// новый снимок (BG3-3), а проект собирается и без исходника, если снимок есть.
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rename, rm, stat } from 'node:fs/promises';
import { extname, isAbsolute, join } from 'node:path';
import { z } from 'zod';
import type { GameId, PackMode } from '@shared/games';
import { DEFAULT_TARGET_LANGUAGE } from '@shared/languages';
import { MenuPlaceSchema } from '@shared/mod-menu';
import type { TranslationMemoryUnit } from '@shared/translation';
import {
  countTranslated,
  isTechnical,
  PROJECT_SCHEMA_VERSION,
  SourceStringKindSchema,
  summarizeProject,
  type InstallResult,
  type PackResult,
  type Project,
  type ProjectChanges,
  type ProjectDocument,
  type ProjectSummary,
} from '@shared/projects';
import { readJsonRaw, writeFileAtomic, writeJsonAtomic } from '../../core/atomic';
import { AppError, errnoCode } from '../../core/errors';
import { assertSafeSegment, resolveInside, sanitizeFileName } from '../../core/fs-safe';
import { hashFile, type FileDigest } from '../../core/hash';
import { isProcessRunning } from '../../core/running';
import type { Logger } from '../../core/log-types';
import type { AppPaths } from '../../core/paths';
import type {
  GameModule,
  MenuAuthorFile,
  ModPipeline,
  PipelineContext,
  SourceSnapshot,
  SourceString,
  StringExchange,
} from '../../games/contract';
import type { GameRegistry } from '../../games/registry';
import type { IntegrationService } from '../integration/integration-service';
import { resolveGameTool } from '../tools/resolve';
import type { ToolManager } from '../tools/tool-manager';
import { resolveModFile } from './mod-source';
import { createSamples, type Samples } from './samples';
import { sourceFormatOf } from './project-migration';
import type { ProjectRepository, StoredProject } from './project-repository';

export interface OperationOptions {
  signal: AbortSignal;
  onProgress: (phase: string, done: number, total: number) => void;
}

export interface ProjectService {
  list(gameId: GameId): Promise<ProjectSummary[]>;
  /** Открыть мод: новый проект или обновление проекта с тем же исходником. */
  open(
    gameId: GameId,
    input: { path: string; entry: string | null },
    operation: OperationOptions,
  ): Promise<{ project: ProjectSummary; created: boolean }>;
  /** Имя готового файла и фильтр для диалога сохранения. */
  outputName(
    gameId: GameId,
    projectId: string,
    mode?: PackMode | null,
  ): Promise<{ fileName: string; filter: { name: string; extensions: string[] } }>;
  /** Проект для редактора: запись, строки исходника и данные оригинального мода. */
  load(gameId: GameId, projectId: string, operation: OperationOptions): Promise<ProjectDocument>;
  /** Полная замена правок редактора; `revision` — та, с которой редактор начал. */
  save(
    gameId: GameId,
    projectId: string,
    revision: number,
    changes: ProjectChanges,
  ): Promise<{ revision: number; updatedAt: string; project: ProjectSummary }>;
  /** Путь к исходнику мода, если файл на месте. */
  sourcePath(gameId: GameId, projectId: string): Promise<string>;
  /** Пробный мод игры для обучения: открывается обычным `open`. */
  samplePath(gameId: GameId): Promise<string>;
  /** Имя файла и фильтр для диалога экспорта строк. NOT_SUPPORTED — у игры нет обмена. */
  exchangeTarget(
    gameId: GameId,
    projectId: string,
  ): Promise<{ fileName: string; filter: { name: string; extensions: string[] } }>;
  exportStrings(
    gameId: GameId,
    strings: readonly SourceString[],
    outputPath: string,
  ): Promise<void>;
  importStrings(gameId: GameId, path: string): Promise<SourceString[]>;
  /** Просьбы к автору мода: строки меню без хэндла и исправленный файл меню (`menuRequests`). */
  menuRequests(gameId: GameId, projectId: string): Promise<MenuAuthorFile[]>;
  /** Записать исправленный файл меню мода `owner`; просить не о чем — NOT_FOUND. */
  saveMenuFile(gameId: GameId, projectId: string, owner: string, outputPath: string): Promise<void>;
  pack(
    gameId: GameId,
    projectId: string,
    outputPath: string,
    operation: OperationOptions,
    mode?: PackMode | null,
  ): Promise<PackResult>;
  /** Собрать перевод с проверкой и установить в игру (у игры есть `installer`). */
  install(gameId: GameId, projectId: string, operation: OperationOptions): Promise<InstallResult>;
  remove(gameId: GameId, projectId: string): Promise<void>;
  /**
   * Память переводов из других проектов игры на тот же язык: оригинал строки, перевод и
   * пометка «перевёл ИИ». Недавние проекты первыми, не больше `MEMORY_LIMIT` строк.
   */
  memory(
    gameId: GameId,
    language: string,
    exceptProjectId: string | null,
  ): Promise<TranslationMemoryUnit[]>;
}

export interface ProjectServiceOptions {
  games: GameRegistry;
  repository: ProjectRepository;
  integration: IntegrationService;
  tools: ToolManager;
  paths: AppPaths;
  log: Logger;
  now?: () => Date;
  /** `%LOCALAPPDATA%`: данные игр (BG3 — `Larian Studios\Baldur's Gate 3`). */
  localAppData: string;
  /** Запущен ли процесс игры; по умолчанию `tasklist`. */
  isRunning?: (images: readonly string[]) => Promise<boolean>;
  /** «Документы» и папка пользователя: туда MSCLoader может перенести папку модов. */
  userDirs: { documents: string; home: string };
  /** Версия ULTIMA для собранных переводов. */
  appVersion?: string;
  /** Пробные моды из комплекта; нет — их нет (тесты). */
  samples?: Samples;
}

const SNAPSHOT_FILE = 'snapshot.json';
/** Строк памяти из других проектов на одну задачу перевода: больше — дольше старт задачи. */
export const MEMORY_LIMIT = 20_000;
/** Файл обмена больше этого не читается: строки мода — мегабайты, не сотни. */
const MAX_EXCHANGE_BYTES = 64 * 1024 * 1024;
const SNAPSHOT_VERSION = 1;

const SnapshotFileSchema = z.strictObject({
  schemaVersion: z.literal(SNAPSHOT_VERSION),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  entry: z.string().nullable(),
  mod: z.strictObject({
    name: z.string(),
    author: z.string(),
    description: z.string(),
    version: z.string(),
  }),
  strings: z.array(
    z.strictObject({
      key: z.string(),
      text: z.string(),
      kind: SourceStringKindSchema.optional(),
      menu: MenuPlaceSchema.optional(),
    }),
  ),
  data: z.unknown(),
});

interface CachedSnapshot {
  snapshot: SourceSnapshot;
  cacheDir: string;
}

const samePath = (a: string, b: string): boolean =>
  a.replace(/\//g, '\\').toLowerCase() === b.replace(/\//g, '\\').toLowerCase();

type KeyedString = Pick<SourceString, 'key' | 'kind'>;

/**
 * Строки, которые считаются в прогрессе — как в редакторе: без технических, а у игр с
 * классификатором (MSC) ещё без скрытых — они и в сборку не идут. В 1.x технические строки MSC
 * тоже не считались. У BG3 скрытые строки считаются, как и раньше.
 */
const countableKeys = (
  game: GameModule,
  project: Project,
  strings: readonly KeyedString[],
): string[] => {
  const hidden = new Set(game.descriptor.features.classifier ? project.rows.hidden : []);
  return strings
    .filter((item) => !hidden.has(item.key) && !isTechnical(item, project.rows.technical))
    .map((item) => item.key);
};

/** Статистика проекта по строкам снимка. */
const statsOf = (
  game: GameModule,
  project: Project,
  strings: readonly KeyedString[],
): Project['stats'] => {
  const keys = countableKeys(game, project, strings);
  return { total: keys.length, translated: countTranslated(project.translations, keys) };
};

export function createProjectService(options: ProjectServiceOptions): ProjectService {
  const { games, repository, integration, tools, paths, log } = options;
  const now = options.now ?? (() => new Date());
  const isRunning = options.isRunning ?? isProcessRunning;
  const samples = options.samples ?? createSamples(null);
  /** Сводка проекта с пометкой пробного мода. */
  const summaryOf = (project: Project, sourceMissing: boolean): ProjectSummary => {
    const summary = summarizeProject(project, sourceMissing);
    return samples.isSample(project.source.path) ? { ...summary, sample: true } : summary;
  };

  /** Способ сборки: известный игре или её первый; у игры с одним способом — `null`. */
  function packMode(game: GameModule, mode: PackMode | null | undefined): PackMode | null {
    const modes = game.descriptor.packModes;
    if (mode != null && modes.includes(mode)) return mode;
    if (mode != null) throw new AppError('VALIDATION', 'Unknown pack mode', { mode });
    return modes[0] ?? null;
  }

  function pipelineOf(game: GameModule): ModPipeline {
    if (game.pipeline === undefined) {
      throw new AppError('NOT_SUPPORTED', 'Opening mods of this game is not supported yet', {
        gameId: game.descriptor.id,
      });
    }
    return game.pipeline;
  }

  async function ensureTools(game: GameModule, requirement: 'open' | 'pack'): Promise<void> {
    const status = await integration.status(game.descriptor.id);
    const ready = requirement === 'open' ? status.canOpen : status.canPack;
    if (!ready)
      throw new AppError('TOOL_MISSING', 'Required tools are not installed', {
        gameId: game.descriptor.id,
      });
  }

  function context(
    game: GameModule,
    tempDir: string,
    operation: OperationOptions,
  ): PipelineContext {
    return {
      tempDir,
      signal: operation.signal,
      progress: operation.onProgress,
      appVersion: options.appVersion ?? '',
      resolveTool: (toolId) => resolveGameTool(tools, game, toolId),
    };
  }

  async function withTemp<T>(task: (dir: string) => Promise<T>): Promise<T> {
    await mkdir(paths.temp, { recursive: true });
    const dir = await mkdtemp(join(paths.temp, 'op-'));
    try {
      return await task(dir);
    } finally {
      await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch((error: unknown) => {
        log.warn('Temporary folder was not removed', { dir, error: String(error) });
      });
    }
  }

  async function checkSource(game: GameModule, path: string): Promise<void> {
    if (!isAbsolute(path)) throw new AppError('VALIDATION', 'Source path must be absolute');
    const extension = extname(path).toLowerCase();
    if (!game.descriptor.sourceExtensions.includes(extension)) {
      throw new AppError('UNSUPPORTED_FORMAT', 'File type is not supported', {
        extension,
        supported: game.descriptor.sourceExtensions,
      });
    }
    try {
      if ((await stat(path)).isFile()) return;
    } catch (error) {
      if (errnoCode(error) !== 'ENOENT') throw error;
    }
    throw new AppError('NOT_FOUND', 'Source file not found', { reason: 'source-missing' });
  }

  const projectCacheDir = (game: GameModule, projectId: string): string =>
    resolveInside(paths.forGame('cache', game.folder), assertSafeSegment(projectId, 'projectId'));

  /** Снимок прочитан нынешней версией чтения мода (`ModPipeline.isCurrent`). */
  const isCurrent = (game: GameModule, snapshot: SourceSnapshot): boolean =>
    game.pipeline?.isCurrent?.(snapshot) ?? true;

  async function readSnapshot(
    cacheDir: string,
  ): Promise<(SourceSnapshot & { entry: string | null; sha256: string }) | null> {
    const raw = await readJsonRaw(join(cacheDir, SNAPSHOT_FILE), now).catch(() => null);
    if (raw?.status !== 'ok') return null;
    const parsed = SnapshotFileSchema.safeParse(raw.value);
    return parsed.success ? parsed.data : null;
  }

  /** Снимок исходника из кэша или новое чтение мода. Старые снимки проекта удаляются. */
  async function snapshotFor(
    game: GameModule,
    projectId: string,
    source: { path: string; entry: string | null; digest: FileDigest },
    operation: OperationOptions,
    /** Снимок прежней версии чтения тоже годится (перечитать мод нечем). */
    keepStale = false,
  ): Promise<CachedSnapshot & { entry: string | null }> {
    const projectDir = projectCacheDir(game, projectId);
    const cacheDir = join(projectDir, source.digest.sha256);
    const pipeline = pipelineOf(game);
    const cached = await readSnapshot(cacheDir);
    if (
      cached !== null &&
      (source.entry === null || cached.entry === source.entry) &&
      (keepStale || isCurrent(game, cached))
    ) {
      return { snapshot: cached, cacheDir, entry: cached.entry };
    }
    return withTemp(async (tempDir) => {
      const modFile = await resolveModFile({
        sourcePath: source.path,
        format: sourceFormatOf(source.path),
        entry: source.entry,
        extensions: pipeline.modFileExtensions,
        tempDir,
        signal: operation.signal,
      });
      const partial = join(projectDir, `.partial-${randomUUID()}`);
      await mkdir(partial, { recursive: true });
      try {
        const workDir = join(tempDir, 'work');
        await mkdir(workDir, { recursive: true });
        const snapshot = await pipeline.ingest(
          modFile.path,
          partial,
          context(game, workDir, operation),
        );
        await writeJsonAtomic(join(partial, SNAPSHOT_FILE), {
          schemaVersion: SNAPSHOT_VERSION,
          sha256: source.digest.sha256,
          entry: modFile.entry,
          ...snapshot,
        });
        await rm(cacheDir, { recursive: true, force: true });
        await rename(partial, cacheDir);
      } catch (error) {
        await rm(partial, { recursive: true, force: true });
        throw error;
      }
      // Снимки прошлых версий исходника больше не нужны.
      for (const name of await readdir(projectDir)) {
        if (name !== source.digest.sha256)
          await rm(join(projectDir, name), { recursive: true, force: true });
      }
      const fresh = await readSnapshot(cacheDir);
      if (fresh === null) throw new AppError('DATA_CORRUPT', 'Mod snapshot was not saved');
      return { snapshot: fresh, cacheDir, entry: modFile.entry };
    });
  }

  /** Просьбы к автору мода по снимку, который открыт в редакторе: мод заново не читается. */
  async function menuRequestsOf(gameId: GameId, projectId: string): Promise<MenuAuthorFile[]> {
    const game = games.get(gameId);
    const pipeline = pipelineOf(game);
    if (pipeline.menuRequests === undefined) return [];
    const { project } = await repository.get(gameId, game.folder, projectId);
    const sha256 = project.source.sha256;
    if (sha256 === null) return [];
    const cacheDir = join(projectCacheDir(game, project.id), sha256);
    const snapshot = await readSnapshot(cacheDir);
    if (snapshot === null) return [];
    return pipeline.menuRequests({ snapshot, cacheDir, language: project.target.language });
  }

  function exchangeOf(game: GameModule): StringExchange {
    const exchange = pipelineOf(game).exchange;
    if (exchange === undefined) {
      throw new AppError('NOT_SUPPORTED', 'This game has no string exchange', {
        gameId: game.descriptor.id,
      });
    }
    return exchange;
  }

  async function sourceExists(path: string): Promise<boolean> {
    try {
      return (await stat(path)).isFile();
    } catch {
      return false;
    }
  }

  /** Ключи строк последнего снимка: для счёта переводов при сохранении без чтения кэша. */
  const keysCache = new Map<string, { sha256: string; strings: readonly KeyedString[] }>();
  /** Пары памяти переводов проекта на ревизию и снимок: повторный перевод не читает кэш. */
  const memoryCache = new Map<
    string,
    { revision: number; sha256: string | null; units: readonly TranslationMemoryUnit[] }
  >();

  function rememberKeys(projectId: string, sha256: string | null, snapshot: SourceSnapshot): void {
    if (sha256 === null) return;
    keysCache.delete(projectId);
    keysCache.set(projectId, {
      sha256,
      strings: snapshot.strings.map(({ key, kind }) =>
        kind === undefined ? { key } : { key, kind },
      ),
    });
    // Хватает нескольких последних проектов: редактор открывает один.
    while (keysCache.size > 4) keysCache.delete(keysCache.keys().next().value ?? '');
  }

  async function snapshotStrings(
    game: GameModule,
    project: Project,
  ): Promise<readonly KeyedString[] | null> {
    const sha256 = project.source.sha256;
    if (sha256 === null) return null;
    const known = keysCache.get(project.id);
    if (known?.sha256 === sha256) return known.strings;
    const snapshot = await readSnapshot(join(projectCacheDir(game, project.id), sha256));
    if (snapshot === null) return null;
    rememberKeys(project.id, sha256, snapshot);
    return keysCache.get(project.id)?.strings ?? null;
  }

  /**
   * Снимок для записи: из исходника (по SHA-256 — из кэша без распаковки), а если исходника
   * нет — последний снимок из кэша. Запись обновляется, если изменились исходник или счёт
   * строк. `beforeRead` вызывается, только если мод придётся читать заново.
   */
  async function currentSnapshot(
    game: GameModule,
    stored: StoredProject,
    operation: OperationOptions,
    beforeRead?: () => Promise<void>,
  ): Promise<CachedSnapshot & { stored: StoredProject; sourceMissing: boolean }> {
    const projectId = stored.project.id;
    const source = stored.project.source;
    if (await sourceExists(source.path)) {
      operation.onProgress('hash', 0, 1);
      const digest = await hashFile(source.path, { signal: operation.signal });
      let keepStale = false;
      if (beforeRead !== undefined) {
        const cached = await readSnapshot(join(projectCacheDir(game, projectId), digest.sha256));
        if (cached === null) await beforeRead();
        // Снимок прежней версии чтения: без инструментов открывается он, с ними мод читается
        // заново.
        else if (!isCurrent(game, cached)) {
          keepStale = await beforeRead().then(
            () => false,
            () => true,
          );
        }
      }
      const result = await snapshotFor(
        game,
        projectId,
        { path: source.path, entry: source.entry, digest },
        operation,
        keepStale,
      );
      const stats = statsOf(game, stored.project, result.snapshot.strings);
      const changed =
        digest.sha256 !== source.sha256 ||
        result.entry !== source.entry ||
        stats.total !== stored.project.stats.total ||
        stats.translated !== stored.project.stats.translated;
      let next = stored;
      if (changed) {
        const saved = await repository.save(game.folder, stored, {
          ...stored.project,
          source: { ...source, sha256: digest.sha256, size: digest.size, entry: result.entry },
          stats,
        });
        next = { project: saved, file: `${saved.id}.json`, legacy: false };
      }
      rememberKeys(projectId, digest.sha256, result.snapshot);
      return { ...result, stored: next, sourceMissing: false };
    }
    if (source.sha256 !== null) {
      const cacheDir = join(projectCacheDir(game, projectId), source.sha256);
      const snapshot = await readSnapshot(cacheDir);
      if (snapshot !== null) {
        rememberKeys(projectId, source.sha256, snapshot);
        return { snapshot, cacheDir, stored, sourceMissing: true };
      }
    }
    throw new AppError('NOT_FOUND', 'Mod source is missing and was never read', {
      reason: 'source-missing',
    });
  }

  return {
    list(gameId) {
      return repository.list(gameId, games.get(gameId).folder);
    },

    async open(gameId, input, operation) {
      const game = games.get(gameId);
      const pipeline = pipelineOf(game);
      await checkSource(game, input.path);
      await ensureTools(game, 'open');

      operation.onProgress('hash', 0, 1);
      const digest = await hashFile(input.path, { signal: operation.signal });
      const existing = await repository.findBySource(gameId, game.folder, input.path);
      const projectId = existing?.project.id ?? randomUUID();
      const entry = input.entry ?? existing?.project.source.entry ?? null;

      const { snapshot, entry: usedEntry } = await snapshotFor(
        game,
        projectId,
        { path: input.path, entry, digest },
        operation,
      ).catch(async (error: unknown) => {
        if (existing === null)
          await rm(projectCacheDir(game, projectId), { recursive: true, force: true });
        throw error;
      });
      const source = {
        path: input.path,
        format: sourceFormatOf(input.path),
        sha256: digest.sha256,
        size: digest.size,
        entry: usedEntry,
      };

      if (existing !== null) {
        const saved = await repository.save(game.folder, existing, {
          ...existing.project,
          source,
          stats: statsOf(game, existing.project, snapshot.strings),
        });
        return { project: summaryOf(saved, false), created: false };
      }

      const language = DEFAULT_TARGET_LANGUAGE;
      const timestamp = now().toISOString();
      const project: Project = {
        schemaVersion: PROJECT_SCHEMA_VERSION,
        id: projectId,
        gameId,
        revision: 1,
        createdAt: timestamp,
        updatedAt: timestamp,
        source,
        target: { language },
        meta: pipeline.defaultMeta(snapshot, language, randomUUID()),
        translations: {},
        rows: { bookmarked: [], hidden: [], technical: {}, machine: [] },
        custom: [],
        // Технические строки в счёт не идут.
        stats: {
          total: snapshot.strings.filter((item) => item.kind !== 'technical').length,
          translated: 0,
        },
      };
      try {
        const created = await repository.create(game.folder, project);
        log.info(`${gameId}: project created`, { projectId, strings: snapshot.strings.length });
        return { project: summaryOf(created, false), created: true };
      } catch (error) {
        await rm(projectCacheDir(game, projectId), { recursive: true, force: true });
        throw error;
      }
    },

    async outputName(gameId, projectId, mode) {
      const game = games.get(gameId);
      const pipeline = pipelineOf(game);
      const { project } = await repository.get(gameId, game.folder, projectId);
      return {
        fileName: pipeline.outputFileName(project, packMode(game, mode)),
        filter: pipeline.outputFilter,
      };
    },

    async load(gameId, projectId, operation) {
      const game = games.get(gameId);
      pipelineOf(game);
      const stored = await repository.get(gameId, game.folder, projectId);
      // Перечитать мод можно только с инструментами; снимок из кэша открывается и без них.
      const current = await currentSnapshot(game, stored, operation, () =>
        ensureTools(game, 'open'),
      );
      return {
        project: current.stored.project,
        strings: current.snapshot.strings.map(({ key, text, kind, menu }) => ({
          key,
          text,
          ...(kind === undefined ? {} : { kind }),
          ...(menu === undefined ? {} : { menu }),
        })),
        original: current.snapshot.mod,
        sourceMissing: current.sourceMissing,
        ...(samples.isSample(current.stored.project.source.path) ? { sample: true } : {}),
      };
    },

    async save(gameId, projectId, revision, changes) {
      const game = games.get(gameId);
      const stored = await repository.get(gameId, game.folder, projectId);
      if (stored.legacy || stored.project.revision !== revision) {
        throw new AppError('REVISION_CONFLICT', 'Project changed since it was opened', {
          projectId,
        });
      }
      const next: Project = { ...stored.project, ...changes };
      const strings = await snapshotStrings(game, stored.project);
      // Скрытые и технические строки меняются в редакторе — счёт пересчитывается целиком.
      next.stats =
        strings === null
          ? { total: stored.project.stats.total, translated: null }
          : statsOf(game, next, strings);
      const saved = await repository.save(game.folder, stored, next);
      return {
        revision: saved.revision,
        updatedAt: saved.updatedAt,
        project: summaryOf(saved, !(await sourceExists(saved.source.path))),
      };
    },

    samplePath: (gameId) => samples.pathOf(games.get(gameId)),

    async sourcePath(gameId, projectId) {
      const game = games.get(gameId);
      const { project } = await repository.get(gameId, game.folder, projectId);
      if (!(await sourceExists(project.source.path))) {
        throw new AppError('NOT_FOUND', 'Mod source is missing', { reason: 'source-missing' });
      }
      return project.source.path;
    },

    async exchangeTarget(gameId, projectId) {
      const game = games.get(gameId);
      const exchange = exchangeOf(game);
      const { project } = await repository.get(gameId, game.folder, projectId);
      const base = sanitizeFileName(project.meta.name, 'strings');
      return {
        fileName: `${base}.${exchange.filter.extensions[0] ?? 'txt'}`,
        filter: exchange.filter,
      };
    },

    menuRequests: menuRequestsOf,

    async saveMenuFile(gameId, projectId, owner, outputPath) {
      if (!isAbsolute(outputPath)) throw new AppError('VALIDATION', 'Output path must be absolute');
      const request = (await menuRequestsOf(gameId, projectId)).find(
        (item) => item.owner.toLowerCase() === owner.toLowerCase(),
      );
      if (request === undefined) {
        throw new AppError('NOT_FOUND', 'Nothing to add to the mod menu file', {
          reason: 'no-menu-request',
        });
      }
      await writeFileAtomic(outputPath, request.file);
    },

    async exportStrings(gameId, strings, outputPath) {
      const exchange = exchangeOf(games.get(gameId));
      if (!isAbsolute(outputPath)) throw new AppError('VALIDATION', 'Output path must be absolute');
      await writeFileAtomic(outputPath, exchange.build(strings));
    },

    async importStrings(gameId, path) {
      const exchange = exchangeOf(games.get(gameId));
      if (!isAbsolute(path)) throw new AppError('VALIDATION', 'Path must be absolute');
      const info = await stat(path);
      if (!info.isFile()) throw new AppError('NOT_FOUND', 'File not found');
      if (info.size > MAX_EXCHANGE_BYTES) {
        throw new AppError('VALIDATION', 'File is too large', { size: info.size });
      }
      const text = (await readFile(path, 'utf8')).replace(/^\uFEFF/, '');
      return exchange.parse(text);
    },

    async pack(gameId, projectId, outputPath, operation, mode) {
      const game = games.get(gameId);
      const pipeline = pipelineOf(game);
      await ensureTools(game, 'pack');
      const initial = await repository.get(gameId, game.folder, projectId);
      if (!isAbsolute(outputPath)) throw new AppError('VALIDATION', 'Output path must be absolute');
      if (samePath(outputPath, initial.project.source.path)) {
        throw new AppError('VALIDATION', 'Output would overwrite the mod source', {
          reason: 'output-is-source',
        });
      }
      const { stored, snapshot, cacheDir } = await currentSnapshot(game, initial, operation);
      const report = await withTemp((tempDir) =>
        pipeline.pack(
          { project: stored.project, snapshot, cacheDir, outputPath, mode: packMode(game, mode) },
          context(game, tempDir, operation),
        ),
      );
      log.info(`${gameId}: translation packed`, {
        projectId,
        files: report.files,
        translated: report.translated,
        strings: report.strings,
      });
      return { ...report, revision: stored.project.revision };
    },

    async install(gameId, projectId, operation) {
      const game = games.get(gameId);
      const pipeline = pipelineOf(game);
      const installer = pipeline.installer;
      if (installer === undefined) {
        throw new AppError('NOT_SUPPORTED', 'This game has no installer', { gameId });
      }
      await ensureTools(game, 'pack');
      const initial = await repository.get(gameId, game.folder, projectId);
      if (samples.isSample(initial.project.source.path)) {
        throw new AppError('NOT_SUPPORTED', 'Sample mod translation is not installed', {
          reason: 'sample',
        });
      }
      const { stored, snapshot, cacheDir } = await currentSnapshot(game, initial, operation);
      return withTemp(async (tempDir) => {
        const packDir = join(tempDir, 'pack');
        const installDir = join(tempDir, 'install');
        await mkdir(packDir, { recursive: true });
        await mkdir(installDir, { recursive: true });
        const zipPath = join(tempDir, 'translation.zip');
        // В игру ставится первый способ сборки (MSC — таблица для патчера).
        const report = await pipeline.pack(
          {
            project: stored.project,
            snapshot,
            cacheDir,
            outputPath: zipPath,
            mode: game.descriptor.packModes[0] ?? null,
          },
          context(game, packDir, operation),
        );
        const gamePath = (await integration.status(gameId)).gamePath;
        operation.onProgress('install', 0, 1);
        const outcome = await installer.install(
          { zipPath, report, snapshot },
          {
            ...context(game, installDir, operation),
            localAppData: options.localAppData,
            backupsDir: paths.forGame('backups', game.folder),
            isRunning,
            now,
            gamePath: gamePath?.valid === true ? gamePath.path : null,
            userDirs: options.userDirs,
          },
        );
        log.info(`${gameId}: translation installed`, {
          projectId,
          order: outcome.order,
          backup: outcome.backupPath !== null,
        });
        return {
          name: report.name,
          folder: report.folder,
          uuid: report.uuid,
          strings: report.strings,
          translated: report.translated,
          sanitized: report.sanitized,
          ...(report.menuFile === true ? { menuFile: true } : {}),
          revision: stored.project.revision,
          ...outcome,
        };
      });
    },

    async remove(gameId, projectId) {
      const game = games.get(gameId);
      await repository.remove(gameId, game.folder, projectId);
      keysCache.delete(projectId);
      memoryCache.delete(projectId);
      await rm(projectCacheDir(game, projectId), { recursive: true, force: true, maxRetries: 3 });
    },

    async memory(gameId, language, exceptProjectId) {
      const game = games.get(gameId);
      // Сначала недавние проекты: при пределе остаются свежие переводы.
      const summaries = (await repository.list(gameId, game.folder))
        .filter((item) => item.id !== exceptProjectId && item.targetLanguage === language)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      const units: TranslationMemoryUnit[] = [];
      for (const summary of summaries) {
        if (units.length >= MEMORY_LIMIT) break;
        let stored: StoredProject;
        try {
          stored = await repository.get(gameId, game.folder, summary.id);
        } catch {
          continue;
        }
        const { project } = stored;
        const cached = memoryCache.get(project.id);
        let pairs: readonly TranslationMemoryUnit[];
        if (
          cached !== undefined &&
          cached.revision === project.revision &&
          cached.sha256 === project.source.sha256
        ) {
          pairs = cached.units;
        } else {
          const snapshot =
            project.source.sha256 === null
              ? null
              : await readSnapshot(join(projectCacheDir(game, project.id), project.source.sha256));
          // Без снимка оригинал строки неизвестен — память из этого проекта не взять.
          if (snapshot === null) continue;
          const machine = new Set(project.rows.machine);
          const collected: TranslationMemoryUnit[] = [];
          for (const { key, text } of snapshot.strings) {
            const translation = project.translations[key] ?? '';
            if (text.trim() === '' || translation.trim() === '' || translation === text) continue;
            collected.push({ text, translation, ...(machine.has(key) ? { machine: true } : {}) });
          }
          pairs = collected;
          memoryCache.set(project.id, {
            revision: project.revision,
            sha256: project.source.sha256,
            units: collected,
          });
          while (memoryCache.size > 64) memoryCache.delete(memoryCache.keys().next().value ?? '');
        }
        units.push(...pairs.slice(0, MEMORY_LIMIT - units.length));
      }
      return units;
    },
  };
}
