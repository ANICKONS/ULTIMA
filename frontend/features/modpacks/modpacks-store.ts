// Перевод сборок по каждой игре: выбранный экземпляр Mod Organizer 2, сводка профилей,
// проекты, идущие сканы, сборки пака и авто-перевод. Один стор на раздел «Перевод сборок» и панель
// интеграции; скан и перевод живут в main: уход со страницы игры их не теряет, ход перевода
// приходит событием `modpacks:progress`.
import { useEffect } from 'react';
import type { GameId } from '@shared/games';
import type { EngineChoice } from '@shared/engine-choice';
import type {
  ModpackDecision,
  ModpackInstall,
  ModpackPackReport,
  ModpackPackSettings,
  ModpackQueue,
  ModpackRedo,
  ModpackScope,
  ModpackStatus,
  ModpackSummary,
  ModpackTarget,
} from '@shared/modpacks';
import type { TranslationResult } from '@shared/translation';
import { call, subscribe } from '../../platform/ipc';
import { createStore, useStore } from '../../shared/store';

export interface ScanProgress {
  opId: string;
  phase: string | null;
  done: number;
  total: number;
}

export interface PackProgress extends ScanProgress {
  kind: 'pack' | 'install';
}

/**
 * Авто-перевод запущен из этого окна: с нажатия «Начать» до конца задачи. Пока main готовит
 * задачу (словарь, память, загрузка модели) и прогресса ещё нет, кнопка уже показывает
 * подготовку; `jobId` — чтобы её можно было остановить и в это время.
 */
export interface TranslateStart {
  jobId: string;
  mode: 'translate' | 'redo' | 'repair';
}

export interface ModpacksEntry {
  status: ModpackStatus | null;
  projects: readonly ModpackSummary[] | null;
  error: unknown;
  /** Идёт выбор или сброс папки. */
  busy: boolean;
  /** Идущие сканы: по имени профиля MO2, у папки с паками — `scanKeyOf`. */
  scans: Readonly<Record<string, ScanProgress>>;
  /** Идущие сборки пака и установки в MO2 по проекту. */
  packs: Readonly<Record<string, PackProgress>>;
  /** Запущенный отсюда авто-перевод по проекту (`TranslateStart`). */
  starts: Readonly<Record<string, TranslateStart>>;
}

const EMPTY: ModpacksEntry = {
  status: null,
  projects: null,
  error: null,
  busy: false,
  scans: {},
  packs: {},
  starts: {},
};
const store = createStore<Partial<Record<GameId, ModpacksEntry>>>({});
const sequence = new Map<GameId, number>();
const progressListeners = new Map<string, (progress: ScanProgress) => void>();
let subscribed = false;

function patch(gameId: GameId, update: (entry: ModpacksEntry) => Partial<ModpacksEntry>): void {
  store.set((state) => {
    const entry = state[gameId] ?? EMPTY;
    return { ...state, [gameId]: { ...entry, ...update(entry) } };
  });
}

function ensureEvents(): void {
  if (subscribed) return;
  subscribed = true;
  subscribe('op:progress', (event) => progressListeners.get(event.opId)?.(event));
  subscribe('modpacks:progress', ({ gameId, modpackId, job }) => {
    patch(gameId, (entry) => ({
      projects:
        entry.projects?.map((item) => (item.id === modpackId ? { ...item, job } : item)) ?? null,
    }));
  });
}

function track(opId: string, update: (progress: ScanProgress) => void): () => void {
  ensureEvents();
  progressListeners.set(opId, update);
  return () => progressListeners.delete(opId);
}

/** Ответ записывается, только если он от самого нового запроса этой игры. */
async function run(
  gameId: GameId,
  action: boolean,
  request: () => Promise<ModpackStatus>,
): Promise<ModpackStatus> {
  ensureEvents();
  const id = (sequence.get(gameId) ?? 0) + 1;
  sequence.set(gameId, id);
  patch(gameId, () => (action ? { busy: true } : { error: null }));
  try {
    const [status, projects] = await Promise.all([request(), call('modpacks:list', { gameId })]);
    if (sequence.get(gameId) === id) patch(gameId, () => ({ status, projects, error: null }));
    return status;
  } catch (error) {
    if (!action && sequence.get(gameId) === id) patch(gameId, () => ({ error }));
    throw error;
  } finally {
    if (action) patch(gameId, () => ({ busy: false }));
  }
}

function setScan(gameId: GameId, profile: string, value: ScanProgress | undefined): void {
  patch(gameId, (entry) => {
    const scans = { ...entry.scans };
    if (value === undefined) delete scans[profile];
    else scans[profile] = value;
    return { scans };
  });
}

