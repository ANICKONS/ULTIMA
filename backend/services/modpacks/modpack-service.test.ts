import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { IntegrationStatus } from '@shared/games';
import type { ModpackScope } from '@shared/modpacks';
import { DEFAULT_SETTINGS, mergeSettings, SettingsSchema, type Settings } from '@shared/settings';
import { createMemoryLogger, createTempDir } from '../../../tests/helpers/temp';
import { createAppPaths } from '../../core/paths';
import { bg3 } from '../../games/bg3';
import { AppError } from '../../core/errors';
import type {
  ModpackInstallInput,
  ModpackPackInput,
  ModpackPackReport,
  ModpackPassport,
  ModpackScan,
  ModpackScanInput,
  ModpackUnit,
} from '../../games/contract';
import { createGameRegistry } from '../../games/registry';
import { mysummercar } from '../../games/mysummercar';
import type { SettingsStore } from '../settings/settings-store';
import type { ToolManager } from '../tools/tool-manager';
import type { TranslationEngine } from '../../translation/types';
import { compareScans, createModpackService } from './modpack-service';
import { createModpackStore } from './modpack-store';

let temp: Awaited<ReturnType<typeof createTempDir>>;
beforeEach(async () => {
  temp = await createTempDir();
});
afterEach(() => temp.cleanup());

const unit = (key: string, text: string): ModpackUnit => ({
  key,
  text,
  hash: `#${text}`,
  version: '1',
  mods: [0],
  vanilla: false,
  native: null,
  official: null,
});

/** Движок-заглушка: «RU:» перед текстом; строку с FAIL не переводит; можно придержать пачку. */
function fakeEngine() {
  const seen: string[] = [];
  let hold: Promise<void> | null = null;
  let release = () => undefined as void;
  let reached = () => undefined as void;
  let whenReached: Promise<void> = Promise.resolve();
  const engine: TranslationEngine = {
    id: 'fake',
    limits: { maxItems: 2, maxChars: 10_000, concurrency: 1 },
    async translate({ items }) {
      seen.push(...items.map((item) => item.text));
      if (hold !== null) {
        reached();
        await hold;
      }
      return new Map(
        items.map((item) => [item.id, item.text.includes('FAIL') ? null : `RU:${item.text}`]),
      );
    },
  };
  return {
    engine,
    seen,
    hold: () => {
      whenReached = new Promise<void>((resolve) => {
        reached = resolve;
      });
      hold = new Promise<void>((resolve) => {
        release = resolve;
      });
    },
    /** Движок получил пачку и ждёт. */
    reached: () => whenReached,
    release: () => {
      hold = null;
      release();
    },
  };
}

function setup(options: { canOpen?: boolean; gamePath?: string | null } = {}) {
  let settings: Settings = DEFAULT_SETTINGS;
  const store: SettingsStore = {
    get: () => settings,
    update: (patch) => {
      settings = SettingsSchema.parse(mergeSettings(settings, patch));
      return Promise.resolve(settings);
    },
    subscribe: () => () => undefined,
  };
  const scans: ModpackScanInput[] = [];
  const packs: ModpackPackInput[] = [];
  const installs: ModpackInstallInput[] = [];
  let running: string[] = [];
  let previous: string[] = [];
  let passports: ModpackScan['passports'] = [];
  let packHeld: { resume: Promise<void>; open: () => void } | null = null;
  let units = [unit('h1', 'One'), unit('h2', 'Two')];
  let mods = [
    { name: 'A', category: 'Core' as string | null, fingerprint: 'a1' },
    { name: 'B', category: null as string | null, fingerprint: 'b1' },
  ];
  let held: {
    resume: Promise<void>;
    open: () => void;
    reached: () => void;
    whenReached: Promise<void>;
  } | null = null;
  const source = bg3.modpacks;
  if (source === undefined) throw new Error('BG3 has modpacks');
  const game = {
    ...bg3,
    modpacks: {
      ...source,
      async scan(
        input: ModpackScanInput,
        context: { progress: (p: string, d: number, t: number) => void },
      ): Promise<ModpackScan> {
        scans.push(input);
        context.progress('paks', 1, 1);
        if (held !== null) {
          held.reached();
          await held.resume;
        }
        return {
          mods: mods.map((mod) => ({ ...mod })),
          units,
          data: { sources: [] },
          passports,
          summary: {
            paks: 1,
            paksWithText: 1,
            notInLoadOrder: 0,
            loadOrder: true,
            conflicts: 0,
            strings: units.length,
            vanillaSame: 0,
            native: 0,
            sourceFiles: 1,
            nativeFiles: 0,
            previous,
            errors: [],
            errorCount: 0,
          },
        };
      },
      async pack(input: ModpackPackInput): Promise<ModpackPackReport> {
        packs.push(input);
        if (packHeld !== null) await packHeld.resume;
        return {
          outputPath: input.outputPath,
          pakName: `${input.pack.folder}.pak`,
          version: `1.0.0.${input.pack.build}`,
          files: 1,
          entries: 2,
          translated: 1,
          fromGame: 0,
          native: 0,
          english: 1,
          overridden: 0,
          sanitized: 0,
        };
      },
      async assertCanInstall(isRunning: (images: readonly string[]) => Promise<boolean>) {
        if (await isRunning(['ModOrganizer.exe'])) {
          throw new AppError('FILE_LOCKED', 'MO2 is running', { reason: 'mo2-running' });
        }
      },
      install(input: ModpackInstallInput) {
        installs.push(input);
        return Promise.resolve({
          mod: input.mod,
          modDir: join(input.instance.modsDir, input.mod),
          pakPath: join(input.instance.modsDir, input.mod, 'PAK_FILES', input.pakName),
          order: 'added' as const,
          disabled: [...input.previous],
          backupPath: 'backup',
        });
      },
    },
  };
  const status = (): IntegrationStatus => ({
    gameId: 'bg3',
    gamePath:
      options.gamePath === undefined || options.gamePath === null
        ? null
        : { path: options.gamePath, source: 'manual', valid: true },
    tools: [],
    components: [],
    canOpen: options.canOpen ?? true,
    canPack: options.canOpen ?? true,
  });
  const paths = createAppPaths(join(temp.dir, 'data'));
  let clock = 0;
  const fake = fakeEngine();
  const store2 = createModpackStore({
    workspace: (folder) => paths.forGame('workspace', folder),
    log: createMemoryLogger(),
  });
  let awake = 0;
  const service = createModpackService({
    games: createGameRegistry([game, mysummercar]),
    settings: store,
    store: store2,
    integration: { status: () => Promise.resolve(status()) },
    tools: {} as ToolManager,
    paths,
    engines: { resolve: () => Promise.resolve(fake.engine) },
    dictionary: {
      glossaryFor: () => Promise.resolve(null),
      officialTexts: () => Promise.resolve([]),
    },
    projects: { memory: () => Promise.resolve([]) },
    isRunning: (images) => Promise.resolve(images.some((image) => running.includes(image))),
    keepAwake: () => {
      awake += 1;
      return () => {
        awake -= 1;
      };
    },
    log: createMemoryLogger(),
    now: () => new Date(Date.parse('2026-12-15T10:00:00.000Z') + clock++ * 60_000),
  });
  return {
    service,
    settings: () => settings,
    settingsStore: store,
    scans,
    packs,
    installs,
    setRunning: (next: string[]) => {
      running = next;
    },
    setPrevious: (next: string[]) => {
      previous = next;
    },
    setPassports: (next: ModpackScan['passports']) => {
      passports = next;
    },
    /** Сборка пака ждёт `releasePack`. */
    holdPack: () => {
      let open = () => undefined as void;
      const resume = new Promise<void>((resolve) => (open = resolve));
      packHeld = { resume, open };
    },
    releasePack: () => {
      const current = packHeld;
      packHeld = null;
      current?.open();
    },
    fake,
    awake: () => awake,
    journal: (id: string) => store2.journal('BG3', id),
    setUnits: (next: ModpackUnit[]) => {
      units = next;
    },
    setMods: (next: typeof mods) => {
      mods = next;
    },
    hold: () => {
      let open = () => undefined as void;
      let reached = () => undefined as void;
      const resume = new Promise<void>((resolve) => (open = resolve));
      const whenReached = new Promise<void>((resolve) => (reached = resolve));
      held = { resume, open, reached, whenReached };
    },
    /** Скан дошёл до чтения паков и ждёт. */
    reached: () => held?.whenReached ?? Promise.resolve(),
    release: () => {
      const current = held;
      held = null;
      current?.open();
    },
  };
}

