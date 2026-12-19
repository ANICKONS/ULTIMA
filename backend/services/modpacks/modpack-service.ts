// Перевод сборок: папка экземпляра Mod Organizer 2 в настройках игры, сводка его профилей и
// проекты перевода (экземпляр + профиль + язык): скан, предзаполнение, авто-перевод, сборка пака
// и установка в MO2 в main. Папки MO2 пишет только установка.
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import type { GameId } from '@shared/games';
import type {
  ModpackChangeKind,
  ModpackChangePage,
  ModpackChanges,
  ModpackDecision,
  ModpackFilter,
  ModpackInstall,
  ModpackJob,
  ModpackPackSettings,
  ModpackPackReport,
  ModpackMod,
  ModpackProfileSummary,
  ModpackRevision,
  ModpackRow,
  ModpackRows,
  ModpackScope,
  ModpackSource,
  ModpackStatus,
  ModpackSummary,
  ModpackTarget,
} from '@shared/modpacks';
import { modpackVersion } from '@shared/modpacks';
import type { TranslationResult } from '@shared/translation';
import { AppError, isAppError, throwIfAborted } from '../../core/errors';
import { sanitizeFileName } from '../../core/fs-safe';
import { isProcessRunning } from '../../core/running';
import type { Logger } from '../../core/log-types';
import type { AppPaths } from '../../core/paths';
import type {
  GameModule,
  ModpackInstance,
  ModpackPassport,
  ModpackSource as GameModpackSource,
  PassportEntry,
  ModpackUnit,
} from '../../games/contract';
import type { GameRegistry } from '../../games/registry';
import type { EngineChoice } from '@shared/engine-choice';
import type { EngineResolver } from '../../translation/engine-resolver';
import { createPauseGate, type PauseGate } from '../../translation/service';
import type { DictionaryService } from '../dictionary/dictionary-service';
import type { IntegrationService } from '../integration/integration-service';
import type { ProjectService } from '../projects/project-service';
import type { SettingsStore } from '../settings/settings-store';
import { resolveGameTool } from '../tools/resolve';
import type { ToolManager } from '../tools/tool-manager';
import { decisionRecords } from './decisions';
import type { JournalInput } from './journal';
import { runModpackJob } from './modpack-job';
import {
  SCAN_FILE_VERSION,
  type ModpackRecord,
  type ModpackStore,
  type ScanFile,
} from './modpack-store';
import { analyze, memoryOf, nativeIssuesOf, prefill, queueOf } from './progress';
import { changesPage, diffScans, summaryOfRevision, type RevisionFile } from './revisions';
import {
  indexOfKey,
  inScope,
  modsOf,
  orderOf,
  rowOf,
  rowsOf,
  selectionOf,
  type Workspace,
} from './rows';
import { checkTranslation } from './analyzer';

export interface ScanOptions {
  signal: AbortSignal;
  onProgress: (progress: { phase: string; done: number; total: number }) => void;
}

export interface TranslateOptions {
  jobId: string;
  /** Движок, выбранный в панели авто-перевода. */
  choice: EngineChoice;
  /** Что переводить: вся очередь, категория или мод. */
  scope: ModpackScope;
  signal: AbortSignal;
  onJob: (job: ModpackJob) => void;
}

export interface PackOptions {
  outputPath: string;
  signal: AbortSignal;
  onProgress: (progress: { phase: string; done: number; total: number }) => void;
}