function setPack(gameId: GameId, modpackId: string, value: PackProgress | undefined): void {
  patch(gameId, (entry) => {
    const packs = { ...entry.packs };
    if (value === undefined) delete packs[modpackId];
    else packs[modpackId] = value;
    return { packs };
  });
}

async function building<T>(
  gameId: GameId,
  modpackId: string,
  kind: PackProgress['kind'],
  run: (opId: string) => Promise<T>,
): Promise<T> {
  const opId = crypto.randomUUID();
  setPack(gameId, modpackId, { opId, kind, phase: null, done: 0, total: 0 });
  const stop = track(opId, (progress) => setPack(gameId, modpackId, { ...progress, kind }));
  try {
    return await run(opId);
  } finally {
    stop();
    setPack(gameId, modpackId, undefined);
  }
}

function storeProject(gameId: GameId, project: ModpackSummary): void {
  patch(gameId, (entry) => ({
    projects: [project, ...(entry.projects ?? []).filter((item) => item.id !== project.id)],
  }));
}

/** Ключ идущего скана проекта в `scans`. */
export const scanKeyOf = (project: Pick<ModpackSummary, 'kind' | 'id' | 'profile'>): string =>
  project.kind === 'folder' ? `folder:${project.id}` : project.profile;

async function scanning(
  gameId: GameId,
  key: string,
  run: (opId: string) => Promise<ModpackSummary>,
): Promise<ModpackSummary> {
  const opId = crypto.randomUUID();
  setScan(gameId, key, { opId, phase: null, done: 0, total: 0 });
  const stop = track(opId, (progress) => setScan(gameId, key, progress));
  try {
    return await run(opId);
  } finally {
    stop();
    setScan(gameId, key, undefined);
  }
}