const instanceDir = () => join(temp.dir, 'MO2');

async function instance(gameName = "Baldur's Gate 3", gamePath = '') {
  const dir = instanceDir();
  await mkdir(dir, { recursive: true });
  await writeFile(
    join(dir, 'ModOrganizer.ini'),
    `[General]\ngameName=${gameName}\nselected_profile=@ByteArray(Main)\nversion=2.5.2\n` +
      (gamePath === '' ? '' : `gamePath=@ByteArray(${gamePath.replaceAll('\\', '\\\\')})\n`),
  );
  for (const name of ['Main', 'Second']) {
    await mkdir(join(dir, 'profiles', name), { recursive: true });
    await writeFile(join(dir, 'profiles', name, 'modlist.txt'), '+A\n+B\n-C\n');
  }
  await mkdir(join(dir, 'profiles', 'Broken'));
  await mkdir(join(dir, 'mods', 'A', 'PAK_FILES'), { recursive: true });
  await writeFile(join(dir, 'mods', 'A', 'PAK_FILES', 'A.pak'), Buffer.alloc(100));
}

async function fakeGame(): Promise<string> {
  const dir = join(temp.dir, 'Baldurs Gate 3');
  await mkdir(join(dir, 'bin'), { recursive: true });
  await writeFile(join(dir, 'bin', 'bg3.exe'), '');
  return dir;
}

const operation = () => ({ signal: new AbortController().signal, onProgress: () => undefined });

describe('перевод сборок: экземпляр MO2', () => {
  it('выбор, сводка профилей, сброс', async () => {
    const { service, settings } = setup();
    expect(await service.status('bg3')).toEqual({ gameId: 'bg3', source: null });

    await instance();
    const status = await service.setSource('bg3', instanceDir());
    expect(settings().games.bg3.modpackSource).toBe(instanceDir());
    expect(status.source).toEqual({
      path: instanceDir(),
      problem: null,
      version: '2.5.2',
      gameName: "Baldur's Gate 3",
      profiles: [
        { name: 'Main', active: true, mods: 2, paks: 1, bytes: 100 },
        { name: 'Second', active: false, mods: 2, paks: 1, bytes: 100 },
      ],
    });

    expect((await service.clearSource('bg3')).source).toBeNull();
    expect(settings().games.bg3.modpackSource).toBeNull();
  });

  it('не экземпляр и другая игра не запоминаются', async () => {
    const { service, settings } = setup();
    await mkdir(instanceDir(), { recursive: true });
    await expect(service.setSource('bg3', instanceDir())).rejects.toMatchObject({
      code: 'NOT_FOUND',
      details: { reason: 'not-mo2' },
    });
    await instance('Skyrim Special Edition');
    await expect(service.setSource('bg3', instanceDir())).rejects.toMatchObject({
      code: 'NOT_SUPPORTED',
      details: { reason: 'wrong-game', gameName: 'Skyrim Special Edition' },
    });
    expect(settings().games.bg3.modpackSource).toBeNull();
  });

  it('папка пропала — проблема в статусе, а не ошибка', async () => {
    const { service } = setup();
    await instance();
    await service.setSource('bg3', instanceDir());
    await temp.cleanup();
    expect((await service.status('bg3')).source).toMatchObject({
      problem: 'missing',
      profiles: [],
    });
  });

  it('у игры без сборок — NOT_SUPPORTED', async () => {
    const { service } = setup();
    await expect(service.status('mysummercar')).rejects.toMatchObject({ code: 'NOT_SUPPORTED' });
  });
});

