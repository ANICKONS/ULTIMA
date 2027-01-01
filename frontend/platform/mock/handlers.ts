import { LOCAL_MODELS, type AiStatus } from '@shared/ai';
import { GUEST_STATUS, type AccountStatus } from '@shared/account';
import {
  CLOUD_PROVIDERS,
  cloudProvider,
  type CloudProviderId,
  type CloudStatus,
} from '@shared/cloud';
import type { DictionaryEntry, DictionaryStatus, TermKind, UserTerm } from '@shared/dictionary';
import type { AppErrorPayload, ErrorCode } from '@shared/errors';
import type { ComponentStatus, GameId, IntegrationStatus, ToolStatus } from '@shared/games';
import type { CommandChannel, EventChannel } from '@shared/ipc/channels';
import type { CommandOutput, EventPayload, ParsedCommandInput } from '@shared/ipc/contract';
import {
  DEFAULT_SETTINGS,
  EULA_VERSION,
  mergeSettings,
  SettingsSchema,
  upgradeSettings,
  type Settings,
} from '@shared/settings';
import { countTranslated, isTechnical, type ProjectSummary } from '@shared/projects';
import type { UpdateStatus } from '@shared/updates';
import {
  MODPACK_FIX_ENGINE,
  type ModpackRow,
  type ModpackStatus,
  type ModpackSummary,
} from '@shared/modpacks';
import {
  BIG_PROJECT,
  MOCK_GAMES,
  MOCK_MO2_PATH,
  MOCK_MO2_PROFILES,
  MOCK_MO2_SCAN,
  MOCK_PROJECTS,
  SAMPLE_MOD_STRINGS,
  createMockDocument,
  initialTools,
  mockMenuRequests,
  type MockDocument,
} from './fixtures';
import {
  createMockModpack,
  mockPackReport,
  inMockScope,
  decideMockRows,
  mockRepairable,
  mockChanges,
  mockSelection,
  mockModpackMenuRequests,
  mockMods,
  mockProgress,
  mockRows,
  reviseMockModpack,
  translateMockRow,
  type MockModpack,
  type MockRevision,
} from './modpack-mock';

export class MockError extends Error {
  readonly payload: AppErrorPayload;
  constructor(code: ErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.payload = { code, message, ...(details === undefined ? {} : { details }) };
  }
}

type Handlers = {
  [C in CommandChannel]: (
    input: ParsedCommandInput<C>,
  ) => Promise<CommandOutput<C>> | CommandOutput<C>;
};

interface MockDeps {
  emit<E extends EventChannel>(event: E, payload: EventPayload<E>): void;
}

const STORAGE_KEY = 'ultima:mock:v1';

/** Несколько официальных терминов BG3 (как их соберёт словарь из файлов игры). */
const MOCK_OFFICIAL_TERMS: { source: string; target: string; kinds: TermKind[] }[] = [
  { source: 'Fount of Moonlight', target: 'Источник лунного света', kinds: ['spell'] },
  { source: 'Moonlight Blade', target: 'Лунный клинок', kinds: ['spell'] },
  { source: 'Blinded', target: 'Слепота', kinds: ['status'] },
  { source: 'Resistance', target: 'Устойчивость', kinds: ['status'] },
  { source: 'Radiant', target: 'Излучение', kinds: ['passive'] },
  { source: 'Long Rest', target: 'Долгий отдых', kinds: ['resource'] },
  { source: 'Bonus Action', target: 'Бонусное действие', kinds: ['resource'] },
  { source: 'Reaction', target: 'Ответное действие', kinds: ['resource'] },
  { source: 'Rage', target: 'Ярость', kinds: ['status'] },
  { source: 'Reckless Attack', target: 'Безрассудная атака', kinds: ['spell'] },
  { source: 'Barbarian', target: 'Варвар', kinds: ['class'] },
  { source: 'Druid', target: 'Друид', kinds: ['class'] },
];

interface MockState {
  settings: Settings;
  tools: Record<GameId, ToolStatus[]>;
}

function loadState(): MockState {
  const flag = new URLSearchParams(window.location.search).get('mock');
  if (flag === 'reset') localStorage.removeItem(STORAGE_KEY);
  const ready = flag === 'ready' || flag === 'empty' || flag === 'big';
  const fresh: MockState = {
    settings:
      flag === 'fresh' || flag === 'reset'
        ? DEFAULT_SETTINGS
        : SettingsSchema.parse({
            onboarding: {
              eulaAcceptedVersion: EULA_VERSION,
              welcomeCompleted: true,
              lastGameId: 'bg3',
            },
            games: {
              bg3: {
                // `?dict=nogame` — папка игры не указана: словарь не собрать.
                gamePath:
                  new URLSearchParams(window.location.search).get('dict') === 'nogame'
                    ? null
                    : 'D:\\SteamLibrary\\steamapps\\common\\Baldurs Gate 3',
                gamePathSource: 'auto',
                // `?mo2=none` — папка MO2 не выбрана.
                modpackSource:
                  new URLSearchParams(window.location.search).get('mo2') === 'none'
                    ? null
                    : MOCK_MO2_PATH,
              },
            },
          }),
    // `?dotnet=missing` — .NET 8 не установлен (кнопка «Установить» через winget).
    tools: (() => {
      const tools = initialTools(ready);
      if (new URLSearchParams(window.location.search).get('dotnet') === 'missing') {
        tools.bg3 = tools.bg3.map((item) =>
          item.id === 'dotnet8' ? { ...item, state: 'missing', installedVersion: null } : item,
        );
      }
      return tools;
    })(),
  };
  if (flag !== null) return fresh;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return fresh;
    const parsed = JSON.parse(raw) as Partial<MockState>;
    return {
      settings: SettingsSchema.parse(upgradeSettings(parsed.settings ?? fresh.settings)),
      tools: parsed.tools ?? fresh.tools,
    };
  } catch {
    return fresh;
  }
}