export interface ModpackService {
  status(gameId: GameId): Promise<ModpackStatus>;
  /** Запомнить экземпляр MO2. Не экземпляр — NOT_FOUND (`not-mo2`), другая игра — NOT_SUPPORTED. */
  setSource(gameId: GameId, dir: string): Promise<ModpackStatus>;
  clearSource(gameId: GameId): Promise<ModpackStatus>;
  list(gameId: GameId): Promise<ModpackSummary[]>;
  /**
   * Проект сборки из папки с паками (распакованные моды, папка `Mods` под Vortex). Уже есть
   * такой (та же папка и язык) — он и возвращается. Нет паков — NOT_FOUND (`no-paks`).
   */
  addFolder(gameId: GameId, dir: string, language: string): Promise<ModpackSummary>;
  /**
   * Удалить проект сборки из ULTIMA: переводы, правки, ревизии. Моды, MO2 и собранные паки не
   * трогаются. Идёт скан, перевод или сборка — CONFLICT.
   */
  remove(gameId: GameId, id: string): Promise<void>;
  /** Новая папка того же проекта (ревизию сборки положили в другую): история остаётся. */
  relocate(gameId: GameId, id: string, dir: string): Promise<ModpackSummary>;
  /** Проект профиля выбранного экземпляра; уже есть такой (тот же язык) — он и возвращается. */
  create(gameId: GameId, profile: string, language: string): Promise<ModpackSummary>;
  /**
   * Прочитать сборку заново и подставить перевод игры и уже переведённые тексты. Идёт скан,
   * перевод или сборка пака этого проекта — CONFLICT (`busy`).
   */
  scan(gameId: GameId, id: string, options: ScanOptions): Promise<ModpackSummary>;
  /**
   * Авто-перевод очереди движком из настроек «Перевод». Сборка не сканировалась — NOT_FOUND
   * (`no-scan`); идёт скан или перевод — CONFLICT (`busy`).
   */
  translate(
    gameId: GameId,
    id: string,
    options: TranslateOptions,
  ): Promise<{ result: TranslationResult; project: ModpackSummary }>;
  /** Моды сборки со строками и готовностью. Сборка не сканировалась — NOT_FOUND (`no-scan`). */
  mods(gameId: GameId, id: string): Promise<ModpackMod[]>;
  /** Строки сборки страницей: область, фильтр, поиск. */
  rows(
    gameId: GameId,
    id: string,
    query: {
      scope: ModpackScope;
      filter: ModpackFilter;
      query: string;
      offset: number;
      limit: number;
    },
  ): Promise<ModpackRows>;
  /** Ревизии сборки (последние сканы с изменениями), новые первыми. */
  revisions(gameId: GameId, id: string): Promise<ModpackRevision[]>;
  /** Изменения строк ревизии страницей. Ревизии нет — NOT_FOUND (`no-revision`). */
  changes(
    gameId: GameId,
    id: string,
    query: {
      revision: string;
      scope: ModpackScope;
      kind: ModpackChangeKind | 'all';
      query: string;
      offset: number;
      limit: number;
    },
  ): Promise<ModpackChangePage>;
  /**
   * Решение по сверке для строк по ключам или для всей выборки. Строки, к которым решение не
   * относится, пропускаются. Во время скана — CONFLICT (`busy`); во время перевода можно: задача
   * решения человека не перезаписывает.
   */
  decide(
    gameId: GameId,
    id: string,
    decision: ModpackDecision,
    target: ModpackTarget,
  ): Promise<{ changed: number; project: ModpackSummary }>;
  /**
   * Собрать один пак перевода сборки (zip: пак и info.json) с проверкой. Можно во время
   * перевода (берётся то, что уже в журнале); во время скана или другой сборки — CONFLICT.
   */
  pack(
    gameId: GameId,
    id: string,
    options: PackOptions,
  ): Promise<{ report: ModpackPackReport; project: ModpackSummary }>;
  /**
   * Собрать пак и поставить его модом в MO2 (последним в списке профиля, прежние переводы
   * выключаются, с бэкапом). Запущен MO2 или игра — FILE_LOCKED до сборки; занятость — как у
   * `pack`.
   */
  install(
    gameId: GameId,
    id: string,
    options: Omit<PackOptions, 'outputPath'>,
  ): Promise<{ report: ModpackPackReport; install: ModpackInstall; project: ModpackSummary }>;
  /**
   * Правка перевода строки человеком (`o: manual`); пустая — строка снова в очереди. Тот же
   * текст — без записи. Во время скана — CONFLICT; во время перевода можно: задача правку не
   * перезапишет.
   */
  edit(
    gameId: GameId,
    id: string,
    key: string,
    text: string,
  ): Promise<{ row: ModpackRow; project: ModpackSummary }>;
  /**
   * Имя пака (папка выводится из него) и ревизия сборки. UUID не меняется: обновления остаются
   * тем же модом. Во время скана или сборки — CONFLICT.
   */
  configure(gameId: GameId, id: string, settings: ModpackPackSettings): Promise<ModpackSummary>;
  /** Пауза идущего перевода: новые пачки не уходят, начатые доходят до журнала. */
  pause(id: string): void;
  resume(id: string): void;
}

export interface ModpackServiceOptions {
  games: GameRegistry;
  settings: SettingsStore;
  store: ModpackStore;
  integration: Pick<IntegrationService, 'status'>;
  tools: ToolManager;
  paths: Pick<AppPaths, 'temp' | 'forGame'>;
  engines: EngineResolver;
  dictionary: Pick<DictionaryService, 'glossaryFor' | 'officialTexts'>;
  projects: Pick<ProjectService, 'memory'>;
  /** Не давать системе уснуть, пока идёт перевод; возвращает «отпустить». */
  keepAwake?: () => () => void;
  /** Запущен ли процесс (MO2, игра): установка в MO2 ждёт, пока они закрыты. */
  isRunning?: (images: readonly string[]) => Promise<boolean>;
  log: Logger;
  now?: () => Date;
}

const sameDir = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** Имя проекта папки: её имя; у папки `Mods` (её разворачивает Vortex) — имя папки над ней. */
function folderName(dir: string): string {
  const name = basename(dir);
  return name.toLowerCase() === 'mods' ? basename(dirname(dir)) || name : name;
}

/** Сравнение с прошлым сканом по contentuid и хэшу английского текста. */
export function compareScans(
  previous: readonly Pick<ModpackUnit, 'key' | 'hash'>[],
  next: readonly Pick<ModpackUnit, 'key' | 'hash'>[],
): ModpackChanges {
  const before = new Map(previous.map((unit) => [unit.key, unit.hash]));
  let added = 0;
  let changed = 0;
  for (const unit of next) {
    const hash = before.get(unit.key);
    if (hash === undefined) added += 1;
    else if (hash !== unit.hash) changed += 1;
    before.delete(unit.key);
  }
  return { added, changed, removed: before.size };
}

function summaryOf(record: ModpackRecord, job: ModpackJob | null = null): ModpackSummary {
  return {
    id: record.id,
    kind: record.kind,
    name: record.name,
    instance: record.instance,
    profile: record.profile,
    language: record.language,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    scan: record.scan,
    progress: record.progress,
    job,
    pack: {
      name: record.pack.name,
      folder: record.pack.folder,
      revision: record.pack.revision,
      build: record.pack.build,
    },
    lastPack: record.lastPack,
    installed: record.installed,
  };
}