describe('перевод сборок: проекты и скан', () => {
  it('проект профиля один на язык; скан пишет итог и сравнивает с прошлым', async () => {
    const gamePath = await fakeGame();
    const { service, scans, setUnits } = setup({ gamePath });
    await instance();
    await service.setSource('bg3', instanceDir());

    const created = await service.create('bg3', 'Main', 'ru');
    expect(created).toMatchObject({ name: 'Main', profile: 'Main', language: 'ru', scan: null });
    expect((await service.create('bg3', 'Main', 'ru')).id).toBe(created.id);
    expect((await service.create('bg3', 'Main', 'uk')).id).not.toBe(created.id);
    await expect(service.create('bg3', 'Nope', 'ru')).rejects.toMatchObject({
      details: { reason: 'no-profile' },
    });

    const progress: string[] = [];
    const first = await service.scan('bg3', created.id, {
      signal: new AbortController().signal,
      onProgress: ({ phase, done, total }) => progress.push(`${phase} ${done}/${total}`),
    });
    expect(progress).toEqual(['paks 1/1']);
    expect(first.scan).toMatchObject({ strings: 2, changes: null });
    expect(scans[0]).toMatchObject({ gamePath, language: 'ru', own: { folder: 'Main_RU' } });
    expect(scans[0]?.profile.mods.map((mod) => mod.name)).toEqual(['A']);

    setUnits([unit('h1', 'One'), unit('h2', 'Two v2'), unit('h3', 'Three')]);
    const second = await service.scan('bg3', created.id, operation());
    expect(second.scan?.changes).toEqual({ added: 1, changed: 1, removed: 0 });
    expect((await service.list('bg3')).map((item) => item.scan?.strings)).toContain(3);
  });

  it('папка игры — из MO2, если в интеграции её нет', async () => {
    const gamePath = await fakeGame();
    const { service, scans } = setup({ gamePath: null });
    await instance("Baldur's Gate 3", gamePath);
    await service.setSource('bg3', instanceDir());
    const { id } = await service.create('bg3', 'Main', 'ru');
    await service.scan('bg3', id, operation());
    expect(scans[0]?.gamePath).toBe(gamePath);
  });

  it('без инструментов, без папки игры и во время скана — ошибки', async () => {
    await instance();
    const noTools = setup({ canOpen: false });
    await noTools.service.setSource('bg3', instanceDir());
    const project = await noTools.service.create('bg3', 'Main', 'ru');
    await expect(noTools.service.scan('bg3', project.id, operation())).rejects.toMatchObject({
      code: 'TOOL_MISSING',
    });

    const noGame = setup({ gamePath: null });
    await noGame.service.setSource('bg3', instanceDir());
    await expect(noGame.service.scan('bg3', project.id, operation())).rejects.toMatchObject({
      code: 'GAME_PATH_MISSING',
    });

    const busy = setup({ gamePath: await fakeGame() });
    await busy.service.setSource('bg3', instanceDir());
    busy.hold();
    const running = busy.service.scan('bg3', project.id, operation());
    await busy.reached();
    await expect(busy.service.scan('bg3', project.id, operation())).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    busy.release();
    await running;
  });

  it('сравнение сканов', () => {
    expect(
      compareScans(
        [unit('a', '1'), unit('b', '2'), unit('c', '3')],
        [unit('a', '1'), unit('b', '2!'), unit('d', '4')],
      ),
    ).toEqual({ added: 1, changed: 1, removed: 1 });
  });
});