export function createHandlers(deps: MockDeps): Handlers {
  const state = loadState();
  const noProjects = new URLSearchParams(window.location.search).get('mock') === 'empty';
  const save = (): void => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  };
  const operations = new Map<string, AbortController>();
  /** Пауза задач авто-перевода по jobId. */
  const translationGates = new Map<string, { paused: boolean }>();
  // Локальный ИИ: `?ai=missing` — Ollama нет, `?ai=stopped` — не запущена, `?ai=empty` — нет моделей.
  const aiFlag = new URLSearchParams(window.location.search).get('ai');
  // Скачанные модели; у остановленной Ollama список не виден, пока её не запустят.
  const aiModels =
    aiFlag === 'empty' || aiFlag === 'missing'
      ? []
      : [{ name: 'hf.co/tencent/Hy-MT3-7B-GGUF:Q8_0', sizeBytes: 8_725_749_398 }];
  const ai: AiStatus = {
    server: aiFlag === 'missing' ? 'missing' : aiFlag === 'stopped' ? 'stopped' : 'running',
    version: aiFlag === 'missing' || aiFlag === 'stopped' ? null : '0.40.22',
    managed: false,
    // `?ai=foreign` — Ollama поставил пользователь: удалить её из ULTIMA нельзя.
    removable: aiFlag !== 'missing' && aiFlag !== 'foreign',
    gpu: { name: 'NVIDIA GeForce RTX 5070 Ti', vramBytes: 17_094_934_528 },
    installed: aiFlag === 'stopped' ? [] : aiModels,
  };
  const aiSnapshot = (): AiStatus => structuredClone(ai);
  // Словарь: `?dict=missing` — ещё не собран, `?dict=nogame` — нет папки игры.
  const dictFlag = new URLSearchParams(window.location.search).get('dict');
  const dict = {
    built: dictFlag !== 'missing' && dictFlag !== 'nogame',
    /** Словарь пришёл из файла (импорт), а не собран из игры. */
    imported: false,
    builtAt: '2026-12-12T10:00:00.000Z',
    user: [] as UserTerm[],
  };
  // Без папки игры словарь не собрать (как в backend); указали папку — можно.
  const noGame = () => state.settings.games.bg3.gamePath === null;
  const dictStatus = (language: string): DictionaryStatus => ({
    language,
    supported: language === 'ru',
    official: {
      state:
        language !== 'ru'
          ? 'unavailable'
          : dict.built
            ? 'ready'
            : noGame()
              ? 'unavailable'
              : 'missing',
      reason: noGame() ? 'no-game' : null,
      imported: dict.imported,
      builtAt: dict.built ? dict.builtAt : null,
      names: dict.built ? MOCK_OFFICIAL_TERMS.length : 0,
      tags: dict.built ? 2 : 0,
      texts: dict.built ? 3 : 0,
    },
    user: dict.user.length,
  });
  // Аккаунт: `?account=member` — участник, `?account=author` — участник с ролью автора сборок,
  // `?account=dev` — разработчик, `?account=offline` — участник без связи с Discord; без флага —
  // гость.
  const mockAccount = (
    tier: 'participant' | 'developer',
    offline = false,
    modpacks = tier === 'developer',
  ): AccountStatus => ({
    tier,
    modpacks,
    user: { id: '123456789012345678', name: 'Anickon', username: 'anickon', avatar: null },
    verifiedAt: new Date(Date.now() - (offline ? 3 * 86_400_000 : 120_000)).toISOString(),
    offline,
    pending: false,
    signInVia: null,
  });
  const accountFlag = new URLSearchParams(window.location.search).get('account');
  // Вход: `?signin=browser` — приложения Discord нет, `?signin=slow` — подтверждение не приходит.
  const signInFlag = new URLSearchParams(window.location.search).get('signin');
  let accountState: AccountStatus =
    accountFlag === 'member'
      ? mockAccount('participant')
      : accountFlag === 'author'
        ? mockAccount('participant', false, true)
        : accountFlag === 'dev'
          ? mockAccount('developer')
          : accountFlag === 'offline'
            ? mockAccount('participant', true)
            : GUEST_STATUS;
  // Обновления: `?update=available` — есть 2.0.1, `?update=ready` — уже скачано, `?update=latest` —
  // последняя версия, `?update=offline` — нет связи с GitHub, `?update=dev` — разработка,
  // `?update=auto` — через 1,5 с находит 2.0.1 и скачивает в фоне (капсула в заголовке).
  const updateFlag = new URLSearchParams(window.location.search).get('update');
  const MOCK_NOTES =
    'Обновления прямо из программы.\n• Вход через приложение Discord\n• Удаление Ollama из настроек\n• Локальное имя автора';
  let updateState: UpdateStatus = {
    state:
      updateFlag === 'dev'
        ? 'unsupported'
        : updateFlag === 'ready'
          ? 'ready'
          : updateFlag === 'available'
            ? 'available'
            : 'idle',
    current: '2.0.0',
    version: updateFlag === 'ready' || updateFlag === 'available' ? '2.0.1' : null,
    notes: updateFlag === 'ready' || updateFlag === 'available' ? MOCK_NOTES : null,
    progress: null,
    checkedAt: null,
    error: null,
  };
  const setUpdate = (patch: Partial<UpdateStatus>): UpdateStatus => {
    updateState = { ...updateState, ...patch };
    deps.emit('updates:changed', updateState);
    return updateState;
  };
  const mockUpdateCheck = async (): Promise<UpdateStatus> => {
    if (updateState.state === 'unsupported' || updateState.state === 'ready') return updateState;
    setUpdate({ state: 'checking', error: null });
    await new Promise((resolve) => setTimeout(resolve, 900));
    const checkedAt = new Date().toISOString();
    if (updateFlag === 'offline') return setUpdate({ state: 'error', error: 'network' });
    if (updateFlag === 'latest') return setUpdate({ state: 'latest', checkedAt });
    return setUpdate({ state: 'available', version: '2.0.1', notes: MOCK_NOTES, checkedAt });
  };
  const mockUpdateDownload = async (stepMs: number): Promise<UpdateStatus> => {
    if (updateState.state !== 'available') return updateState;
    const total = 118_000_000;
    for (let step = 0; step <= 20; step += 1) {
      setUpdate({ state: 'downloading', progress: { done: (total * step) / 20, total } });
      await new Promise((resolve) => setTimeout(resolve, stepMs));
    }
    return setUpdate({ state: 'ready', progress: null });
  };
  if (updateFlag === 'auto') {
    setTimeout(() => void mockUpdateCheck().then(() => mockUpdateDownload(400)), 1500);
  }
  // Облачные модели: `?cloud=key` — у OpenAI уже есть ключ. Сами ключи заглушка не хранит.
  const cloudKeys = new Map<CloudProviderId, string>(
    new URLSearchParams(window.location.search).get('cloud') === 'key' ? [['openai', '9f3a']] : [],
  );
  const cloudSnapshot = (): CloudStatus => ({
    encryption: true,
    providers: CLOUD_PROVIDERS.map((provider) => ({
      id: provider.id,
      hasKey: cloudKeys.has(provider.id),
      hint: cloudKeys.get(provider.id) ?? null,
    })),
  });
  const startMockAi = () =>
    Object.assign(ai, {
      server: 'running',
      version: '0.40.22',
      managed: true,
      installed: aiModels,
    });
  const projects: ProjectSummary[] = noProjects ? [] : MOCK_PROJECTS.map((item) => ({ ...item }));
  // `?mock=big` — проект на 10 000 строк для проверки скорости редактора.
  if (new URLSearchParams(window.location.search).get('mock') === 'big') {
    projects.unshift({ ...BIG_PROJECT, updatedAt: new Date().toISOString() });
  }
  const documents = new Map<string, MockDocument>();
  const documentOf = (summary: ProjectSummary): MockDocument => {
    let doc = documents.get(summary.id);
    if (doc === undefined) {
      doc = createMockDocument(summary);
      documents.set(summary.id, doc);
    }
    return doc;
  };
  let maximized = false;

  /** Долгая операция заглушки: отмена по opId и прогресс по этапам. */
  const operation = async <T>(
    opId: string,
    task: (
      signal: AbortSignal,
      progress: (signal: AbortSignal, phases: readonly string[], steps: number) => Promise<void>,
    ) => Promise<T>,
  ): Promise<T> => {
    const controller = new AbortController();
    operations.set(opId, controller);
    const progress = async (signal: AbortSignal, phases: readonly string[], steps: number) => {
      for (const phase of phases) {
        for (let step = 0; step <= steps; step += 1) {
          if (signal.aborted) throw new MockError('ABORTED', 'Cancelled');
          deps.emit('op:progress', { opId, phase, done: step, total: steps });
          await new Promise((resolve) => setTimeout(resolve, 70));
        }
      }
    };
    try {
      return await task(controller.signal, progress);
    } finally {
      operations.delete(opId);
    }
  };

  // Компоненты в папке игры: `?mscloc=installed|update|foreign` — что уже лежит в Mods,
  // `?mscloc=noloader` — нет MSCLoader, `?mscloc=melon` — MelonLoader.
  const componentFlag = new URLSearchParams(window.location.search).get('mscloc');
  const componentFiles = new Map<string, 'installed' | 'update' | 'foreign'>(
    componentFlag === 'installed' || componentFlag === 'update' || componentFlag === 'foreign'
      ? [['mscloc-api', componentFlag]]
      : [],
  );
  const componentStatus = (gamePath: string | null, id: string): ComponentStatus => {
    const base = { id, reason: null, installedVersion: null, location: null };
    if (gamePath === null) return { ...base, state: 'unavailable', reason: 'no-game' };
    if (componentFlag === 'noloader')
      return { ...base, state: 'blocked', reason: 'loader-missing' };
    if (componentFlag === 'melon')
      return { ...base, state: 'blocked', reason: 'loader-unsupported' };
    const location = `${gamePath}\\Mods`;
    const file = componentFiles.get(id);
    if (file === undefined) return { ...base, state: 'missing', location };
    return {
      ...base,
      state: file,
      installedVersion: file === 'installed' ? '1.1.1' : file === 'update' ? '1.1.0' : null,
      location,
    };
  };

  const status = (gameId: GameId): IntegrationStatus => {
    const game = MOCK_GAMES.find((item) => item.id === gameId);
    if (game === undefined) throw new MockError('NOT_FOUND', 'Unknown game');
    const tools = state.tools[gameId];
    const ok = (requirement: 'open' | 'pack') =>
      game.tools
        .filter((tool) => tool.requiredFor === 'open' || tool.requiredFor === requirement)
        .every((tool) => {
          const current = tools.find((item) => item.id === tool.id)?.state;
          return current === 'installed' || current === 'update';
        });
    const stored = state.settings.games[gameId];
    return {
      gameId,
      gamePath:
        stored.gamePath === null
          ? null
          : { path: stored.gamePath, source: stored.gamePathSource ?? 'manual', valid: true },
      tools,
      components: game.components.map((component) =>
        componentStatus(stored.gamePath, component.id),
      ),
      canOpen: ok('open'),
      canPack: ok('pack'),
    };
  };

  const updateSettings = (patch: Record<string, unknown>): Settings => {
    const parsed = SettingsSchema.safeParse(mergeSettings(state.settings, patch));
    if (!parsed.success) throw new MockError('VALIDATION', parsed.error.message);
    state.settings = parsed.data;
    save();
    deps.emit('settings:changed', state.settings);
    return state.settings;
  };

  // Сборки: `?mo2=missing` — папка пропала, `?mo2=wrong` — выбранная папка другой игры.
  const mo2Flag = new URLSearchParams(window.location.search).get('mo2');
  const modpackStatus = (gameId: GameId): ModpackStatus => {
    if (gameId !== 'bg3') throw new MockError('NOT_SUPPORTED', 'Game has no modpacks');
    const path = state.settings.games[gameId].modpackSource;
    if (path === null) return { gameId, source: null };
    if (mo2Flag === 'missing') {
      return {
        gameId,
        source: { path, problem: 'missing', version: null, gameName: null, profiles: [] },
      };
    }
    return {
      gameId,
      source: {
        path,
        problem: null,
        version: '2.5.2',
        gameName: "Baldur's Gate 3",
        profiles: MOCK_MO2_PROFILES,
      },
    };
  };
  // Проекты сборок: у профиля DIQ скан уже есть, `?mo2=fresh` — ещё ни одного проекта.
  // Строки — синтетическая сборка на проект (`modpack-mock.ts`).
  const DIQ_ID = '6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b';
  const diqPack = createMockModpack(7);
  const modpackData = new Map<string, MockModpack>([[DIQ_ID, diqPack]]);
  // У DIQ уже есть ревизия: прошлый скан — днём раньше.
  const modpackRevisions = new Map<string, MockRevision[]>([
    [DIQ_ID, [reviseMockModpack(diqPack, 35, '2026-12-13T09:40:00.000Z', MOCK_MO2_SCAN.scannedAt)]],
  ]);
  const packOf = (id: string): MockModpack => {
    const pack = modpackData.get(id);
    if (pack === undefined)
      throw new MockError('NOT_FOUND', 'Modpack is not scanned', { reason: 'no-scan' });
    return pack;
  };
  const modpackProjects: ModpackSummary[] =
    mo2Flag === 'fresh'
      ? []
      : [
          {
            id: DIQ_ID,
            kind: 'mo2',
            name: 'Difficulty, Immersion, Quality',
            instance: MOCK_MO2_PATH,
            profile: 'Difficulty, Immersion, Quality',
            language: 'ru',
            createdAt: '2026-12-14T09:30:00.000Z',
            updatedAt: MOCK_MO2_SCAN.scannedAt,
            scan: MOCK_MO2_SCAN,
            progress: mockProgress(diqPack),
            job: null,
            pack: {
              name: 'Difficulty, Immersion, Quality_RU',
              folder: 'Difficulty__Immersion__Quality_RU',
              revision: null,
              build: 0,
            },
            lastPack: null,
            installed: null,
          },
        ];
  /** Прогон сборки пака в превью: фазы с паузами, отмена — `op:cancel`. */
  const fakePackRun = async (opId: string, install: boolean) => {
    const controller = new AbortController();
    operations.set(opId, controller);
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    const phases: [string, number][] = [
      ['vanilla', 1],
      ['write', 12],
      ['pack', 1],
      ['verify', 12],
      ['save', 1],
      ...(install ? ([['mo2', 1]] as [string, number][]) : []),
    ];
    try {
      for (const [phase, steps] of phases) {
        for (let done = 0; done < steps; done += 1) {
          if (controller.signal.aborted) throw new MockError('ABORTED', 'Operation was cancelled');
          deps.emit('op:progress', { opId, phase, done, total: steps });
          await wait(phase === 'pack' || phase === 'mo2' ? 700 : 120);
        }
      }
    } finally {
      operations.delete(opId);
    }
  };
  const modpackPause = new Map<string, boolean>();
  /** Строки каждого решения по сверке: «Вернуть» после «Оставить все». */
  const modpackBatches = new Map<number, Set<string>>();
  let lastModpackBatch = 0;
  const setGamePath = (gameId: GameId, path: string | null, source: 'auto' | 'manual' | null) => {
    updateSettings({ games: { [gameId]: { gamePath: path, gamePathSource: source } } });
    return status(gameId);
  };

  return {
    'app:info': () => ({
      name: 'ULTIMA',
      version: '2.0.0',
      electron: '—',
      chrome: navigator.userAgent.match(/Chrome\/([\d.]+)/)?.[1] ?? '—',
      node: '—',
      platform: 'browser',
      packaged: false,
    }),
    'app:openExternal': ({ url }) => {
      window.open(url, '_blank', 'noopener');
      return {};
    },
    'log:write': () => ({ accepted: true }),
    'op:cancel': ({ opId }) => {
      const controller = operations.get(opId);
      controller?.abort();
      return { cancelled: controller !== undefined };
    },

    'window:minimize': () => ({}),
    'window:toggleMaximize': () => {
      maximized = !maximized;
      return { maximized, focused: true };
    },
    'window:close': () => ({}),
    'window:getState': () => ({ maximized, focused: true }),

    'settings:get': () => state.settings,
    'settings:update': ({ patch }) => updateSettings(patch),

    'games:list': () => MOCK_GAMES,

    'integration:status': ({ gameId }) => status(gameId),
    'integration:detectGamePath': ({ gameId }) => {
      if (gameId !== 'bg3')
        throw new MockError('NOT_FOUND', 'Game was not found in Steam libraries');
      return setGamePath(gameId, 'D:\\SteamLibrary\\steamapps\\common\\Baldurs Gate 3', 'auto');
    },
    'integration:pickGamePath': ({ gameId }) =>
      setGamePath(
        gameId,
        gameId === 'bg3' ? 'E:\\Games\\Baldurs Gate 3' : 'C:\\Games\\My Summer Car',
        'manual',
      ),
    'integration:clearGamePath': ({ gameId }) => setGamePath(gameId, null, null),

    'modpacks:status': ({ gameId }) => modpackStatus(gameId),
    'modpacks:pickSource': async ({ gameId }) => {
      await new Promise((resolve) => setTimeout(resolve, 400));
      if (mo2Flag === 'wrong') {
        throw new MockError('NOT_SUPPORTED', 'MO2 instance manages another game', {
          reason: 'wrong-game',
          gameName: 'Skyrim Special Edition',
        });
      }
      updateSettings({ games: { [gameId]: { modpackSource: MOCK_MO2_PATH } } });
      return modpackStatus(gameId);
    },
    'modpacks:list': () => structuredClone(modpackProjects),
    'modpacks:create': ({ gameId, profile, language }) => {
      const path = state.settings.games[gameId].modpackSource ?? MOCK_MO2_PATH;
      const found = modpackProjects.find(
        (item) => item.profile === profile && item.language === language,
      );
      if (found !== undefined) return structuredClone(found);
      const stamp = new Date().toISOString();
      const created: ModpackSummary = {
        id: crypto.randomUUID(),
        kind: 'mo2',
        name: profile,
        instance: path,
        profile,
        language,
        createdAt: stamp,
        updatedAt: stamp,
        scan: null,
        progress: null,
        job: null,
        pack: {
          name: `${profile}_${language.toUpperCase()}`,
          folder: `${profile.replace(/[^A-Za-z0-9]+/g, '_')}_${language.toUpperCase()}`,
          revision: null,
          build: 0,
        },
        lastPack: null,
        installed: null,
      };
      modpackProjects.unshift(created);
      return structuredClone(created);
    },
    'modpacks:scan': async ({ modpackId, opId }) => {
      const project = modpackProjects.find((item) => item.id === modpackId);
      if (project === undefined) throw new MockError('NOT_FOUND', 'Modpack project not found');
      const controller = new AbortController();
      operations.set(opId, controller);
      const total = project.kind === 'folder' ? 640 : project.profile === 'Default' ? 9 : 1013;
      const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
      try {
        for (let done = 0; done <= total; done += Math.ceil(total / 40)) {
          if (controller.signal.aborted) throw new MockError('ABORTED', 'Operation was cancelled');
          deps.emit('op:progress', { opId, phase: 'paks', done, total });
          await wait(80);
        }
        deps.emit('op:progress', { opId, phase: 'vanilla', done: 0, total: 1 });
        await wait(600);
        deps.emit('op:progress', { opId, phase: 'collect', done: 0, total: 1 });
        await wait(300);
      } finally {
        operations.delete(opId);
      }
      const scannedAt = new Date().toISOString();
      const existing = modpackData.get(project.id);
      // Повторный скан — новая ревизия сборки: часть переведённых строк изменилась.
      if (existing === undefined) {
        modpackData.set(
          project.id,
          createMockModpack(project.profile.length, project.profile === 'Default' ? 0.15 : 1),
        );
      } else {
        const list = modpackRevisions.get(project.id) ?? [];
        list.unshift(
          reviseMockModpack(existing, 35, project.scan?.scannedAt ?? scannedAt, scannedAt),
        );
        modpackRevisions.set(project.id, list.slice(0, 5));
      }
      const pack = packOf(project.id);
      project.scan = {
        ...MOCK_MO2_SCAN,
        ...(project.kind === 'folder' ? { loadOrder: false, conflicts: 37, previous: [] } : {}),
        scannedAt,
        paks: total,
        strings: pack.rows.length,
        changes: existing === undefined ? null : { added: 0, changed: 35, removed: 0 },
        transferred: existing === undefined ? 0 : 6,
      };
      project.updatedAt = scannedAt;
      project.progress = mockProgress(pack);
      return structuredClone(project);
    },
    'modpacks:mods': ({ modpackId }) => mockMods(packOf(modpackId)),
    'modpacks:rows': ({ modpackId, scope, filter, query, offset, limit }) =>
      mockRows(packOf(modpackId), { scope, filter, query, offset, limit }),
    'modpacks:revisions': ({ modpackId }) =>
      structuredClone(
        (modpackRevisions.get(modpackId) ?? []).map(
          ({ changes: _changes, ...revision }) => revision,
        ),
      ),
    'modpacks:changes': ({ modpackId, revision, scope, kind, query, offset, limit }) => {
      const found = (modpackRevisions.get(modpackId) ?? []).find((item) => item.id === revision);
      if (found === undefined)
        throw new MockError('NOT_FOUND', 'Modpack revision not found', { reason: 'no-revision' });
      return mockChanges(packOf(modpackId), found, { scope, kind, query, offset, limit });
    },
    'modpacks:decide': ({ modpackId, decision, target }) => {
      const project = modpackProjects.find((item) => item.id === modpackId);
      if (project === undefined) throw new MockError('NOT_FOUND', 'Modpack project not found');
      if ((decision === 'unreview') !== 'batch' in target) {
        throw new MockError('VALIDATION', 'Unreview applies to a decision batch only');
      }
      const pack = packOf(modpackId);
      const rows =
        'keys' in target
          ? pack.rows.filter((row) => target.keys.includes(row.key))
          : 'batch' in target
            ? pack.rows.filter((row) => modpackBatches.get(target.batch)?.has(row.key) === true)
            : mockSelection(pack, target);
      const changed = decideMockRows(rows, decision);
      let batch: number | null = null;
      if (changed.length > 0) {
        batch = Math.max(Date.now(), lastModpackBatch + 1);
        lastModpackBatch = batch;
        modpackBatches.set(batch, new Set(changed));
      }
      project.progress = mockProgress(pack);
      const drafts =
        decision === 'fix'
          ? rows.filter((row) => changed.includes(row.key) && row.engine === MODPACK_FIX_ENGINE)
              .length
          : 0;
      return { changed: changed.length, drafts, batch, project: structuredClone(project) };
    },
    'modpacks:translate': async ({
      gameId,
      modpackId,
      jobId,
      scope,
      noHandle,
      queue: shown,
      redo,
      repair,
    }) => {
      const project = modpackProjects.find((item) => item.id === modpackId);
      if (project === undefined) throw new MockError('NOT_FOUND', 'Modpack project not found');
      const pack = packOf(modpackId);
      if (accountState.tier !== 'developer') {
        throw new MockError('TIER_REQUIRED', 'Modpack auto-translation is not available', {
          reason: 'developer',
        });
      }
      // Заново — черновики ИИ и неудачи, как у backend.
      const isDraft = (row: ModpackRow) =>
        (row.state === 'translated' && row.origin === 'ai') || row.state === 'failed';
      // Исправить с ИИ — ошибки «Проверки» и изменившийся оригинал, как у backend.
      const target = repair ?? redo;
      const queue =
        target === undefined
          ? (shown === undefined ? pack.rows : mockSelection(pack, { scope, ...shown })).filter(
              (row) =>
                inMockScope(pack, row, scope) &&
                // Строки меню без кода перевода — только если попросили, как у backend.
                (noHandle === true || row.menu?.noHandle !== true) &&
                (row.state === 'todo' ||
                  row.state === 'changed' ||
                  row.state === 'stale' ||
                  row.state === 'failed'),
            )
          : ('keys' in target
              ? pack.rows.filter((row) => target.keys.includes(row.key))
              : mockSelection(pack, target)
            ).filter(repair === undefined ? isDraft : mockRepairable);
      const controller = new AbortController();
      operations.set(jobId, controller);
      const startedAt = new Date().toISOString();
      const total = queue.length;
      const step = Math.max(1, Math.ceil(total / 200));
      let done = 0;
      let failed = 0;
      try {
        while (done < total && !controller.signal.aborted) {
          await new Promise((resolve) => setTimeout(resolve, 150));
          const paused = modpackPause.get(modpackId) === true;
          if (!paused) {
            for (const row of queue.slice(done, done + step)) {
              const fail = row.text.length % 37 === 0;
              if (fail) failed += 1;
              // Заново не вышло — черновик остаётся, как у backend.
              if (!(fail && target !== undefined))
                translateMockRow(row, fail, repair !== undefined);
            }
            done = Math.min(total, done + step);
          }
          project.job = {
            jobId,
            done,
            total,
            failed,
            paused,
            startedAt,
            etaSec: done < step * 3 ? null : Math.round(((total - done) / step) * 0.15 * 60),
          };
          deps.emit('modpacks:progress', { gameId, modpackId, job: structuredClone(project.job) });
        }
      } finally {
        operations.delete(jobId);
        modpackPause.delete(modpackId);
        project.job = null;
      }
      project.progress = mockProgress(pack);
      return {
        result: {
          status: controller.signal.aborted ? 'cancelled' : 'done',
          translated: done - failed,
          failed,
          stop: null,
          detail: null,
        },
        project: structuredClone(project),
      };
    },
    'modpacks:addFolder': async ({ language }) => {
      await new Promise((resolve) => setTimeout(resolve, 300));
      const path = 'E:\\Modpacks\\DIQ Revision 149';
      const found = modpackProjects.find(
        (item) => item.kind === 'folder' && item.instance === path && item.language === language,
      );
      if (found !== undefined) return structuredClone(found);
      const stamp = new Date().toISOString();
      const created: ModpackSummary = {
        id: crypto.randomUUID(),
        kind: 'folder',
        name: 'DIQ Revision 149',
        instance: path,
        profile: '',
        language,
        createdAt: stamp,
        updatedAt: stamp,
        scan: null,
        progress: null,
        job: null,
        pack: {
          name: 'DIQ Revision 149_RU',
          folder: 'DIQ_Revision_149_RU',
          revision: null,
          build: 0,
        },
        lastPack: null,
        installed: null,
      };
      modpackProjects.unshift(created);
      return structuredClone(created);
    },
    'modpacks:remove': ({ modpackId }) => {
      const index = modpackProjects.findIndex((item) => item.id === modpackId);
      if (index === -1) throw new MockError('NOT_FOUND', 'Modpack project not found');
      modpackProjects.splice(index, 1);
      modpackData.delete(modpackId);
      modpackRevisions.delete(modpackId);
      return {};
    },
    'modpacks:relocate': ({ modpackId }) => {
      const project = modpackProjects.find((item) => item.id === modpackId);
      if (project === undefined) throw new MockError('NOT_FOUND', 'Modpack project not found');
      project.instance = 'E:\\Modpacks\\DIQ Revision 150';
      return structuredClone(project);
    },
    'modpacks:edit': async ({ modpackId, key, text }) => {
      const project = modpackProjects.find((item) => item.id === modpackId);
      if (project === undefined) throw new MockError('NOT_FOUND', 'Modpack project not found');
      const row = packOf(modpackId).rows.find((item) => item.key === key);
      if (row === undefined) {
        throw new MockError('NOT_FOUND', 'String is not in the modpack', { reason: 'no-key' });
      }
      await new Promise((resolve) => setTimeout(resolve, 120));
      const value = text.replace(/\r\n?/g, '\n');
      if (value.trim() === '') {
        Object.assign(row, {
          state: 'todo',
          translation: null,
          origin: null,
          engine: null,
          issues: [],
          fixed: null,
        });
      } else {
        // Разметка как в оригинале? Грубая проверка превью: те же теги по счёту.
        const tags = (s: string) => (s.match(/<[^<>]+>/g) ?? []).length;
        Object.assign(row, {
          state: 'translated',
          translation: value,
          fixed: null,
          origin: 'manual',
          engine: null,
          previous: null,
          failure: null,
          issues: tags(value) === tags(row.text) ? [] : ['markup'],
        });
      }
      project.progress = mockProgress(packOf(modpackId));
      return { row: structuredClone(row), project: structuredClone(project) };
    },
    'modpacks:configure': ({ modpackId, settings }) => {
      const project = modpackProjects.find((item) => item.id === modpackId);
      if (project === undefined) throw new MockError('NOT_FOUND', 'Modpack project not found');
      project.pack = {
        ...project.pack,
        name: settings.name,
        folder: settings.name.replace(/[^A-Za-z0-9_-]/g, '_'),
        revision: settings.revision,
      };
      return structuredClone(project);
    },
    'modpacks:pack': async ({ modpackId, opId }) => {
      const project = modpackProjects.find((item) => item.id === modpackId);
      if (project === undefined) throw new MockError('NOT_FOUND', 'Modpack project not found');
      const pack = packOf(modpackId);
      const build = project.pack.build + 1;
      const outputPath = `C:\\Users\\Mock\\Documents\\${project.pack.folder}.zip`;
      const report = mockPackReport(pack, outputPath, build, project.pack.revision);
      if (report === null) {
        throw new MockError('NO_STRINGS', 'Nothing is translated in the modpack yet', {
          reason: 'nothing-translated',
        });
      }
      await fakePackRun(opId, false);
      project.pack.build = build;
      project.lastPack = {
        at: new Date().toISOString(),
        version: report.version,
        files: report.files,
        translated: report.translated,
        english: report.english,
      };
      return { report, project: structuredClone(project) };
    },
    'modpacks:install': async ({ modpackId, opId }) => {
      const project = modpackProjects.find((item) => item.id === modpackId);
      if (project === undefined) throw new MockError('NOT_FOUND', 'Modpack project not found');
      // `?mo2=running` — MO2 открыт: установка отказывает сразу.
      if (mo2Flag === 'running') {
        throw new MockError('FILE_LOCKED', 'Mod Organizer 2 is running', {
          reason: 'mo2-running',
        });
      }
      const build = project.pack.build + 1;
      const report = mockPackReport(
        packOf(modpackId),
        'C:\\Temp\\pack.zip',
        build,
        project.pack.revision,
      );
      if (report === null) {
        throw new MockError('NO_STRINGS', 'Nothing is translated in the modpack yet', {
          reason: 'nothing-translated',
        });
      }
      await fakePackRun(opId, true);
      project.pack.build = build;
      const at = new Date().toISOString();
      project.lastPack = {
        at,
        version: report.version,
        files: report.files,
        translated: report.translated,
        english: report.english,
      };
      project.installed = { at, version: report.version, mod: project.pack.name };
      const modDir = `${project.instance}\\mods\\${project.pack.name}`;
      return {
        report,
        install: {
          mod: project.pack.name,
          modDir,
          pakPath: `${modDir}\\PAK_FILES\\${project.pack.folder}.pak`,
          order: build === 1 ? ('added' as const) : ('unchanged' as const),
          disabled: build === 1 ? ['DIQ_RU'] : [],
          backupPath: 'C:\\Users\\Mock\\AppData\\Roaming\\ULTIMA\\backups\\BG3\\modpacks',
        },
        project: structuredClone(project),
      };
    },
    'modpacks:revealOutput': () => ({}),
    'modpacks:menuRequests': () => ({ requests: mockModpackMenuRequests() }),
    'modpacks:saveMenuFile': () => ({ path: 'C:\\Users\\Mock\\Documents\\MCM_blueprint.json' }),
    'modpacks:pause': ({ modpackId }) => {
      modpackPause.set(modpackId, true);
      return {};
    },
    'modpacks:resume': ({ modpackId }) => {
      modpackPause.set(modpackId, false);
      return {};
    },
    'modpacks:clearSource': ({ gameId }) => {
      updateSettings({ games: { [gameId]: { modpackSource: null } } });
      return modpackStatus(gameId);
    },
    'tools:install': async ({ gameId, toolId, opId }) => {
      const game = MOCK_GAMES.find((item) => item.id === gameId);
      const tool = game?.tools.find((item) => item.id === toolId);
      if (tool === undefined) throw new MockError('NOT_FOUND', 'Unknown tool');
      if (tool.kind === 'runtime') {
        if (tool.installVia !== 'winget') {
          throw new MockError('NOT_SUPPORTED', 'Runtime is installed by the user');
        }
        deps.emit('op:progress', { opId, phase: 'install', done: 0, total: 0 });
        await new Promise((resolve) => setTimeout(resolve, 2500));
        state.tools[gameId] = state.tools[gameId].map((item) =>
          item.id === toolId ? { ...item, state: 'installed', installedVersion: '8.0.34' } : item,
        );
        return status(gameId);
      }
      const controller = new AbortController();
      operations.set(opId, controller);
      try {
        const total = tool.sizeBytes;
        const steps = 28;
        for (let step = 0; step <= steps; step += 1) {
          if (controller.signal.aborted) throw new MockError('ABORTED', 'Cancelled');
          deps.emit('op:progress', {
            opId,
            phase: 'download',
            done: Math.round((total * step) / steps),
            total,
          });
          await new Promise((resolve) => setTimeout(resolve, 80));
        }
        deps.emit('op:progress', { opId, phase: 'extract', done: 1, total: 1 });
        await new Promise((resolve) => setTimeout(resolve, 400));
        deps.emit('op:progress', { opId, phase: 'finalize', done: 1, total: 1 });
        state.tools[gameId] = state.tools[gameId].map((item) =>
          item.id === toolId
            ? { ...item, state: 'installed', installedVersion: tool.version }
            : item,
        );
        save();
        return status(gameId);
      } finally {
        operations.delete(opId);
      }
    },
    'components:install': ({ gameId, componentId, opId }) =>
      operation(opId, async (signal, progress) => {
        if (state.settings.games[gameId].gamePath === null) {
          throw new MockError('GAME_PATH_INVALID', 'Game folder is not set');
        }
        await progress(signal, ['download'], 6);
        componentFiles.set(componentId, 'installed');
        return status(gameId);
      }),
    'components:remove': ({ gameId, componentId }) => {
      componentFiles.delete(componentId);
      return status(gameId);
    },
    'tools:remove': ({ gameId, toolId }) => {
      state.tools[gameId] = state.tools[gameId].map((item) =>
        item.id === toolId ? { ...item, state: 'missing', installedVersion: null } : item,
      );
      save();
      return status(gameId);
    },

    'projects:list': ({ gameId }) =>
      projects
        .filter((project) => project.gameId === gameId)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),

    'projects:open': ({ gameId, path, entry, opId }) =>
      operation(opId, async (signal, progress) => {
        if (gameId !== 'bg3') throw new MockError('NOT_SUPPORTED', 'Not supported yet');
        if (!status(gameId).canOpen) throw new MockError('TOOL_MISSING', 'Tools are missing');
        const source = path ?? 'C:\\Mods\\Новый мод.pak';
        const fileName = source.slice(source.lastIndexOf('\\') + 1);
        if (fileName.toLowerCase().endsWith('.zip') && entry === undefined) {
          throw new MockError('ARCHIVE_AMBIGUOUS', 'Several mods', {
            path: source,
            entries: ['Mods/First.pak', 'Mods/Second.pak'],
          });
        }
        await progress(signal, ['hash', 'read', 'extract'], 6);
        const existing = projects.find((item) => item.sourceName === fileName);
        const now = new Date().toISOString();
        if (existing !== undefined) {
          existing.updatedAt = now;
          return { project: existing, created: false };
        }
        const base = fileName.replace(/\.[^.]+$/, '');
        const project: ProjectSummary = {
          id: crypto.randomUUID(),
          gameId,
          name: `${base}_RU`,
          sourceName: fileName,
          targetLanguage: 'ru',
          translated: 0,
          total: source.includes('\\samples\\') ? SAMPLE_MOD_STRINGS.length : 86,
          updatedAt: now,
          sourceMissing: false,
          ...(source.includes('\\samples\\') ? { sample: true } : {}),
        };
        projects.push(project);
        return { project, created: true };
      }),
    'projects:sample': ({ gameId }) => ({
      path:
        gameId === 'bg3'
          ? 'C:\\Program Files\\ULTIMA\\resources\\samples\\bg3\\UltimaSample.pak'
          : 'C:\\Program Files\\ULTIMA\\resources\\samples\\mysummercar\\UltimaSample.dll',
    }),

    'projects:pack': ({ gameId, projectId, opId }) =>
      operation(opId, async (signal, progress) => {
        const project = projects.find((item) => item.id === projectId && item.gameId === gameId);
        if (project === undefined) throw new MockError('NOT_FOUND', 'Project not found');
        if (!status(gameId).canPack) throw new MockError('TOOL_MISSING', 'Tools are missing');
        await progress(signal, ['hash', 'write', 'pack', 'verify', 'save'], 5);
        return {
          revision: documentOf(project).project.revision,
          outputPath: `C:\\Users\\Mock\\Documents\\${project.name}.zip`,
          name: project.name,
          folder: project.name.replace(/[^a-zA-Z0-9_-]/g, '_'),
          uuid: '9b2f1c3e-5d4a-4e6b-8c7d-1e2f3a4b5c6d',
          files: 1,
          strings: project.total,
          translated: project.translated,
          stale: 0,
          sanitized: 0,
        };
      }),

    'projects:install': ({ gameId, projectId, opId }) =>
      operation(opId, async (signal, progress) => {
        const project = projects.find((item) => item.id === projectId && item.gameId === gameId);
        if (project === undefined) throw new MockError('NOT_FOUND', 'Project not found');
        if (!status(gameId).canPack) throw new MockError('TOOL_MISSING', 'Tools are missing');
        await progress(signal, ['hash', 'write', 'pack', 'verify', 'install'], 5);
        const doc = documentOf(project);
        const folder = project.name.replace(/[^a-zA-Z0-9_-]/g, '_');
        return {
          revision: doc.project.revision,
          name: project.name,
          folder,
          uuid: '9b2f1c3e-5d4a-4e6b-8c7d-1e2f3a4b5c6d',
          strings: project.total,
          translated: project.translated,
          sanitized: 0,
          pakPath: `C:\\Users\\Mock\\AppData\\Local\\Larian Studios\\Baldur's Gate 3\\Mods\\${folder}.pak`,
          order: 'added' as const,
          originalName: doc.original.name,
          backupPath: null,
        };
      }),

    // Авто-перевод: пачками по 6 строк, каждая седьмая уникальная строка «не переводится».
    'translation:start': async ({ jobId, engine, model, provider, target, units }) => {
      if (accountState.tier === 'guest') {
        throw new MockError('TIER_REQUIRED', 'Auto-translation needs a Discord sign-in', {
          reason: 'login',
          required: 'participant',
        });
      }
      // Те же проверки облачной модели и локального ИИ, что в backend (handlers/translation.ts).
      if (engine === 'cloud') {
        if (provider === undefined || model === undefined) {
          throw new MockError('VALIDATION', 'Cloud model is not chosen', { reason: 'no-model' });
        }
        if (cloudProvider(provider).keyRequired && !cloudKeys.has(provider)) {
          throw new MockError('VALIDATION', 'API key is not set', { reason: 'no-key' });
        }
      }
      if (engine === 'ollama') {
        if (ai.server === 'missing') {
          throw new MockError('NOT_FOUND', 'Ollama is not installed', { reason: 'no-ollama' });
        }
        if (ai.server === 'stopped') startMockAi();
        if (model === undefined || !ai.installed.some((item) => item.name === model)) {
          throw new MockError('NOT_FOUND', 'Local model is not installed', { reason: 'no-model' });
        }
      }
      const controller = new AbortController();
      operations.set(jobId, controller);
      const gate = { paused: false };
      translationGates.set(jobId, gate);
      const total = units.length;
      let done = 0;
      let failed = 0;
      const progress = () =>
        deps.emit('translation:progress', { jobId, done, total, failed, paused: gate.paused });
      try {
        progress();
        for (let at = 0; at < units.length; at += 6) {
          while (gate.paused && !controller.signal.aborted) {
            await new Promise((resolve) => setTimeout(resolve, 100));
          }
          if (controller.signal.aborted) break;
          await new Promise((resolve) => setTimeout(resolve, 350));
          if (controller.signal.aborted) break;
          const batch = units.slice(at, at + 6);
          const translated: { key: string; text: string }[] = [];
          const lost: { key: string; reason: 'markup' }[] = [];
          batch.forEach((unit, offset) => {
            if ((at + offset) % 7 === 6) lost.push({ key: unit.key, reason: 'markup' });
            else translated.push({ key: unit.key, text: `[${target}] ${unit.text}` });
          });
          done += batch.length;
          failed += lost.length;
          deps.emit('translation:units', { jobId, translated, failed: lost });
          progress();
        }
        return {
          status: controller.signal.aborted ? 'cancelled' : 'done',
          translated: done - failed,
          failed,
          stop: null,
          detail: null,
        };
      } finally {
        operations.delete(jobId);
        translationGates.delete(jobId);
      }
    },

    'dictionary:status': ({ language }) => dictStatus(language),

    'dictionary:build': ({ opId, language }) =>
      operation(opId, async (signal, progress) => {
        await progress(signal, ['extract', 'convert', 'terms'], 4);
        dict.built = true;
        dict.imported = false;
        dict.builtAt = new Date().toISOString();
        return dictStatus(language);
      }),
    'dictionary:export': () => ({
      path: 'C:\\Users\\Player\\Documents\\ULTIMA-dictionary-bg3-ru.json',
      terms: dict.user.length,
      names: dict.built ? MOCK_OFFICIAL_TERMS.length : 0,
    }),
    // Импорт в заглушке: два термина «от другого переводчика» и официальные названия, если их нет.
    'dictionary:import': ({ language }) => {
      const incoming = [
        { source: 'Owlbear', target: 'Совомедведь' },
        { source: 'Wild Shape', target: 'Дикий облик' },
      ];
      let added = 0;
      let same = 0;
      for (const term of incoming) {
        if (dict.user.some((item) => item.source.toLowerCase() === term.source.toLowerCase())) {
          same += 1;
          continue;
        }
        dict.user.push({
          id: crypto.randomUUID(),
          ...term,
          note: '',
          updatedAt: new Date().toISOString(),
        });
        added += 1;
      }
      const officialSkipped = dict.built && !dict.imported;
      if (!officialSkipped) {
        dict.built = true;
        dict.imported = true;
        dict.builtAt = new Date().toISOString();
      }
      return {
        added,
        same,
        kept: 0,
        names: officialSkipped ? 0 : MOCK_OFFICIAL_TERMS.length,
        officialSkipped,
        fileName: 'ULTIMA-dictionary-bg3-ru.json',
        status: dictStatus(language),
      };
    },

    'dictionary:search': ({ query, limit }) => {
      const needle = query.trim().toLowerCase();
      const hit = (source: string, target: string) =>
        needle === '' || `${source}\u0000${target}`.toLowerCase().includes(needle);
      const own = new Set(dict.user.map((term) => term.source.toLowerCase()));
      const items: DictionaryEntry[] = [
        ...dict.user
          .filter((term) => hit(term.source, term.target))
          .map((term) => ({
            source: term.source,
            target: term.target,
            origin: 'user' as const,
            kinds: [],
            id: term.id,
            note: term.note,
            replaces:
              MOCK_OFFICIAL_TERMS.find(
                (item) => item.source.toLowerCase() === term.source.toLowerCase(),
              )?.target ?? null,
          })),
        ...(dict.built ? MOCK_OFFICIAL_TERMS : [])
          .filter((item) => !own.has(item.source.toLowerCase()) && hit(item.source, item.target))
          .map((item) => ({
            ...item,
            origin: 'official' as const,
            id: null,
            note: '',
            replaces: null,
          })),
      ];
      return { items: items.slice(0, limit), total: items.length };
    },

    'dictionary:save': ({ term }) => {
      const at = dict.user.findIndex((item) =>
        term.id === undefined
          ? item.source.toLowerCase() === term.source.toLowerCase()
          : item.id === term.id,
      );
      const saved: UserTerm = {
        id: at === -1 ? crypto.randomUUID() : (dict.user[at]?.id ?? crypto.randomUUID()),
        source: term.source,
        target: term.target,
        note: term.note ?? '',
        updatedAt: new Date().toISOString(),
      };
      if (at === -1) dict.user.push(saved);
      else dict.user[at] = saved;
      return saved;
    },

    'dictionary:delete': ({ id }) => {
      dict.user = dict.user.filter((term) => term.id !== id);
      return {};
    },

    'dictionary:match': ({ text }) => {
      const lower = text.toLowerCase();
      const own = dict.user
        .filter((term) => lower.includes(term.source.toLowerCase()))
        .map((term) => ({
          source: term.source,
          target: term.target,
          origin: 'user' as const,
          tagged: false,
        }));
      const official = (dict.built ? MOCK_OFFICIAL_TERMS : [])
        .filter(
          (item) =>
            lower.includes(item.source.toLowerCase()) &&
            !own.some((term) => term.source.toLowerCase() === item.source.toLowerCase()),
        )
        .map((item) => ({
          source: item.source,
          target: item.target.charAt(0).toLowerCase() + item.target.slice(1),
          origin: 'official' as const,
          tagged: text.includes(`>${item.source}<`),
        }));
      return [...own, ...official].slice(0, 12);
    },

    'account:status': () => accountState,
    'account:login': ({ opId }) =>
      operation(opId, async (signal) => {
        const wait = (ms: number) =>
          new Promise<void>((resolve, reject) => {
            const timer = setTimeout(resolve, ms);
            signal.addEventListener('abort', () => {
              clearTimeout(timer);
              reject(new MockError('ABORTED', 'Sign-in was cancelled'));
            });
          });
        accountState = { ...accountState, pending: true, signInVia: null };
        deps.emit('account:changed', accountState);
        try {
          // «Окно в приложении Discord», затем подтверждение (`?signin=browser` — сразу браузер).
          await wait(400);
          accountState = {
            ...accountState,
            signInVia: signInFlag === 'browser' ? 'browser' : 'app',
          };
          deps.emit('account:changed', accountState);
          await wait(signInFlag === 'slow' ? 60_000 : 2500);
          accountState = mockAccount('participant');
          return accountState;
        } finally {
          accountState = { ...accountState, pending: false, signInVia: null };
          deps.emit('account:changed', accountState);
        }
      }),
    'account:useBrowser': () => {
      if (accountState.pending) {
        accountState = { ...accountState, signInVia: 'browser' };
        deps.emit('account:changed', accountState);
      }
      return {};
    },
    'account:logout': () => {
      accountState = GUEST_STATUS;
      deps.emit('account:changed', accountState);
      return accountState;
    },
    'account:refresh': () => {
      if (accountState.user !== null) {
        accountState = { ...accountState, verifiedAt: new Date().toISOString(), offline: false };
      }
      return accountState;
    },
    'window:devTools': () => {
      if (accountState.tier !== 'developer') {
        throw new MockError('FORBIDDEN', 'Developer tools are for developers', { reason: 'tier' });
      }
      return {};
    },
    'updates:status': () => updateState,
    'updates:check': () => mockUpdateCheck(),
    'updates:download': () => mockUpdateDownload(150),
    'updates:install': () => ({}),
    'cloud:status': () => cloudSnapshot(),
    'cloud:setKey': ({ provider, key }) => {
      if (key === null) cloudKeys.delete(provider);
      else cloudKeys.set(provider, key.slice(-4));
      return cloudSnapshot();
    },
    'cloud:models': async ({ provider }) => {
      await new Promise((resolve) => setTimeout(resolve, 400));
      if (cloudProvider(provider).keyRequired && !cloudKeys.has(provider)) {
        throw new MockError('VALIDATION', 'API key is not set', { reason: 'no-key' });
      }
      // Свой сервис в заглушке — посредник: без ключа не пускает.
      if (provider === 'custom' && !cloudKeys.has(provider)) {
        throw new MockError('FORBIDDEN', 'API key was not accepted', { reason: 'auth' });
      }
      const models: Record<CloudProviderId, string[]> = {
        openai: ['gpt-6-luna', 'gpt-6.1-terra', 'gpt-6.2-sol', 'gpt-6.3-astra'],
        gemini: ['gemini-3.1-flash-lite', 'gemini-4-carbon', 'gemini-4-hydrogen', 'gemini-4-neon'],
        deepseek: ['deepseek-flash', 'deepseek-v4-pro'],
        custom: [
          'claude-haiku-5.5',
          'claude-sonnet-5.5',
          'deepseek-flash',
          'deepseek-v4-pro',
          'gemini-4-carbon',
          'gemini-4-hydrogen',
          'gpt-6-luna',
          'gpt-6.1-terra',
          'gpt-6.2-sol',
          'grok-5-mini',
          'qwen4-235b-a22b',
        ],
      };
      return { models: models[provider] };
    },
    'ai:status': () => aiSnapshot(),

    'ai:start': async () => {
      if (ai.server === 'missing') throw new MockError('NOT_FOUND', 'Ollama is not installed');
      await new Promise((resolve) => setTimeout(resolve, 900));
      startMockAi();
      return aiSnapshot();
    },

    'ai:install': ({ opId }) =>
      operation(opId, async (signal) => {
        // Как в main: скачивание и распаковка — с байтами, проверка и запуск — без (total 0).
        const size = 1_784_363_396;
        for (const phase of ['download', 'extract']) {
          for (let step = 0; step <= 30; step += 1) {
            if (signal.aborted) throw new MockError('ABORTED', 'Cancelled');
            deps.emit('op:progress', {
              opId,
              phase,
              done: Math.round((size * step) / 30),
              total: size,
            });
            await new Promise((resolve) => setTimeout(resolve, 90));
          }
        }
        for (const phase of ['verify', 'start']) {
          if (signal.aborted) throw new MockError('ABORTED', 'Cancelled');
          deps.emit('op:progress', { opId, phase, done: 0, total: 0 });
          await new Promise((resolve) => setTimeout(resolve, 1500));
        }
        Object.assign(ai, {
          server: 'running',
          version: '0.40.24',
          managed: true,
          removable: true,
        });
        return aiSnapshot();
      }),

    'ai:pull': ({ opId, modelId }) =>
      operation(opId, async (signal) => {
        const model = LOCAL_MODELS.find((item) => item.id === modelId);
        if (model === undefined) throw new MockError('VALIDATION', 'Unknown model');
        const steps = 30;
        for (let step = 0; step <= steps; step += 1) {
          if (signal.aborted) throw new MockError('ABORTED', 'Cancelled');
          deps.emit('op:progress', {
            opId,
            phase: 'download',
            done: Math.round((model.sizeBytes * step) / steps),
            total: model.sizeBytes,
          });
          await new Promise((resolve) => setTimeout(resolve, 120));
        }
        if (!ai.installed.some((item) => item.name === model.ollama)) {
          ai.installed.push({ name: model.ollama, sizeBytes: model.sizeBytes });
        }
        return aiSnapshot();
      }),

    'ai:remove': ({ name }) => {
      ai.installed = ai.installed.filter((item) => item.name !== name);
      return aiSnapshot();
    },

    'ai:uninstall': async ({ models }) => {
      if (!ai.removable) throw new MockError('NOT_FOUND', 'Ollama was not installed by ULTIMA');
      await new Promise((resolve) => setTimeout(resolve, 1800));
      if (models) aiModels.length = 0;
      Object.assign(ai, {
        server: 'missing',
        version: null,
        managed: false,
        removable: false,
        installed: [],
      });
      return aiSnapshot();
    },

    'translation:pause': ({ jobId }) => {
      const gate = translationGates.get(jobId);
      if (gate !== undefined) gate.paused = true;
      return {};
    },

    'translation:resume': ({ jobId }) => {
      const gate = translationGates.get(jobId);
      if (gate !== undefined) gate.paused = false;
      return {};
    },

    'projects:load': ({ gameId, projectId, opId }) =>
      operation(opId, async (signal, progress) => {
        const summary = projects.find((item) => item.id === projectId && item.gameId === gameId);
        if (summary === undefined) throw new MockError('NOT_FOUND', 'Project not found');
        const first = !documents.has(projectId);
        const doc = documentOf(summary);
        await progress(signal, first ? ['hash', 'read', 'convert'] : ['hash'], first ? 3 : 1);
        return {
          project: structuredClone(doc.project),
          strings: doc.strings,
          original: doc.original,
          sourceMissing: summary.sourceMissing,
          ...(summary.sample === true ? { sample: true } : {}),
        };
      }),

    'projects:save': ({ gameId, projectId, revision, changes }) => {
      const summary = projects.find((item) => item.id === projectId && item.gameId === gameId);
      const doc = documents.get(projectId);
      if (summary === undefined || doc === undefined) {
        throw new MockError('NOT_FOUND', 'Project not found');
      }
      if (doc.project.revision !== revision) {
        throw new MockError('REVISION_CONFLICT', 'Project changed since it was opened');
      }
      const updatedAt = new Date().toISOString();
      // Прогресс как у backend: без скрытых и технических строк.
      const hidden = new Set(changes.rows.hidden);
      const keys = doc.strings
        .filter((item) => !hidden.has(item.key) && !isTechnical(item, changes.rows.technical))
        .map((item) => item.key);
      const translated = countTranslated(changes.translations, keys);
      doc.project = {
        ...doc.project,
        ...structuredClone(changes),
        revision: revision + 1,
        updatedAt,
        stats: { total: keys.length, translated },
      };
      Object.assign(summary, {
        name: changes.meta.name.trim() || summary.name,
        targetLanguage: changes.target.language,
        translated,
        total: keys.length,
        updatedAt,
      });
      return { revision: doc.project.revision, updatedAt, project: { ...summary } };
    },

    'projects:exportStrings': ({ projectId }) => {
      const summary = projects.find((item) => item.id === projectId);
      if (summary === undefined) throw new MockError('NOT_FOUND', 'Project not found');
      return { path: `C:\\Users\\Mock\\Documents\\${summary.name}.xml` };
    },

    // Файл «из внешнего инструмента»: перевод нескольких непереведённых строк проекта.
    'projects:importStrings': ({ projectId }) => {
      const doc = documents.get(projectId);
      if (doc === undefined) throw new MockError('NOT_FOUND', 'Project not found');
      const strings = doc.strings
        .filter((item) => (doc.project.translations[item.key] ?? '') === '')
        .slice(0, 5)
        .map((item) => ({ key: item.key, text: `[XML] ${item.text}` }));
      return { fileName: 'translation.xml', strings: [...strings, { key: 'hUnknown', text: 'x' }] };
    },

    'projects:menuRequests': ({ projectId }) => ({ requests: mockMenuRequests(projectId) }),
    'projects:saveMenuFile': () => ({ path: 'C:\\Users\\Mock\\Documents\\MCM_blueprint.json' }),
    'projects:revealSource': () => ({}),

    'projects:delete': ({ gameId, projectId }) => {
      const index = projects.findIndex((item) => item.id === projectId && item.gameId === gameId);
      if (index === -1) throw new MockError('NOT_FOUND', 'Project not found');
      projects.splice(index, 1);
      return {};
    },

    'projects:revealOutput': () => ({}),
  };
}