export const modpacks = {
  refresh: (gameId: GameId) => run(gameId, false, () => call('modpacks:status', { gameId })),
  pickSource: (gameId: GameId) => run(gameId, true, () => call('modpacks:pickSource', { gameId })),
  clearSource: (gameId: GameId) =>
    run(gameId, true, () => call('modpacks:clearSource', { gameId })),
  /** Проект профиля (создаётся при первом скане) и скан с прогрессом. */
  scan: (gameId: GameId, profile: string, language: string): Promise<ModpackSummary> =>
    scanning(gameId, profile, async (opId) => {
      const project = await call('modpacks:create', { gameId, profile, language });
      storeProject(gameId, project);
      const scanned = await call('modpacks:scan', { gameId, modpackId: project.id, opId });
      storeProject(gameId, scanned);
      return scanned;
    }),
  /** Повторный скан готового проекта (папка с паками или профиль MO2). */
  rescan: (gameId: GameId, project: ModpackSummary): Promise<ModpackSummary> =>
    project.kind === 'mo2'
      ? modpacks.scan(gameId, project.profile, project.language)
      : scanning(gameId, scanKeyOf(project), async (opId) => {
          const scanned = await call('modpacks:scan', { gameId, modpackId: project.id, opId });
          storeProject(gameId, scanned);
          return scanned;
        }),
  /** Папка с паками: main спросит папку; проект — сразу в списке, скан — следом. */
  async addFolder(gameId: GameId, language: string): Promise<ModpackSummary> {
    ensureEvents();
    const project = await call('modpacks:addFolder', { gameId, language });
    storeProject(gameId, project);
    return modpacks.rescan(gameId, project);
  },
  async relocate(gameId: GameId, modpackId: string): Promise<ModpackSummary> {
    const project = await call('modpacks:relocate', { gameId, modpackId });
    storeProject(gameId, project);
    return modpacks.rescan(gameId, project);
  },
  /**
   * Авто-перевод сборки в main; итог — когда задача закончится (или её остановят). С `redo` —
   * заново черновики ИИ этих строк вместо очереди.
   */
  async translate(
    gameId: GameId,
    modpackId: string,
    choice: EngineChoice,
    scope: ModpackScope,
    redo?: ModpackRedo,
    repair?: ModpackRedo,
    /** Строки меню без кода перевода тоже: без этого авто-перевод их пропускает. */
    noHandle = false,
    /** Вкладка «Нужен перевод»: только строки её уточнения и поиска. */
    queue?: ModpackQueue,
  ): Promise<TranslationResult> {
    ensureEvents();
    const jobId = crypto.randomUUID();
    // Кнопка — сразу в «подготовке»: прогресс придёт, когда main соберёт задачу.
    const mode = repair !== undefined ? 'repair' : redo !== undefined ? 'redo' : 'translate';
    patch(gameId, (entry) => ({ starts: { ...entry.starts, [modpackId]: { jobId, mode } } }));
    try {
      const { result, project } = await call('modpacks:translate', {
        gameId,
        modpackId,
        jobId,
        engine: choice.engine,
        ...(choice.model === undefined ? {} : { model: choice.model }),
        ...(choice.provider === undefined ? {} : { provider: choice.provider }),
        scope,
        ...(noHandle ? { noHandle } : {}),
        ...(queue === undefined ? {} : { queue }),
        ...(redo === undefined ? {} : { redo }),
        ...(repair === undefined ? {} : { repair }),
      });
      storeProject(gameId, project);
      return result;
    } finally {
      patch(gameId, (entry) => {
        const starts = { ...entry.starts };
        if (starts[modpackId]?.jobId === jobId) delete starts[modpackId];
        return { starts };
      });
    }
  },
  /** Решение по сверке; сводка проекта обновляется сразу. `batch` — для «Вернуть». */
  async decide(
    gameId: GameId,
    modpackId: string,
    decision: ModpackDecision,
    target: ModpackTarget,
  ): Promise<{ changed: number; drafts: number; batch: number | null }> {
    const { changed, drafts, batch, project } = await call('modpacks:decide', {
      gameId,
      modpackId,
      decision,
      target,
    });
    storeProject(gameId, project);
    return { changed, drafts, batch };
  },
  /** Удалить проект сборки: из списка — сразу после ответа main. */
  async remove(gameId: GameId, modpackId: string): Promise<void> {
    await call('modpacks:remove', { gameId, modpackId });
    patch(gameId, (entry) => ({
      projects: entry.projects?.filter((item) => item.id !== modpackId) ?? null,
    }));
  },
  /** Сводка проекта пришла не из этого стора (правка строки на экране сборки). */
  applyProject: (gameId: GameId, project: ModpackSummary) => storeProject(gameId, project),
  /** Имя пака и ревизия сборки; сводка проекта обновляется сразу. */
  async configure(gameId: GameId, modpackId: string, settings: ModpackPackSettings): Promise<void> {
    storeProject(gameId, await call('modpacks:configure', { gameId, modpackId, settings }));
  },
  /** Собрать пак перевода сборки (main спросит, куда сохранить); прогресс — в `packs`. */
  pack: (gameId: GameId, modpackId: string): Promise<ModpackPackReport> =>
    building(gameId, modpackId, 'pack', async (opId) => {
      const { report, project } = await call('modpacks:pack', { gameId, modpackId, opId });
      storeProject(gameId, project);
      return report;
    }),
  /** Собрать пак и поставить модом в MO2; прогресс — в `packs`. */
  install: (
    gameId: GameId,
    modpackId: string,
  ): Promise<{ report: ModpackPackReport; install: ModpackInstall }> =>
    building(gameId, modpackId, 'install', async (opId) => {
      const { report, install, project } = await call('modpacks:install', {
        gameId,
        modpackId,
        opId,
      });
      storeProject(gameId, project);
      return { report, install };
    }),
  async cancelPack(gameId: GameId, modpackId: string): Promise<void> {
    const opId = store.get()[gameId]?.packs[modpackId]?.opId;
    if (opId !== undefined) await call('op:cancel', { opId });
  },
  revealOutput: (path: string) => call('modpacks:revealOutput', { path }),
  pause: (gameId: GameId, modpackId: string) => call('modpacks:pause', { gameId, modpackId }),
  resume: (gameId: GameId, modpackId: string) => call('modpacks:resume', { gameId, modpackId }),
  async stop(gameId: GameId, modpackId: string): Promise<void> {
    const entry = store.get()[gameId];
    // Пока задача готовится, прогресса нет — останавливается по номеру запуска.
    const jobId =
      entry?.projects?.find((item) => item.id === modpackId)?.job?.jobId ??
      entry?.starts[modpackId]?.jobId;
    if (jobId !== undefined) await call('op:cancel', { opId: jobId });
  },
  async cancelScan(gameId: GameId, key: string): Promise<void> {
    const opId = store.get()[gameId]?.scans[key]?.opId;
    if (opId !== undefined) await call('op:cancel', { opId });
  },
};

/** Имя профиля открытого экрана сборки — для крошек заголовка. */
export function useModpackTitle(
  route: { gameId: GameId; modpackId: string } | null,
): string | null {
  return useStore(store, (state) =>
    route === null
      ? null
      : (state[route.gameId]?.projects?.find((item) => item.id === route.modpackId)?.name ?? null),
  );
}

/** Состояние сборок игры вне React (уроки); `null` — ещё не загружено. */
export function modpacksStatusOf(gameId: GameId): ModpackStatus | null {
  return store.get()[gameId]?.status ?? null;
}

/** Сборки игры; первый вызов загружает статус и проекты. */
export function useModpacks(gameId: GameId): ModpacksEntry {
  const entry = useStore(store, (state) => state[gameId] ?? EMPTY);
  useEffect(() => {
    if (store.get()[gameId]?.status == null) void modpacks.refresh(gameId).catch(() => undefined);
  }, [gameId]);
  return entry;
}