describe('перевод сборок: предзаполнение и авто-перевод', () => {
  async function project(env: ReturnType<typeof setup>) {
    await instance();
    await env.service.setSource('bg3', instanceDir());
    return env.service.create('bg3', 'Main', 'ru');
  }
  const run = (
    env: ReturnType<typeof setup>,
    id: string,
    jobs: unknown[] = [],
    scope: ModpackScope = { kind: 'all' },
  ) =>
    env.service.translate('bg3', id, {
      jobId: crypto.randomUUID(),
      choice: { engine: 'google' },
      scope,
      signal: new AbortController().signal,
      onJob: (job) => jobs.push(job),
    });

  it('скан подставляет перевод игры; перевод — очередь в журнал; повтор — только неудачи', async () => {
    const env = setup({ gamePath: await fakeGame() });
    env.setUnits([
      { ...unit('a', 'Fireball'), official: 'Огненный шар' },
      unit('b', 'Hello there'),
      unit('c', 'Hello there'),
      unit('d', 'FAIL this one'),
      { ...unit('e', 'Mod text'), native: { text: 'Текст мода', version: '1', mod: 0 } },
    ]);
    const { id } = await project(env);
    const scanned = await env.service.scan('bg3', id, operation());
    expect(scanned.progress).toMatchObject({ strings: 5, translated: 1, native: 1, todo: 3 });

    const jobs: unknown[] = [];
    const first = await run(env, id, jobs);
    expect(first.result).toMatchObject({ status: 'done', translated: 2, failed: 1 });
    expect(first.project.progress).toMatchObject({ translated: 3, machine: 2, failed: 1, todo: 0 });
    expect(first.project.job).toBeNull();
    expect(jobs.length).toBeGreaterThan(0);
    expect(env.awake()).toBe(0);
    // Одинаковый текст — один запрос; строка мода без ошибок не переводится.
    expect(env.fake.seen.filter((text) => text === 'Hello there')).toHaveLength(1);
    expect(env.fake.seen).not.toContain('Mod text');
    const records = await env.journal(id).load();
    expect(records.get('b')).toMatchObject({
      t: 'RU:Hello there',
      o: 'ai',
      e: 'fake',
      s: 'Hello there',
    });
    expect(records.get('d')).toMatchObject({ t: null, f: 'engine' });

    env.fake.seen.length = 0;
    await run(env, id);
    expect(env.fake.seen).toEqual(['FAIL this one', 'FAIL this one']);
  });

  it('английский изменился — перевод устарел и снова в очереди', async () => {
    const env = setup({ gamePath: await fakeGame() });
    env.setUnits([unit('a', 'Old text')]);
    const { id } = await project(env);
    await env.service.scan('bg3', id, operation());
    await run(env, id);
    env.setUnits([unit('a', 'New text')]);
    const rescanned = await env.service.scan('bg3', id, operation());
    expect(rescanned.progress).toMatchObject({ translated: 0, changed: 1 });
    const again = await run(env, id);
    expect(again.project.progress).toMatchObject({ translated: 1, changed: 0 });
    expect((await env.journal(id).load()).get('a')?.t).toBe('RU:New text');
  });

  it('пауза, отмена и занятость', async () => {
    const env = setup({ gamePath: await fakeGame() });
    env.setUnits(
      ['One', 'Two', 'Three', 'Four', 'Five', 'Six'].map((text, index) =>
        unit(`k${index}`, `${text} words`),
      ),
    );
    const { id } = await project(env);
    await env.service.scan('bg3', id, operation());

    env.fake.hold();
    const controller = new AbortController();
    const running = env.service.translate('bg3', id, {
      jobId: crypto.randomUUID(),
      choice: { engine: 'google' },
      scope: { kind: 'all' },
      signal: controller.signal,
      onJob: () => undefined,
    });
    await env.fake.reached();
    expect(env.awake()).toBe(1);
    expect((await env.service.list('bg3'))[0]?.job).toMatchObject({ total: 6, paused: false });
    await expect(env.service.scan('bg3', id, operation())).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'busy', operation: 'translate' },
    });
    env.service.pause(id);
    env.fake.release();
    // Начатая пачка дописывается в журнал, новая не уходит: пауза.
    await new Promise((resolve) => setTimeout(resolve, 100));
    // На паузе новые пачки не уходят: переведена только начатая.
    expect(env.fake.seen).toHaveLength(2);
    controller.abort();
    env.service.resume(id);
    const result = await running;
    expect(result.result.status).toBe('cancelled');
    expect(result.project.progress).toMatchObject({ translated: 2, todo: 4 });
    expect(env.awake()).toBe(0);
  });

  it('без скана — NOT_FOUND', async () => {
    const env = setup({ gamePath: await fakeGame() });
    const { id } = await project(env);
    await expect(run(env, id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
      details: { reason: 'no-scan' },
    });
  });
});

describe('перевод сборок: экран сверки', () => {
  const run = (env: ReturnType<typeof setup>, id: string, _jobs: unknown[], scope: ModpackScope) =>
    env.service.translate('bg3', id, {
      jobId: crypto.randomUUID(),
      choice: { engine: 'google' },
      scope,
      signal: new AbortController().signal,
      onJob: () => undefined,
    });

  it('моды с готовностью, строки по области, фильтру и поиску; перевод мода', async () => {
    const env = setup({ gamePath: await fakeGame() });
    env.setUnits([
      { ...unit('a', 'Fireball'), official: 'Огненный шар' },
      unit('b', 'Hello there'),
      { ...unit('c', 'Mod text'), mods: [1] },
      {
        ...unit('d', 'Old mod one'),
        mods: [1],
        version: '3',
        native: { text: 'Старое', version: '1', mod: 1 },
      },
    ]);
    await instance();
    await env.service.setSource('bg3', instanceDir());
    const { id } = await env.service.create('bg3', 'Main', 'ru');
    await env.service.scan('bg3', id, operation());

    expect(await env.service.mods('bg3', id)).toEqual([
      { index: 0, name: 'A', category: 'Core', strings: 2, done: 1, queued: 1 },
      { index: 1, name: 'B', category: null, strings: 2, done: 0, queued: 2 },
    ]);
    const page = { query: '', offset: 0, limit: 50 };
    const all = await env.service.rows('bg3', id, {
      ...page,
      scope: { kind: 'all' },
      filter: 'all',
    });
    expect(all.total).toBe(4);
    expect(all.counts).toMatchObject({ all: 4, queued: 3, stale: 1 });
    expect(all.rows[0]).toMatchObject({
      key: 'a',
      state: 'translated',
      origin: 'official',
      translation: 'Огненный шар',
    });
    expect(all.rows[3]).toMatchObject({
      key: 'd',
      state: 'stale',
      translation: null,
      native: { text: 'Старое', version: '1', issues: ['outdated'] },
    });
    const category = await env.service.rows('bg3', id, {
      ...page,
      scope: { kind: 'category', name: null },
      filter: 'queued',
    });
    expect(category.rows.map((row) => row.key)).toEqual(['c', 'd']);
    const search = await env.service.rows('bg3', id, {
      ...page,
      scope: { kind: 'all' },
      filter: 'all',
      query: 'огненный',
    });
    expect(search.rows.map((row) => row.key)).toEqual(['a']);

    // Перевод только мода B: строка мода A остаётся в очереди.
    await run(env, id, [], { kind: 'mod', mod: 1 });
    expect(env.fake.seen).toEqual(['Mod text', 'Old mod one']);
    const after = await env.service.rows('bg3', id, {
      ...page,
      scope: { kind: 'mod', mod: 1 },
      filter: 'machine',
    });
    expect(after.rows.map((row) => [row.key, row.translation, row.engine])).toEqual([
      ['c', 'RU:Mod text', 'fake'],
      ['d', 'RU:Old mod one', 'fake'],
    ]);
    expect((await env.service.mods('bg3', id))[0]).toMatchObject({ queued: 1 });

    // Английский изменился: прежний текст и перевод — в строке.
    env.setUnits([{ ...unit('c', 'Mod text v2'), mods: [1] }]);
    await env.service.scan('bg3', id, operation());
    const changed = await env.service.rows('bg3', id, {
      ...page,
      scope: { kind: 'all' },
      filter: 'changed',
    });
    expect(changed.rows[0]).toMatchObject({
      state: 'changed',
      translation: null,
      previous: { text: 'Mod text', translation: 'RU:Mod text' },
    });
  });
});