export function createModpackService(options: ModpackServiceOptions): ModpackService {
  const { games, settings, store, integration, tools, paths, log } = options;
  const now = options.now ?? (() => new Date());
  /** Что сейчас делается с проектом: скан или перевод — по одному за раз. */
  const busy = new Map<string, 'scan' | 'translate'>();
  const jobs = new Map<string, { job: ModpackJob; gate: PauseGate }>();
  const summary = (record: ModpackRecord) => summaryOf(record, jobs.get(record.id)?.job ?? null);

  /**
   * Скан и состояние строк последнего открытого проекта: файл скана — десятки мегабайт, а экран
   * сверки спрашивает страницы часто. Новый скан или запись в журнал — пересчёт.
   */
  let cached: { id: string; scan: ScanFile; workspace: Workspace; revision: number } | null = null;
  const packing = new Set<string>();
  const isRunning = options.isRunning ?? isProcessRunning;

  /**
   * Перевод записи файла для сборки пака: строка переведена (наш перевод или принятый перевод
   * мода) — он; иначе — перевод того же английского текста у другой строки.
   */
  function resolverOf(workspace: Workspace): (key: string, text: string) => string | null {
    const byKey = new Map<string, { text: string; translation: string }>();
    const byText = new Map<string, string>();
    workspace.scan.units.forEach((unit, index) => {
      const state = workspace.analysis.states[index];
      const record = workspace.records.get(unit.key);
      const translation =
        state === 'translated'
          ? (record?.t ?? null)
          : state === 'native'
            ? (unit.native?.text ?? null)
            : null;
      if (translation === null || translation.trim() === '') return;
      byKey.set(unit.key, { text: unit.text, translation });
      if (!byText.has(unit.text)) byText.set(unit.text, translation);
    });
    return (key, text) => {
      const own = byKey.get(key);
      if (own !== undefined && own.text === text) return own.translation;
      return byText.get(text) ?? null;
    };
  }

  /** Ревизии последнего открытого проекта: меняются только сканом. */
  let revisionsCache: { id: string; files: RevisionFile[] } | null = null;
  async function revisionsOf(game: GameModule, id: string): Promise<RevisionFile[]> {
    if (revisionsCache?.id !== id) {
      revisionsCache = { id, files: await store.listRevisions(game.folder, id) };
    }
    return revisionsCache.files;
  }
  async function workspaceOf(game: GameModule, record: ModpackRecord): Promise<Workspace> {
    const journal = store.journal(game.folder, record.id);
    const records = await journal.load();
    const grammar = game.translation?.grammar ?? null;
    let base = cached?.id === record.id ? cached : null;
    if (base === null || base.scan.scannedAt !== record.scan?.scannedAt) {
      const scan = await store.readScan(game.folder, record.id);
      if (scan === null) {
        throw new AppError('NOT_FOUND', 'Modpack is not scanned', { reason: 'no-scan' });
      }
      const nativeIssues = nativeIssuesOf(scan.units, grammar, record.language);
      const workspace: Workspace = {
        scan,
        records,
        nativeIssues,
        order: orderOf(scan.units),
        analysis: analyze(scan.units, records, grammar, record.language, nativeIssues),
        check: (source, target) => checkTranslation(grammar, record.language, source, target),
      };
      base = { id: record.id, scan, workspace, revision: journal.revision };
      cached = base;
    } else if (base.revision !== journal.revision) {
      const { scan, nativeIssues } = base.workspace;
      base.workspace = {
        ...base.workspace,
        records,
        analysis: analyze(scan.units, records, grammar, record.language, nativeIssues),
      };
      base.revision = journal.revision;
    }
    return base.workspace;
  }

  async function exclusive<T>(id: string, kind: 'scan' | 'translate', task: () => Promise<T>) {
    const running = busy.get(id) ?? (kind === 'scan' && packing.has(id) ? 'pack' : undefined);
    if (running !== undefined) {
      throw new AppError('CONFLICT', 'Modpack is busy', { reason: 'busy', operation: running });
    }
    busy.set(id, kind);
    try {
      return await task();
    } finally {
      busy.delete(id);
    }
  }

  /**
   * Состояние строк по журналу; с `fill` — сначала подставить перевод игры и уже переведённые
   * тексты. Итог — в записи проекта.
   */
  async function refreshProgress(
    game: GameModule,
    record: ModpackRecord,
    scan: ScanFile,
    fill: boolean,
  ): Promise<ModpackRecord> {
    const journal = store.journal(game.folder, record.id);
    const grammar = game.translation?.grammar ?? null;
    let records = await journal.load();
    let analysis = analyze(scan.units, records, grammar, record.language);
    let transferred: number | null = null;
    if (fill) {
      const filled = prefill(scan.units, analysis, records, grammar, record.language);
      if (filled.records.length > 0) {
        await journal.append(filled.records);
        records = await journal.load();
        analysis = analyze(scan.units, records, grammar, record.language);
      }
      transferred = filled.transferred;
      log.info(`${game.descriptor.id}: modpack prefilled`, {
        id: record.id,
        strings: filled.records.length,
        transferred,
      });
    }
    const updated: ModpackRecord = {
      ...record,
      ...(transferred === null || record.scan === null
        ? {}
        : { scan: { ...record.scan, transferred } }),
      progress: analysis.progress,
      updatedAt: now().toISOString(),
    };
    await store.save(game.folder, updated);
    return updated;
  }

  function sourceOf(gameId: GameId): GameModpackSource {
    const source = games.get(gameId).modpacks;
    if (source === undefined) {
      throw new AppError('NOT_SUPPORTED', 'Game has no modpacks', { gameId });
    }
    return source;
  }

  async function readInstance(source: GameModpackSource, dir: string): Promise<ModpackInstance> {
    const instance = await source.readInstance(dir);
    if (!source.mo2GameNames.includes(instance.gameName)) {
      throw new AppError('NOT_SUPPORTED', 'MO2 instance manages another game', {
        reason: 'wrong-game',
        gameName: instance.gameName,
      });
    }
    return instance;
  }

  async function profiles(
    source: GameModpackSource,
    instance: ModpackInstance,
  ): Promise<ModpackProfileSummary[]> {
    const items = await Promise.all(
      instance.profiles.map(async (name): Promise<ModpackProfileSummary | null> => {
        try {
          const profile = await source.readProfile(instance, name);
          const paks = profile.mods.flatMap((mod) => mod.paks);
          return {
            name,
            active: name === instance.selectedProfile,
            mods: profile.enabledMods,
            paks: paks.length,
            bytes: paks.reduce((sum, pak) => sum + pak.size, 0),
          };
        } catch (error) {
          // Папка без modlist.txt — не профиль; остальное — в лог, профиль не показывается.
          if (!(isAppError(error) && error.details?.reason === 'no-modlist')) {
            log.warn('MO2 profile is not readable', { name, error });
          }
          return null;
        }
      }),
    );
    return items.filter((item): item is ModpackProfileSummary => item !== null);
  }

  async function describe(source: GameModpackSource, path: string): Promise<ModpackSource> {
    const empty = { path, version: null, gameName: null, profiles: [] };
    let instance: ModpackInstance;
    try {
      instance = await source.readInstance(path);
    } catch (error) {
      if (isAppError(error) && error.details?.reason === 'not-mo2') {
        return { ...empty, problem: 'missing' };
      }
      log.warn('MO2 instance is not readable', error);
      return { ...empty, problem: 'unreadable' };
    }
    const base = { path, version: instance.version, gameName: instance.gameName || null };
    if (!source.mo2GameNames.includes(instance.gameName)) {
      return { ...base, problem: 'wrong-game', profiles: [] };
    }
    return { ...base, problem: null, profiles: await profiles(source, instance) };
  }

  async function status(gameId: GameId): Promise<ModpackStatus> {
    const source = sourceOf(gameId);
    const path = settings.get().games[gameId].modpackSource;
    return { gameId, source: path === null ? null : await describe(source, path) };
  }

  /** Папка игры из интеграции, иначе та, что указана в MO2 (если она похожа на игру). */
  async function gamePathFor(game: GameModule, instance: ModpackInstance | null): Promise<string> {
    const configured = (await integration.status(game.descriptor.id)).gamePath;
    if (configured?.valid === true) return configured.path;
    if (
      instance !== null &&
      instance.gamePath !== null &&
      (await game.validateGamePath(instance.gamePath))
    ) {
      return instance.gamePath;
    }
    throw new AppError('GAME_PATH_MISSING', 'Game folder is not set', {
      gameId: game.descriptor.id,
    });
  }

  async function withTemp<T>(task: (dir: string) => Promise<T>): Promise<T> {
    await mkdir(paths.temp, { recursive: true });
    const dir = await mkdtemp(join(paths.temp, 'modpack-'));
    try {
      return await task(dir);
    } finally {
      await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch((error: unknown) => {
        log.warn('Temporary folder was not removed', { dir, error: String(error) });
      });
    }
  }

  async function runScan(
    game: GameModule,
    source: GameModpackSource,
    record: ModpackRecord,
    operation: ScanOptions,
  ): Promise<ModpackSummary> {
    const status = await integration.status(game.descriptor.id);
    if (!status.canOpen) {
      throw new AppError('TOOL_MISSING', 'Required tools are not installed', {
        gameId: game.descriptor.id,
      });
    }
    // Папка с паками — сама сборка; у MO2 — профиль экземпляра.
    const instance = record.kind === 'mo2' ? await readInstance(source, record.instance) : null;
    const profile =
      instance === null
        ? await source.readFolder(record.instance)
        : await source.readProfile(instance, record.profile);
    const gamePath = await gamePathFor(game, instance);
    const previous = await store.readScan(game.folder, record.id);
    const started = Date.now();
    const result = await withTemp((tempDir) =>
      source.scan(
        {
          profile,
          gamePath,
          language: record.language,
          own: { uuid: record.pack.uuid, folder: record.pack.folder },
          cacheDir: paths.forGame('cache', game.folder),
        },
        {
          tempDir,
          signal: operation.signal,
          progress: (phase, done, total) => operation.onProgress({ phase, done, total }),
          resolveTool: (toolId) => resolveGameTool(tools, game, toolId),
        },
      ),
    );
    const scannedAt = now().toISOString();
    if (cached?.id === record.id) cached = null;
    await store.writeScan(game.folder, record.id, {
      version: SCAN_FILE_VERSION,
      scannedAt,
      mods: result.mods,
      units: result.units,
      data: result.data,
    });
    const scanned: ModpackRecord = {
      ...record,
      updatedAt: scannedAt,
      scan: {
        ...result.summary,
        scannedAt,
        changes: previous === null ? null : compareScans(previous.units, result.units),
        continued: null,
        transferred: 0,
      },
    };
    if (previous !== null) {
      const revision = diffScans(previous, {
        version: SCAN_FILE_VERSION,
        scannedAt,
        mods: result.mods,
        units: result.units,
        data: null,
      });
      if (revision !== null) await store.writeRevision(game.folder, record.id, revision);
      if (revisionsCache?.id === record.id) revisionsCache = null;
    }
    // Паспорт перевода из сборки — до предзаполнения: перевод человека главнее подстановок.
    const continued = await continueFrom(game, scanned, result.units, result.passports);
    const updated = await refreshProgress(
      game,
      continued,
      {
        version: SCAN_FILE_VERSION,
        scannedAt,
        mods: result.mods,
        units: result.units,
        data: result.data,
      },
      true,
    );
    log.info(`${game.descriptor.id}: modpack scanned`, {
      id: record.id,
      paks: result.summary.paks,
      strings: result.summary.strings,
      errors: result.summary.errorCount,
      ms: Date.now() - started,
    });
    return summary(updated);
  }

  /**
   * Продолжить перевод по паспорту из сборки. Тот же UUID (свой пак, может быть собран другим
   * человеком) — берутся строки новее своих, номер сборки — больший. Другой UUID — только у
   * проекта, который ещё ничего не собирал: он принимает имя, папку и UUID того перевода, чтобы
   * обновление вышло тем же модом.
   */
  async function continueFrom(
    game: GameModule,
    record: ModpackRecord,
    units: readonly ModpackUnit[],
    found: readonly { mod: string; passport: ModpackPassport }[],
  ): Promise<ModpackRecord> {
    const candidates = found
      .map((item) => item.passport)
      .filter((passport) => passport.language === record.language)
      .sort((a, b) => b.pack.build - a.pack.build || b.createdAt.localeCompare(a.createdAt));
    const same = candidates.find((passport) => passport.pack.uuid === record.pack.uuid);
    const fresh = record.pack.build === 0 && record.lastPack === null;
    const passport = same ?? (fresh ? candidates[0] : undefined);
    if (passport === undefined || record.scan === null) return record;

    const journal = store.journal(game.folder, record.id);
    const local = await journal.load();
    const present = new Set(units.map((unit) => unit.key));
    const records: JournalInput[] = [];
    for (const [k, h, s, translation, o, engine, ts] of passport.entries) {
      if (!present.has(k) || translation.trim() === '') continue;
      const mine = local.get(k);
      if (mine !== undefined && (mine.ts >= ts || (mine.t === translation && mine.h === h))) {
        continue;
      }
      const e = passport.engines[engine];
      records.push({ k, h, s, t: translation, o, ts, ...(e === undefined ? {} : { e }) });
    }
    if (records.length > 0) await journal.append(records);
    const adopted = same === undefined;
    const pack = adopted
      ? { ...passport.pack, revision: passport.pack.revision }
      : {
          ...record.pack,
          build: Math.max(record.pack.build, passport.pack.build),
          revision: record.pack.revision ?? passport.pack.revision,
        };
    const updated: ModpackRecord = {
      ...record,
      pack,
      scan: {
        ...record.scan,
        continued: {
          name: passport.pack.name,
          version: modpackVersion(passport.pack.revision, passport.pack.build),
          author: passport.author,
          imported: records.length,
          adopted,
        },
      },
    };
    log.info(`${game.descriptor.id}: modpack translation continued`, {
      id: record.id,
      adopted,
      imported: records.length,
      build: passport.pack.build,
    });
    return updated;
  }

  /** Паспорт для пака: действующий перевод каждой строки сборки и под какой английский он. */
  function passportOf(
    record: ModpackRecord,
    workspace: Workspace,
    build: number,
    author: string,
  ): ModpackPassport {
    const engines: string[] = [];
    const engineIndex = new Map<string, number>();
    const entries: PassportEntry[] = [];
    for (const unit of workspace.scan.units) {
      const item = workspace.records.get(unit.key);
      if (item?.t == null || item.t.trim() === '') continue;
      let engine = -1;
      if (item.e !== undefined) {
        engine = engineIndex.get(item.e) ?? engines.length;
        if (engine === engines.length) {
          engines.push(item.e);
          engineIndex.set(item.e, engine);
        }
      }
      entries.push([unit.key, item.h, item.s, item.t, item.o, engine, item.ts]);
    }
    return {
      format: 'ultima-modpack-translation',
      version: 1,
      language: record.language,
      modpack: record.name,
      pack: {
        name: record.pack.name,
        folder: record.pack.folder,
        uuid: record.pack.uuid,
        build,
        revision: record.pack.revision,
      },
      author,
      createdAt: now().toISOString(),
      engines,
      entries,
    };
  }

  async function runTranslate(
    game: GameModule,
    record: ModpackRecord,
    operation: TranslateOptions,
  ): Promise<{ result: TranslationResult; project: ModpackSummary }> {
    const profile = game.translation;
    if (profile === undefined) {
      throw new AppError('NOT_SUPPORTED', 'This game has no auto-translation', {
        gameId: game.descriptor.id,
      });
    }
    const gameId = game.descriptor.id;
    const journal = store.journal(game.folder, record.id);
    const { scan, records, analysis } = await workspaceOf(game, record);
    const queue = queueOf(scan.units, analysis).filter((unit) =>
      inScope(scan, unit, operation.scope),
    );
    if (queue.length === 0) {
      const project = summary(await refreshProgress(game, record, scan, false));
      return {
        result: { status: 'done', translated: 0, failed: 0, stop: null, detail: null },
        project,
      };
    }
    const choice = operation.choice;
    const engine = await options.engines.resolve(choice);
    // Словарь игры (собирается при первом переводе) и память: сборка (правки человека и
    // переводы модов раньше машинного), другие проекты игры, тексты описаний игры.
    const glossary = await options.dictionary.glossaryFor(
      gameId,
      record.language,
      operation.signal,
    );
    const others = await options.projects.memory(gameId, record.language, null).catch(() => []);
    const official = (await options.dictionary.officialTexts(gameId, record.language)).map(
      ([text, translation]) => ({ text, translation, game: true }),
    );
    const memory = [...memoryOf(scan.units, analysis, records), ...others, ...official];

    const gate = createPauseGate();
    const started: ModpackJob = {
      jobId: operation.jobId,
      done: 0,
      total: queue.length,
      failed: 0,
      paused: false,
      startedAt: now().toISOString(),
      etaSec: null,
    };
    jobs.set(record.id, { job: started, gate });
    const release = options.keepAwake?.() ?? (() => undefined);
    log.info(`${gameId}: modpack translation started`, {
      id: record.id,
      engine: engine.id,
      queue: queue.length,
      memory: memory.length,
    });
    try {
      const result = await runModpackJob(
        {
          jobId: operation.jobId,
          engine,
          engineLabel: (choice.model ?? engine.id).slice(0, 200),
          profile,
          target: record.language,
          queue,
          glossary,
          memory,
          journal,
        },
        {
          signal: operation.signal,
          gate,
          log,
          onJob: (job) => {
            jobs.set(record.id, { job, gate });
            operation.onJob(job);
          },
        },
      );
      jobs.delete(record.id);
      // За время перевода пак могли собрать: номер сборки — из свежей записи.
      const latest = await store.get(game.folder, record.id);
      const project = summary(await refreshProgress(game, latest, scan, false));
      log.info(`${gameId}: modpack translation ${result.status}`, {
        id: record.id,
        translated: result.translated,
        failed: result.failed,
      });
      return { result, project };
    } finally {
      jobs.delete(record.id);
      release();
    }
  }

  /**
   * Сборка пака: проект занят на всё время (скан и вторая сборка — CONFLICT), номер сборки —
   * следующий за последним.
   */
  async function buildPak<T>(
    gameId: GameId,
    id: string,
    operation: { signal: AbortSignal },
    task: (input: { game: GameModule; record: ModpackRecord; build: number }) => Promise<T>,
  ): Promise<T> {
    sourceOf(gameId);
    const game = games.get(gameId);
    if (busy.get(id) === 'scan' || packing.has(id)) {
      throw new AppError('CONFLICT', 'Modpack is busy', {
        reason: 'busy',
        operation: busy.get(id) ?? 'pack',
      });
    }
    packing.add(id);
    try {
      const status = await integration.status(gameId);
      if (!status.canPack) {
        throw new AppError('TOOL_MISSING', 'Required tools are not installed', { gameId });
      }
      const record = await store.get(game.folder, id);
      throwIfAborted(operation.signal);
      return await task({ game, record, build: record.pack.build + 1 });
    } finally {
      packing.delete(id);
    }
  }

  async function packInTemp(
    game: GameModule,
    record: ModpackRecord,
    build: number,
    operation: Pick<PackOptions, 'signal' | 'onProgress'>,
    outputPath: string,
  ): Promise<ModpackPackReport> {
    const source = sourceOf(game.descriptor.id);
    const workspace = await workspaceOf(game, record);
    const gamePath = await gamePathFor(
      game,
      record.kind === 'mo2' ? await readInstance(source, record.instance) : null,
    );
    const author = settings.get().translation.author.trim() || 'ULTIMA';
    return withTemp((tempDir) =>
      source.pack(
        {
          scan: workspace.scan,
          resolve: resolverOf(workspace),
          pack: {
            name: record.pack.name,
            folder: record.pack.folder,
            uuid: record.pack.uuid,
            author,
            description: `Перевод сборки «${record.name}». Должен загружаться после всех модов сборки.`,
            build,
            revision: record.pack.revision,
          },
          passport: passportOf(record, workspace, build, author),
          gamePath,
          language: record.language,
          cacheDir: paths.forGame('cache', game.folder),
          outputPath,
        },
        {
          tempDir,
          signal: operation.signal,
          progress: (phase, done, total) => operation.onProgress({ phase, done, total }),
          resolveTool: (toolId) => resolveGameTool(tools, game, toolId),
        },
      ),
    );
  }

  /** Номер и итог сборки — в свежую запись: за время сборки её мог обновить перевод. */
  async function savePacked(
    game: GameModule,
    id: string,
    build: number,
    report: ModpackPackReport,
    installed: ModpackRecord['installed'],
  ): Promise<ModpackRecord> {
    const fresh = await store.get(game.folder, id);
    const updated: ModpackRecord = {
      ...fresh,
      pack: { ...fresh.pack, build },
      lastPack: {
        at: now().toISOString(),
        version: report.version,
        files: report.files,
        translated: report.translated,
        english: report.english,
      },
      installed: installed ?? fresh.installed,
    };
    await store.save(game.folder, updated);
    return updated;
  }

  return {
    status,
    async setSource(gameId, dir) {
      const source = sourceOf(gameId);
      const instance = await readInstance(source, dir);
      log.info(`${gameId}: MO2 instance selected`, { version: instance.version });
      await settings.update({ games: { [gameId]: { modpackSource: dir } } });
      return status(gameId);
    },
    async clearSource(gameId) {
      sourceOf(gameId);
      await settings.update({ games: { [gameId]: { modpackSource: null } } });
      return status(gameId);
    },
    async list(gameId) {
      sourceOf(gameId);
      return (await store.list(games.get(gameId).folder)).map(summary);
    },
    async create(gameId, profile, language) {
      const source = sourceOf(gameId);
      const game = games.get(gameId);
      const dir = settings.get().games[gameId].modpackSource;
      if (dir === null)
        throw new AppError('NOT_FOUND', 'MO2 folder is not set', { reason: 'no-source' });
      const instance = await readInstance(source, dir);
      if (!instance.profiles.includes(profile)) {
        throw new AppError('NOT_FOUND', 'Unknown MO2 profile', { reason: 'no-profile' });
      }
      const existing = (await store.list(game.folder)).find(
        (item) =>
          item.kind === 'mo2' &&
          sameDir(item.instance, dir) &&
          item.profile === profile &&
          item.language === language,
      );
      if (existing !== undefined) return summary(existing);
      const id = randomUUID();
      const uuid = randomUUID();
      const stamp = now().toISOString();
      const record: ModpackRecord = {
        schemaVersion: 1,
        id,
        gameId,
        kind: 'mo2',
        name: profile,
        instance: dir,
        profile,
        language,
        pack: { ...source.defaultPack(profile, language, uuid), uuid, build: 0, revision: null },
        createdAt: stamp,
        updatedAt: stamp,
        scan: null,
        progress: null,
        lastPack: null,
        installed: null,
      };
      await store.save(game.folder, record);
      log.info(`${gameId}: modpack project created`, { id, language });
      return summary(record);
    },
    async remove(gameId, id) {
      sourceOf(gameId);
      const game = games.get(gameId);
      const running = busy.get(id) ?? (packing.has(id) ? 'pack' : undefined);
      if (running !== undefined) {
        throw new AppError('CONFLICT', 'Modpack is busy', { reason: 'busy', operation: running });
      }
      await store.get(game.folder, id);
      if (cached?.id === id) cached = null;
      if (revisionsCache?.id === id) revisionsCache = null;
      await store.remove(game.folder, id);
      log.info(`${gameId}: modpack project removed`, { id });
    },
    async addFolder(gameId, dir, language) {
      const source = sourceOf(gameId);
      const game = games.get(gameId);
      const profile = await source.readFolder(dir);
      const existing = (await store.list(game.folder)).find(
        (item) =>
          item.kind === 'folder' && sameDir(item.instance, dir) && item.language === language,
      );
      if (existing !== undefined) return summary(existing);
      const name = folderName(dir);
      const id = randomUUID();
      const uuid = randomUUID();
      const stamp = now().toISOString();
      const record: ModpackRecord = {
        schemaVersion: 1,
        id,
        gameId,
        kind: 'folder',
        name,
        instance: dir,
        profile: '',
        language,
        pack: { ...source.defaultPack(name, language, uuid), uuid, build: 0, revision: null },
        createdAt: stamp,
        updatedAt: stamp,
        scan: null,
        progress: null,
        lastPack: null,
        installed: null,
      };
      await store.save(game.folder, record);
      log.info(`${gameId}: modpack folder added`, { id, language, paks: profile.mods.length });
      return summary(record);
    },
    async relocate(gameId, id, dir) {
      const source = sourceOf(gameId);
      const game = games.get(gameId);
      if (busy.has(id) || packing.has(id)) {
        throw new AppError('CONFLICT', 'Modpack is busy', {
          reason: 'busy',
          operation: busy.get(id) ?? 'pack',
        });
      }
      const record = await store.get(game.folder, id);
      if (record.kind !== 'folder') {
        throw new AppError('NOT_SUPPORTED', 'Only a folder of paks can be moved', {
          reason: 'mo2-source',
        });
      }
      await source.readFolder(dir);
      const updated: ModpackRecord = { ...record, instance: dir, updatedAt: now().toISOString() };
      await store.save(game.folder, updated);
      log.info(`${gameId}: modpack folder moved`, { id });
      return summary(updated);
    },
    async scan(gameId, id, operation) {
      const source = sourceOf(gameId);
      const game = games.get(gameId);
      return exclusive(id, 'scan', async () =>
        runScan(game, source, await store.get(game.folder, id), operation),
      );
    },
    async translate(gameId, id, operation) {
      sourceOf(gameId);
      const game = games.get(gameId);
      return exclusive(id, 'translate', async () =>
        runTranslate(game, await store.get(game.folder, id), operation),
      );
    },
    async mods(gameId, id) {
      sourceOf(gameId);
      const game = games.get(gameId);
      return modsOf(await workspaceOf(game, await store.get(game.folder, id)));
    },
    async rows(gameId, id, query) {
      sourceOf(gameId);
      const game = games.get(gameId);
      return rowsOf(await workspaceOf(game, await store.get(game.folder, id)), query);
    },
    async revisions(gameId, id) {
      sourceOf(gameId);
      const game = games.get(gameId);
      return (await revisionsOf(game, id)).map(summaryOfRevision);
    },
    async changes(gameId, id, { revision, ...query }) {
      sourceOf(gameId);
      const game = games.get(gameId);
      const workspace = await workspaceOf(game, await store.get(game.folder, id));
      const file = (await revisionsOf(game, id)).find((item) => item.id === revision);
      if (file === undefined) {
        throw new AppError('NOT_FOUND', 'Modpack revision not found', { reason: 'no-revision' });
      }
      return changesPage(file, workspace, query);
    },
    async decide(gameId, id, decision, target) {
      sourceOf(gameId);
      const game = games.get(gameId);
      if (busy.get(id) === 'scan') {
        throw new AppError('CONFLICT', 'Modpack is busy', { reason: 'busy', operation: 'scan' });
      }
      const record = await store.get(game.folder, id);
      const workspace = await workspaceOf(game, record);
      let indices: number[];
      if ('keys' in target) {
        workspace.indexByKey ??= new Map(
          workspace.scan.units.map((unit, index) => [unit.key, index]),
        );
        const byKey = workspace.indexByKey;
        indices = target.keys
          .map((key) => byKey.get(key))
          .filter((index): index is number => index !== undefined);
      } else {
        indices = selectionOf(workspace, target);
      }
      const records = decisionRecords(
        workspace,
        decision,
        indices,
        game.translation?.grammar ?? null,
      );
      if (records.length > 0) await store.journal(game.folder, id).append(records);
      log.info(`${gameId}: modpack decision`, { id, decision, strings: records.length });
      const updated = await refreshProgress(game, record, workspace.scan, false);
      return { changed: records.length, project: summary(updated) };
    },
    async edit(gameId, id, key, text) {
      sourceOf(gameId);
      const game = games.get(gameId);
      if (busy.get(id) === 'scan') {
        throw new AppError('CONFLICT', 'Modpack is busy', { reason: 'busy', operation: 'scan' });
      }
      const record = await store.get(game.folder, id);
      const workspace = await workspaceOf(game, record);
      const index = indexOfKey(workspace, key);
      const unit = index === undefined ? undefined : workspace.scan.units[index];
      if (index === undefined || unit === undefined) {
        throw new AppError('NOT_FOUND', 'String is not in the modpack', { reason: 'no-key' });
      }
      const value = text.replace(/\r\n?/g, '\n');
      if (value === (rowOf(workspace, index).translation ?? '')) {
        return { row: rowOf(workspace, index), project: summary(record) };
      }
      // Пустое поле — строка снова в очереди: перевод мода и подстановки её не заполняют.
      await store.journal(game.folder, id).append([
        {
          k: unit.key,
          h: unit.hash,
          s: unit.text,
          t: value.trim() === '' ? null : value,
          o: 'manual',
        },
      ]);
      const updated = await refreshProgress(game, record, workspace.scan, false);
      return { row: rowOf(await workspaceOf(game, updated), index), project: summary(updated) };
    },
    async configure(gameId, id, settings) {
      const source = sourceOf(gameId);
      const game = games.get(gameId);
      if (busy.get(id) === 'scan' || packing.has(id)) {
        throw new AppError('CONFLICT', 'Modpack is busy', {
          reason: 'busy',
          operation: busy.get(id) ?? 'pack',
        });
      }
      const record = await store.get(game.folder, id);
      const name = settings.name.trim();
      const updated: ModpackRecord = {
        ...record,
        pack: {
          ...record.pack,
          name,
          folder: source.folderOf(name, record.pack.uuid),
          revision: settings.revision,
        },
        updatedAt: now().toISOString(),
      };
      await store.save(game.folder, updated);
      return summary(updated);
    },
    async pack(gameId, id, operation) {
      return buildPak(gameId, id, operation, async ({ game, record, build }) => {
        const report = await packInTemp(game, record, build, operation, operation.outputPath);
        const updated = await savePacked(game, id, build, report, null);
        log.info(`${gameId}: modpack packed`, { id, ...report, outputPath: undefined });
        return { report, project: summary(updated) };
      });
    },
    async install(gameId, id, operation) {
      const source = sourceOf(gameId);
      return buildPak(gameId, id, operation, async ({ game, record, build }) => {
        if (record.kind !== 'mo2') {
          throw new AppError('NOT_SUPPORTED', 'The modpack is not from MO2', {
            reason: 'folder-source',
          });
        }
        const instance = await readInstance(source, record.instance);
        // Пока MO2 или игра запущены, ставить некуда: сразу, до сборки пака.
        await source.assertCanInstall(isRunning);
        if (!instance.profiles.includes(record.profile)) {
          throw new AppError('NOT_FOUND', 'Unknown MO2 profile', { reason: 'no-profile' });
        }
        const mod = sanitizeFileName(record.pack.name, record.pack.folder);
        return withTemp(async (tempDir) => {
          const zipPath = join(tempDir, 'pack.zip');
          const report = await packInTemp(game, record, build, operation, zipPath);
          const installed = await source.install(
            {
              instance,
              profile: record.profile,
              zipPath,
              pakName: report.pakName,
              mod,
              version: report.version,
              // Прежнее имя этого же мода (пак переименовали) — тоже выключить.
              previous: [
                ...(record.scan?.previous ?? []),
                ...(record.installed === null ? [] : [record.installed.mod]),
              ],
            },
            {
              tempDir,
              signal: operation.signal,
              progress: (phase, done, total) => operation.onProgress({ phase, done, total }),
              resolveTool: (toolId) => resolveGameTool(tools, game, toolId),
              backupsDir: join(paths.forGame('backups', game.folder), 'modpacks', record.id),
              isRunning,
              now,
            },
          );
          const updated = await savePacked(game, id, build, report, {
            at: now().toISOString(),
            version: report.version,
            mod,
          });
          log.info(`${gameId}: modpack installed to MO2`, {
            id,
            version: report.version,
            files: report.files,
            order: installed.order,
            disabled: installed.disabled,
          });
          return { report, install: installed, project: summary(updated) };
        });
      });
    },
    pause(id) {
      jobs.get(id)?.gate.pause();
    },
    resume(id) {
      jobs.get(id)?.gate.resume();
    },
  };
}