describe('перевод сборок: ревизии', () => {
  it('скан пишет ревизию: моды и строки; без изменений — нет; хранятся последние пять', async () => {
    const env = setup({ gamePath: await fakeGame() });
    env.setUnits([unit('a', 'One'), { ...unit('b', 'Two'), mods: [1] }, unit('c', 'Gone')]);
    await instance();
    await env.service.setSource('bg3', instanceDir());
    const { id } = await env.service.create('bg3', 'Main', 'ru');
    await env.service.scan('bg3', id, operation());
    expect(await env.service.revisions('bg3', id)).toEqual([]);

    await env.service.scan('bg3', id, operation());
    expect(await env.service.revisions('bg3', id)).toEqual([]);

    env.setUnits([unit('a', 'One v2'), { ...unit('b', 'Two'), mods: [1] }, unit('d', 'New')]);
    env.setMods([
      { name: 'A', category: 'Core', fingerprint: 'a2' },
      { name: 'C', category: null, fingerprint: 'c1' },
    ]);
    await env.service.scan('bg3', id, operation());
    const [revision] = await env.service.revisions('bg3', id);
    expect(revision).toMatchObject({
      mods: { added: ['C'], removed: ['B'], updated: ['A'] },
      strings: { added: 1, changed: 1, removed: 1 },
    });

    const page = { scope: { kind: 'all' } as const, query: '', offset: 0, limit: 50 };
    const all = await env.service.changes('bg3', id, {
      ...page,
      revision: revision?.id ?? '',
      kind: 'all',
    });
    expect(all.counts).toEqual({ all: 3, added: 1, changed: 1, removed: 1 });
    expect(all.rows).toEqual([
      { kind: 'changed', key: 'a', mod: 'A', before: 'One', after: 'One v2', state: 'todo' },
      { kind: 'added', key: 'd', mod: 'A', before: null, after: 'New', state: 'todo' },
      { kind: 'removed', key: 'c', mod: 'A', before: 'Gone', after: null, state: null },
    ]);
    const core = await env.service.changes('bg3', id, {
      ...page,
      revision: revision?.id ?? '',
      kind: 'changed',
      scope: { kind: 'category', name: 'Core' },
    });
    expect(core.rows.map((row) => row.key)).toEqual(['a']);
    await expect(
      env.service.changes('bg3', id, {
        ...page,
        revision: '2020-01-01T00:00:00.000Z',
        kind: 'all',
      }),
    ).rejects.toMatchObject({ details: { reason: 'no-revision' } });

    for (let round = 0; round < 6; round += 1) {
      env.setUnits([unit('a', `One v${round + 3}`)]);
      await env.service.scan('bg3', id, operation());
    }
    const kept = await env.service.revisions('bg3', id);
    expect(kept).toHaveLength(5);
    expect(kept[0]?.id.localeCompare(kept[4]?.id ?? '')).toBe(1);
  });
});

describe('перевод сборок: решения по сверке', () => {
  async function prepared(env: ReturnType<typeof setup>) {
    env.setUnits([
      { ...unit('a', 'Fireball'), official: 'Огненный шар' },
      {
        ...unit('s', 'Old mod one'),
        version: '3',
        native: { text: 'Старое', version: '1', mod: 0 },
      },
      unit('m', 'Machine one'),
      unit('n', 'Machine two'),
    ]);
    await instance();
    await env.service.setSource('bg3', instanceDir());
    const { id } = await env.service.create('bg3', 'Main', 'ru');
    await env.service.scan('bg3', id, operation());
    return id;
  }
  const page = { scope: { kind: 'all' } as const, query: '', offset: 0, limit: 50 };

  it('оставить перевод мода, вернуть в очередь, отметить проверенным', async () => {
    const env = setup({ gamePath: await fakeGame() });
    const id = await prepared(env);

    const kept = await env.service.decide('bg3', id, 'keep-native', { keys: ['s', 'a'] });
    expect(kept.changed).toBe(1);
    expect(kept.project.progress).toMatchObject({ translated: 2, stale: 0 });
    const rows = await env.service.rows('bg3', id, { ...page, filter: 'all' });
    expect(rows.rows.find((row) => row.key === 's')).toMatchObject({
      state: 'translated',
      origin: 'native',
      translation: 'Старое',
    });

    // Перевод игры вернули в очередь — новый скан его не подставляет снова.
    expect((await env.service.decide('bg3', id, 'retranslate', { keys: ['a'] })).changed).toBe(1);
    await env.service.scan('bg3', id, operation());
    const after = await env.service.rows('bg3', id, { ...page, filter: 'queued' });
    expect(after.rows.map((row) => row.key)).toEqual(['a', 'm', 'n']);

    await env.service.translate('bg3', id, {
      jobId: crypto.randomUUID(),
      choice: { engine: 'google' },
      scope: { kind: 'all' },
      signal: new AbortController().signal,
      onJob: () => undefined,
    });
    const review = await env.service.decide('bg3', id, 'review', {
      scope: { kind: 'all' },
      filter: 'machine',
      query: 'two',
    });
    expect(review.changed).toBe(1);
    expect(review.project.progress).toMatchObject({ machine: 2 });
    const reviewed = await env.service.rows('bg3', id, {
      ...page,
      filter: 'all',
      query: 'machine two',
    });
    expect(reviewed.rows[0]).toMatchObject({
      origin: 'reviewed',
      engine: 'fake',
      translation: 'RU:Machine two',
    });
    // Не к месту — пропускается: проверять нечего, оставлять нечего.
    expect((await env.service.decide('bg3', id, 'keep-native', { keys: ['m'] })).changed).toBe(0);
  });

  it('решение во время перевода главнее ответа движка', async () => {
    const env = setup({ gamePath: await fakeGame() });
    const id = await prepared(env);
    env.fake.hold();
    const running = env.service.translate('bg3', id, {
      jobId: crypto.randomUUID(),
      choice: { engine: 'google' },
      scope: { kind: 'all' },
      signal: new AbortController().signal,
      onJob: () => undefined,
    });
    await env.fake.reached();
    expect((await env.service.decide('bg3', id, 'keep-native', { keys: ['s'] })).changed).toBe(1);
    env.fake.release();
    await running;
    expect((await env.journal(id).load()).get('s')).toMatchObject({ t: 'Старое', o: 'native' });
  });
});

describe('перевод сборок: пак', () => {
  const output = () => ({
    outputPath: join(temp.dir, 'out', 'pack.zip'),
    signal: new AbortController().signal,
    onProgress: () => undefined,
  });
  async function prepared(env: ReturnType<typeof setup>) {
    env.setUnits([
      unit('a', 'Hello'),
      { ...unit('n', 'Mod text'), native: { text: 'Текст мода', version: '1', mod: 0 } },
      unit('f', 'FAIL me'),
    ]);
    await instance();
    await env.service.setSource('bg3', instanceDir());
    const { id } = await env.service.create('bg3', 'Main', 'ru');
    await env.service.scan('bg3', id, operation());
    return id;
  }
  const translate = (env: ReturnType<typeof setup>, id: string) =>
    env.service.translate('bg3', id, {
      jobId: crypto.randomUUID(),
      choice: { engine: 'google' },
      scope: { kind: 'all' },
      signal: new AbortController().signal,
      onJob: () => undefined,
    });

  it('перевод записи: наш, перевод мода или тот же текст; номер сборки растёт', async () => {
    const env = setup({ gamePath: await fakeGame() });
    const id = await prepared(env);
    await translate(env, id);

    const first = await env.service.pack('bg3', id, output());
    expect(first.report.version).toBe('1.0.0.1');
    expect(first.project.lastPack).toMatchObject({
      version: '1.0.0.1',
      files: 1,
      translated: 1,
      english: 1,
    });
    const input = env.packs[0];
    if (input === undefined) throw new Error('pack was not called');
    expect(input.pack).toMatchObject({ build: 1, author: 'ULTIMA' });
    expect(input.outputPath).toBe(join(temp.dir, 'out', 'pack.zip'));
    expect(input.resolve('a', 'Hello')).toBe('RU:Hello');
    expect(input.resolve('n', 'Mod text')).toBe('Текст мода');
    expect(input.resolve('f', 'FAIL me')).toBeNull();
    // Тот же английский текст под другим ключом — тот же перевод; текст ключа другой — нет.
    expect(input.resolve('other', 'Hello')).toBe('RU:Hello');
    expect(input.resolve('a', 'Changed')).toBeNull();

    await env.settingsStore.update({ translation: { author: 'Anick' } });
    const second = await env.service.pack('bg3', id, output());
    expect(second.report.version).toBe('1.0.0.2');
    expect(env.packs[1]?.pack).toMatchObject({ build: 2, author: 'Anick' });
    expect((await env.service.list('bg3'))[0]?.lastPack?.version).toBe('1.0.0.2');
  });

  it('скан и сборка не идут вместе; перевод не откатывает номер сборки', async () => {
    const env = setup({ gamePath: await fakeGame() });
    const id = await prepared(env);

    env.hold();
    const scanning = env.service.scan('bg3', id, operation());
    await env.reached();
    await expect(env.service.pack('bg3', id, output())).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { operation: 'scan' },
    });
    env.release();
    await scanning;

    env.holdPack();
    // Сборка занимает проект сразу, до первого ожидания.
    const packing = env.service.pack('bg3', id, output());
    await expect(env.service.pack('bg3', id, output())).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { operation: 'pack' },
    });
    await expect(env.service.scan('bg3', id, operation())).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { operation: 'pack' },
    });
    env.releasePack();
    await packing;

    // Сборка во время перевода: итог перевода не стирает номер и последнюю сборку.
    env.fake.hold();
    const running = translate(env, id);
    await env.fake.reached();
    expect((await env.service.pack('bg3', id, output())).report.version).toBe('1.0.0.2');
    env.fake.release();
    const done = await running;
    expect(done.project.lastPack?.version).toBe('1.0.0.2');
    expect((await env.service.pack('bg3', id, output())).report.version).toBe('1.0.0.3');
  });

  it('установка в MO2: свежий пак, прежние переводы, итог в проекте; MO2 запущен — до сборки', async () => {
    const env = setup({ gamePath: await fakeGame() });
    env.setPrevious(['DIQ_RU']);
    const id = await prepared(env);
    const progress = { signal: new AbortController().signal, onProgress: () => undefined };

    env.setRunning(['ModOrganizer.exe']);
    await expect(env.service.install('bg3', id, progress)).rejects.toMatchObject({
      code: 'FILE_LOCKED',
      details: { reason: 'mo2-running' },
    });
    expect(env.packs).toHaveLength(0);

    env.setRunning([]);
    const done = await env.service.install('bg3', id, progress);
    const input = env.installs[0];
    if (input === undefined) throw new Error('install was not called');
    expect(input).toMatchObject({
      profile: 'Main',
      mod: done.project.pack.name,
      version: '1.0.0.1',
      previous: ['DIQ_RU'],
      pakName: `${done.project.pack.folder}.pak`,
    });
    expect(input.instance.dir).toBe(instanceDir());
    expect(env.packs[0]?.outputPath).toMatch(/pack\.zip$/);
    expect(done.install).toMatchObject({ order: 'added', disabled: ['DIQ_RU'] });
    expect(done.project.installed).toMatchObject({
      version: '1.0.0.1',
      mod: done.project.pack.name,
    });
    expect(done.project.lastPack?.version).toBe('1.0.0.1');

    // Обычная сборка после установки не стирает её.
    const packed = await env.service.pack('bg3', id, output());
    expect(packed.project).toMatchObject({
      lastPack: { version: '1.0.0.2' },
      installed: { version: '1.0.0.1' },
    });
  });
});

describe('перевод сборок: паспорт перевода', () => {
  const UUID = '0f1e2d3c-4b5a-4968-8776-655443322110';
  const passport = (patch: Partial<ModpackPassport> = {}): ModpackPassport => ({
    format: 'ultima-modpack-translation',
    version: 1,
    language: 'ru',
    modpack: 'DIQ',
    pack: { name: 'DIQ_RU', folder: 'DIQ_RU', uuid: UUID, build: 4, revision: 148 },
    author: 'Anick',
    createdAt: '2026-12-15T09:00:00.000Z',
    engines: ['google'],
    entries: [
      ['h1', '#One', 'One', 'Один', 'manual', -1, 10],
      ['h2', '#Old two', 'Old two', 'Старое два', 'ai', 0, 10],
      ['gone', '#x', 'x', 'икс', 'ai', 0, 10],
    ],
    ...patch,
  });
  async function project(env: ReturnType<typeof setup>) {
    await instance();
    await env.service.setSource('bg3', instanceDir());
    return (await env.service.create('bg3', 'Main', 'ru')).id;
  }
  const output = () => ({
    outputPath: join(temp.dir, 'out', 'pack.zip'),
    signal: new AbortController().signal,
    onProgress: () => undefined,
  });

  it('новый проект продолжает перевод из сборки: имя, папка, UUID, номер и строки', async () => {
    const env = setup({ gamePath: await fakeGame() });
    env.setUnits([unit('h1', 'One'), unit('h2', 'Two')]);
    env.setPassports([{ mod: 'DIQ_RU', passport: passport() }]);
    const id = await project(env);
    const scanned = await env.service.scan('bg3', id, operation());
    expect(scanned.pack).toEqual({ name: 'DIQ_RU', folder: 'DIQ_RU', revision: 148, build: 4 });
    expect(scanned.scan?.continued).toEqual({
      name: 'DIQ_RU',
      version: '1.0.148.4',
      author: 'Anick',
      imported: 2,
      adopted: true,
    });
    // Английский второй строки с тех пор изменился: перевод под прежний текст — в очередь.
    expect(scanned.progress).toMatchObject({ translated: 1, changed: 1 });
    const records = await env.journal(id).load();
    expect(records.get('h1')).toMatchObject({ t: 'Один', o: 'manual' });
    expect(records.get('h2')).toMatchObject({ t: 'Старое два', s: 'Old two', e: 'google' });
    expect(records.has('gone')).toBe(false);

    await env.service.pack('bg3', id, output());
    const input = env.packs[0];
    expect(input?.pack).toMatchObject({ uuid: UUID, name: 'DIQ_RU', build: 5, revision: 148 });
    expect(input?.passport.pack).toMatchObject({ uuid: UUID, build: 5, revision: 148 });
    expect(input?.passport.entries.map((entry) => [entry[0], entry[3]])).toEqual([
      ['h1', 'Один'],
      ['h2', 'Старое два'],
    ]);
  });

  it('свой UUID — берутся строки новее своих; чужой перевод собранный проект не меняет', async () => {
    const env = setup({ gamePath: await fakeGame() });
    env.setUnits([unit('h1', 'One')]);
    const id = await project(env);
    await env.service.scan('bg3', id, operation());
    await env.service.pack('bg3', id, output());
    const own = env.packs[0]?.pack.uuid ?? '';

    env.setPassports([{ mod: 'Other', passport: passport() }]);
    const foreign = await env.service.scan('bg3', id, operation());
    expect(foreign.scan?.continued).toBeNull();
    expect(foreign.pack).toMatchObject({ build: 1 });
    expect((await env.journal(id).load()).has('h1')).toBe(false);

    const later = Date.now() + 60_000;
    const mine = passport({
      pack: { name: 'Main_RU', folder: 'Main_RU', uuid: own, build: 7, revision: null },
      entries: [['h1', '#One', 'One', 'Один, правка автора', 'manual', -1, later]],
    });
    env.setPassports([{ mod: 'Main_RU', passport: mine }]);
    const merged = await env.service.scan('bg3', id, operation());
    expect(merged.scan?.continued).toMatchObject({ imported: 1, adopted: false });
    expect(merged.pack.build).toBe(7);
    expect((await env.journal(id).load()).get('h1')?.t).toBe('Один, правка автора');
    // Тот же паспорт ещё раз — нечего брать.
    expect((await env.service.scan('bg3', id, operation())).scan?.continued?.imported).toBe(0);
  });

  it('имя и ревизия пака; после переименования прежний мод выключается при установке', async () => {
    const env = setup({ gamePath: await fakeGame() });
    const id = await project(env);
    await env.service.scan('bg3', id, operation());
    const named = await env.service.configure('bg3', id, { name: 'DIQ_RU', revision: 148 });
    expect(named.pack).toMatchObject({ name: 'DIQ_RU', folder: 'DIQ_RU', revision: 148 });

    const progress = { signal: new AbortController().signal, onProgress: () => undefined };
    await env.service.install('bg3', id, progress);
    await env.service.configure('bg3', id, { name: 'DIQ RU', revision: 149 });
    await env.service.install('bg3', id, progress);
    expect(env.installs.map((item) => [item.mod, item.previous])).toEqual([
      ['DIQ_RU', []],
      ['DIQ RU', ['DIQ_RU']],
    ]);
    expect(env.packs[1]?.pack).toMatchObject({ folder: 'DIQ_RU', revision: 149 });
  });
});

describe('перевод сборок: папка с паками', () => {
  async function folder(...segments: string[]) {
    const dir = join(temp.dir, ...segments);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'a.pak'), 'pak');
    return dir;
  }

  it('проект на папку: скан, пак, другая папка той же истории; в MO2 не ставится', async () => {
    const env = setup({ gamePath: await fakeGame() });
    const dir = await folder('DIQ 149');
    const project = await env.service.addFolder('bg3', dir, 'ru');
    expect(project).toMatchObject({
      kind: 'folder',
      name: 'DIQ 149',
      instance: dir,
      profile: '',
      pack: { name: 'DIQ 149_RU' },
    });
    expect((await env.service.addFolder('bg3', dir, 'ru')).id).toBe(project.id);

    const scanned = await env.service.scan('bg3', project.id, operation());
    expect(scanned.scan?.strings).toBe(2);
    expect(env.scans[0]?.profile).toMatchObject({
      name: 'DIQ 149',
      mods: [{ name: 'a', nameFromMeta: true, category: null }],
    });
    const progress = { signal: new AbortController().signal, onProgress: () => undefined };
    await expect(env.service.install('bg3', project.id, progress)).rejects.toMatchObject({
      code: 'NOT_SUPPORTED',
      details: { reason: 'folder-source' },
    });
    await env.service.pack('bg3', project.id, {
      ...progress,
      outputPath: join(temp.dir, 'out', 'pack.zip'),
    });
    expect(env.packs[0]?.pack).toMatchObject({ name: 'DIQ 149_RU', build: 1 });

    const next = await folder('DIQ 150');
    const moved = await env.service.relocate('bg3', project.id, next);
    expect(moved).toMatchObject({ id: project.id, instance: next, pack: { build: 1 } });
    await expect(
      env.service.relocate('bg3', project.id, join(temp.dir, 'nope')),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', details: { reason: 'no-folder' } });
    expect((await env.service.list('bg3')).filter((item) => item.kind === 'folder')).toHaveLength(
      1,
    );
  });

  it('папка Mods под Vortex — имя проекта по папке над ней', async () => {
    const env = setup({ gamePath: await fakeGame() });
    const dir = await folder('Larian Studios', "Baldur's Gate 3", 'Mods');
    expect((await env.service.addFolder('bg3', dir, 'ru')).name).toBe("Baldur's Gate 3");
  });
});

describe('перевод сборок: правка строк', () => {
  it('правка человека, замечания разметки, пустое поле — снова в очереди, чужой ключ — NOT_FOUND', async () => {
    const env = setup({ gamePath: await fakeGame() });
    env.setUnits([
      unit('a', 'Deals <LSTag Tooltip="D">damage</LSTag>'),
      { ...unit('n', 'Mod text'), native: { text: 'Текст мода', version: '1', mod: 0 } },
    ]);
    await instance();
    await env.service.setSource('bg3', instanceDir());
    const { id } = await env.service.create('bg3', 'Main', 'ru');
    await env.service.scan('bg3', id, operation());

    const broken = await env.service.edit('bg3', id, 'a', 'Наносит урон');
    expect(broken.row).toMatchObject({
      state: 'translated',
      origin: 'manual',
      translation: 'Наносит урон',
      issues: ['markup'],
    });
    expect(broken.project.progress).toMatchObject({ translated: 1, native: 1, todo: 0 });
    const fixed = await env.service.edit(
      'bg3',
      id,
      'a',
      'Наносит <LSTag Tooltip="D">урон</LSTag>\r\n',
    );
    expect(fixed.row).toMatchObject({
      translation: 'Наносит <LSTag Tooltip="D">урон</LSTag>\n',
      issues: [],
    });
    const before = (await env.journal(id).load()).get('a');
    await env.service.edit('bg3', id, 'a', 'Наносит <LSTag Tooltip="D">урон</LSTag>\n');
    expect((await env.journal(id).load()).get('a')).toBe(before);

    // Перевод мода правится как любой другой: правка главнее.
    expect((await env.service.edit('bg3', id, 'n', 'Мой текст')).row).toMatchObject({
      state: 'translated',
      origin: 'manual',
    });
    const cleared = await env.service.edit('bg3', id, 'n', '  ');
    expect(cleared.row).toMatchObject({ state: 'todo', translation: null });
    // Новый скан строку не заполняет переводом мода: человек вернул её в очередь.
    const rescanned = await env.service.scan('bg3', id, operation());
    expect(rescanned.progress).toMatchObject({ todo: 1, native: 0 });

    await expect(env.service.edit('bg3', id, 'nope', 'x')).rejects.toMatchObject({
      code: 'NOT_FOUND',
      details: { reason: 'no-key' },
    });
  });
});

describe('перевод сборок: удаление проекта', () => {
  it('удаляет данные проекта; занят — CONFLICT; профиль можно просканировать заново', async () => {
    const env = setup({ gamePath: await fakeGame() });
    await instance();
    await env.service.setSource('bg3', instanceDir());
    const { id } = await env.service.create('bg3', 'Main', 'ru');
    await env.service.scan('bg3', id, operation());
    await env.service.edit('bg3', id, 'h1', 'Один');

    env.hold();
    const scanning = env.service.scan('bg3', id, operation());
    await env.reached();
    await expect(env.service.remove('bg3', id)).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { operation: 'scan' },
    });
    env.release();
    await scanning;

    await env.service.remove('bg3', id);
    expect(await env.service.list('bg3')).toEqual([]);
    const dir = join(temp.dir, 'data', 'workspace', 'BG3', 'modpacks');
    expect(await readdir(dir)).toEqual([]);
    await expect(env.service.remove('bg3', id)).rejects.toMatchObject({ code: 'NOT_FOUND' });

    // Заново — с нуля: новый проект, журнал пуст.
    const again = await env.service.create('bg3', 'Main', 'ru');
    expect(again.id).not.toBe(id);
    expect((await env.service.scan('bg3', again.id, operation())).progress).toMatchObject({
      translated: 0,
      todo: 2,
    });
  });
});
