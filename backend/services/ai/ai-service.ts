// Локальный ИИ: Ollama и модели. Порядок (решение владельца): Ollama уже отвечает — ULTIMA
// подключается к ней и никогда её не выключает; установлена, но не запущена — ULTIMA сама
// запускает `ollama serve` и при выходе останавливает только этот процесс (в 1.x
// `taskkill /im ollama.exe` убивал и чужую Ollama — SEC-11); нет — ставит официальную
// Ollama в папку данных, как 1.x («Ollama Core»).
// Ставится архив `ollama-windows-amd64.zip` из релиза GitHub — Ollama выпускает его для
// встраивания в приложения: только `ollama.exe` и библиотеки, без приложения в трее, его окна,
// ярлыков и автозагрузки. SHA-256 — из того же релиза, у всех exe дополнительно проверяется
// подпись (SEC-5). Сервер такой Ollama запускает только ULTIMA: скрыто и со своими настройками.
// Исключение из «никогда не выключает» — своя Ollama из установщика (1.x и ранние 2.0), см.
// `tidy`. Удаляет ULTIMA только свою Ollama; Ollama, которую поставил пользователь, — нет.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { access, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { findCatalogModel, LOCAL_MODELS, type AiStatus } from '@shared/ai';
import { extractZip } from '../../core/archive';
import { renameWithRetry } from '../../core/atomic';
import { AppError, isAppError, throwIfAborted } from '../../core/errors';
import { isInside } from '../../core/fs-safe';
import { detectGpu, type GpuInfo } from '../../core/gpu';
import type { Logger } from '../../core/log-types';
import type { Downloader } from '../../core/net/download';
import { runProcess } from '../../core/process';
import type { OperationOptions } from '../projects/project-service';
import { ollamaSlots, type Fetch, type OllamaClient } from './ollama-client';

export interface AiService {
  /** При запуске приложения: свою Ollama из установщика — к виду архивной (`tidy`). Не падает. */
  prepare(): Promise<void>;
  status(): Promise<AiStatus>;
  /** Запустить установленную Ollama (если не отвечает). */
  start(): Promise<AiStatus>;
  install(operation: OperationOptions): Promise<AiStatus>;
  /** Скачать модель каталога. */
  pull(modelId: string, operation: OperationOptions): Promise<AiStatus>;
  remove(name: string): Promise<AiStatus>;
  /** Удалить свою Ollama; `models` — сначала удалить все скачанные модели. */
  uninstall(options: { models: boolean }): Promise<AiStatus>;
  /**
   * Остановить Ollama, которую запустила ULTIMA. Синхронно: вызывается из `will-quit`, где
   * асинхронная работа не успевает завершиться.
   */
  shutdown(): void;
}

export interface AiServiceOptions {
  client: OllamaClient;
  /** Для запроса релиза Ollama на GitHub. */
  fetch: Fetch;
  downloader: Downloader;
  log: Logger;
  /** Папка данных приложения: своя Ollama ставится в `Ollama Core`. */
  userData: string;
  tempDir: string;
  /** Где ещё может лежать Ollama: копия 1.x, официальная установка. */
  env: NodeJS.ProcessEnv;
}

const OWN_DIR = 'Ollama Core';
/** Деинсталлятор Inno Setup: он есть у своей Ollama, поставленной установщиком (1.x, ранние 2.0). */
const UNINSTALLER = 'unins000.exe';
/** Приложение Ollama в трее — тоже только у Ollama из установщика. */
const TRAY_APP = 'ollama app.exe';
/** Процессы Ollama: приложение в трее, сервер и модель (llama-server). */
const PROCESS_NAMES = ['ollama app', 'ollama', 'llama-server'];
const START_TIMEOUT_MS = 30_000;
const RELEASE_URL = 'https://api.github.com/repos/ollama/ollama/releases/latest';
/** Ollama для встраивания: сервер, CUDA и Vulkan. */
const PACKAGE = 'ollama-windows-amd64.zip';
/** Библиотеки ROCm для видеокарт AMD; без них Ollama работает на AMD через Vulkan. */
const ROCM_PACKAGE = 'ollama-windows-amd64-rocm.zip';
const RELEASE_ASSET =
  /^https:\/\/github\.com\/ollama\/ollama\/releases\/download\/v[\w.-]+\/ollama-windows-amd64(?:-rocm)?\.zip$/;
/** Архив весит 1,7 ГБ (v0.40): на медленной сети он качается дольше общего предела загрузчика. */
const DOWNLOAD_TIMEOUT_MS = 3 * 60 * 60_000;
/** Распакованная Ollama — 2,3 ГБ (v0.40); запас на рост библиотек CUDA. */
const UNPACKED_LIMIT = 8 * 1024 ** 3;

interface Package {
  name: string;
  url: string;
  sha256: string;
  size: number;
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Окружение `ollama serve`, который запускает ULTIMA; переменные только у этого процесса.
 * Скорость и память — из аудита; слоты: несколько строк переводятся сразу (OLLAMA_SLOTS, замер
 * там же). HTTP/2 у клиента Go выключен: через VPN (туннель Happ у владельца, декабрь 2026)
 * модели с Hugging Face по HTTP/2 шли 0,3–0,8 МБ/с, по HTTP/1.1 — 25–46 МБ/с. Ollama качает
 * 16 частями сразу, отдельные соединения ей не мешают.
 */
export function ownServerEnv(base: NodeJS.ProcessEnv, vramBytes: number | null): NodeJS.ProcessEnv {
  return {
    ...base,
    OLLAMA_HOST: '127.0.0.1:11434',
    OLLAMA_FLASH_ATTENTION: '1',
    OLLAMA_KV_CACHE_TYPE: 'q8_0',
    OLLAMA_NUM_PARALLEL: String(ollamaSlots(vramBytes)),
    GODEBUG: [base.GODEBUG, 'http2client=0']
      .filter((item) => item !== undefined && item !== '')
      .join(','),
  };
}

/** Массив записей из JSON PowerShell; не JSON или не массив — пусто. */
function parseList(text: string): Record<string, unknown>[] {
  try {
    const parsed: unknown = JSON.parse(text);
    return Array.isArray(parsed)
      ? parsed.filter(
          (item): item is Record<string, unknown> => typeof item === 'object' && item !== null,
        )
      : [];
  } catch {
    return [];
  }
}

export function createAiService(options: AiServiceOptions): AiService {
  const { client, log } = options;
  let managed: ChildProcess | null = null;
  let gpu: Promise<GpuInfo | null> | null = null;
  let tidied: Promise<void> | null = null;

  /** Папки, куда Ollama ставила ULTIMA: своя и копия 1.x. */
  function ownDirs(): string[] {
    const list = [join(options.userData, OWN_DIR)];
    if (options.env.APPDATA !== undefined) list.push(join(options.env.APPDATA, 'ULTIMA', OWN_DIR));
    return [...new Set(list)];
  }

  const isOwnPath = (path: string) => ownDirs().some((dir) => isInside(dir, path));

  /** Где искать ollama.exe: своя копия, копия 1.x, официальная установка. */
  function candidates(): string[] {
    const list = ownDirs().map((dir) => join(dir, 'ollama.exe'));
    if (options.env.LOCALAPPDATA !== undefined) {
      list.push(join(options.env.LOCALAPPDATA, 'Programs', 'Ollama', 'ollama.exe'));
    }
    return [...new Set(list)];
  }

  /** Своя Ollama — папка ULTIMA с ollama.exe: её можно удалить. */
  async function ownInstall(): Promise<string | null> {
    for (const dir of ownDirs()) if (await exists(join(dir, 'ollama.exe'))) return dir;
    return null;
  }

  /** Ярлык, который приложение Ollama в трее при первом запуске кладёт в автозагрузку. */
  function startupShortcut(): string | null {
    const appData = options.env.APPDATA;
    if (appData === undefined) return null;
    return join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'Ollama.lnk');
  }

  /** PowerShell с выводом в UTF-8: пути с кириллицей в имени пользователя не портятся. */
  async function powershell(
    script: string,
    env: Record<string, string> = {},
    timeoutMs = 60_000,
  ): Promise<string> {
    const result = await runProcess(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-Command',
        `[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); ${script}`,
      ],
      { env: { ...options.env, ...env }, timeoutMs },
    );
    return result.stdout.trim();
  }

  /**
   * Процессы Ollama из своих папок: запущенные не этой ULTIMA (её сервер останавливает
   * `stopOwnServer`). Приложение в трее — первым, иначе оно снова поднимет сервер.
   */
  async function ownProcesses(dirs: readonly string[]): Promise<{ id: number; name: string }[]> {
    if (process.platform !== 'win32') return [];
    const names = PROCESS_NAMES.map((name) => `'${name}'`).join(',');
    const text = await powershell(
      `ConvertTo-Json -Compress -InputObject @(Get-Process -Name ${names} -ErrorAction SilentlyContinue | ForEach-Object { @{ id = $_.Id; name = $_.ProcessName; path = [string]$_.Path } })`,
    );
    const found: { id: number; name: string }[] = [];
    for (const { id, name, path } of parseList(text)) {
      if (typeof id !== 'number' || typeof name !== 'string' || typeof path !== 'string') continue;
      if (path !== '' && dirs.some((dir) => isInside(dir, path))) found.push({ id, name });
    }
    return found.sort((a, b) => PROCESS_NAMES.indexOf(a.name) - PROCESS_NAMES.indexOf(b.name));
  }

  async function stopProcesses(list: readonly { id: number; name: string }[]): Promise<void> {
    if (list.length === 0) return;
    log.info('ollama: stopping own processes', { processes: list });
    await runProcess(
      'taskkill',
      ['/T', '/F', ...list.flatMap((item) => ['/PID', String(item.id)])],
      {
        timeoutMs: 30_000,
      },
    ).catch(() => undefined);
  }

  /**
   * Своя Ollama из установщика Ollama (1.x и ранние 2.0): установщик сам запускает её
   * приложение в трее, а оно кладёт ярлык в автозагрузку, показывает окно и поднимает сервер
   * без настроек ULTIMA (параллельные слоты, flash attention, кэш q8). Раз за запуск: убираем
   * ярлык, если он ведёт в нашу папку, а процессы из нашей папки заменяем своим
   * `ollama serve`. Ollama, которую поставил пользователь, не трогаем.
   */
  async function tidy(): Promise<void> {
    if (process.platform !== 'win32') return;
    const link = startupShortcut();
    if (link !== null && (await exists(link))) {
      const target = await powershell(
        '(New-Object -ComObject WScript.Shell).CreateShortcut($env:ULTIMA_FILE).TargetPath',
        { ULTIMA_FILE: link },
      );
      if (target !== '' && isOwnPath(target)) {
        await rm(link, { force: true });
        log.info('ollama: removed own autostart', { target });
      }
    }
    if (managed !== null || (await ownInstall()) === null) return;
    // Сервер из нашей папки, запущенный не нами: приложением в трее или прошлым запуском
    // ULTIMA, которая не успела его остановить. Пусто и окна в трее нет — проверять нечего.
    const tray = await Promise.all(ownDirs().map((dir) => exists(join(dir, TRAY_APP))));
    if (!tray.includes(true) && (await client.version()) === null) return;
    const running = await ownProcesses(ownDirs());
    if (running.length === 0) return;
    await stopProcesses(running);
    const until = Date.now() + 10_000;
    while ((await client.version()) !== null && Date.now() < until) await sleep(300);
    await launch();
  }

  function tidyOnce(): Promise<void> {
    tidied ??= tidy().catch((error: unknown) => {
      log.warn('ollama: tidy failed', {
        message: error instanceof Error ? error.message : String(error),
      });
    });
    return tidied;
  }

  /**
   * Остановить Ollama, которую запустила ULTIMA: только этот процесс и его дочерние (runner
   * моделей), не все ollama.exe.
   */
  function stopOwnServer(): void {
    const child = managed;
    managed = null;
    if (child === null || child.exitCode !== null || child.pid === undefined) return;
    log.info('ollama: stopping own server', { pid: child.pid });
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
      });
    } else {
      child.kill('SIGKILL');
    }
  }

  async function findExe(): Promise<string | null> {
    for (const path of candidates()) if (await exists(path)) return path;
    return null;
  }

  async function snapshot(): Promise<AiStatus> {
    gpu ??= detectGpu({ tempDir: options.tempDir });
    const [version, card] = await Promise.all([client.version(), gpu]);
    const running = version !== null;
    const installed = running ? await client.tags().catch(() => []) : [];
    return {
      server: running ? 'running' : (await findExe()) !== null ? 'stopped' : 'missing',
      version: version === '' ? null : version,
      managed: running && managed !== null && managed.exitCode === null,
      removable: (await ownInstall()) !== null,
      gpu: card,
      installed,
    };
  }

  async function status(): Promise<AiStatus> {
    await tidyOnce();
    return snapshot();
  }

  async function waitForServer(child: ChildProcess | null): Promise<void> {
    const until = Date.now() + START_TIMEOUT_MS;
    while (Date.now() < until) {
      if ((await client.version()) !== null) return;
      if (child !== null && child.exitCode !== null) {
        throw new AppError('INTERNAL', 'Ollama exited during start', { code: child.exitCode });
      }
      await sleep(300);
    }
    throw new AppError('NETWORK', 'Ollama did not start in time');
  }

  /** Запуск без `tidy`: его зовёт и сам `tidy`. */
  async function launch(): Promise<AiStatus> {
    if ((await client.version()) !== null) return snapshot();
    const exe = await findExe();
    if (exe === null)
      throw new AppError('NOT_FOUND', 'Ollama is not installed', { reason: 'no-ollama' });
    gpu ??= detectGpu({ tempDir: options.tempDir });
    const card = await gpu;
    const child = spawn(exe, ['serve'], {
      env: ownServerEnv(options.env, card?.vramBytes ?? null),
      stdio: 'ignore',
      windowsHide: true,
    });
    child.once('error', (error) => log.warn('ollama: spawn failed', { message: error.message }));
    managed = child;
    log.info('ollama: started', { exe, pid: child.pid });
    await waitForServer(child);
    return snapshot();
  }

  async function start(): Promise<AiStatus> {
    await tidyOnce();
    return launch();
  }

  /** Архивы последнего релиза: адрес, размер и SHA-256 — из ответа GitHub. */
  async function latestRelease(): Promise<{
    version: string;
    core: Package;
    rocm: Package | null;
  }> {
    const response = await options.fetch(RELEASE_URL, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new AppError('NETWORK', `GitHub answered ${response.status}`);
    const release = (await response.json()) as {
      tag_name?: unknown;
      assets?: {
        name?: unknown;
        size?: unknown;
        digest?: unknown;
        browser_download_url?: unknown;
      }[];
    };
    const pick = (name: string): Package | null => {
      const asset = release.assets?.find((item) => item.name === name);
      const digest =
        typeof asset?.digest === 'string'
          ? /^sha256:([0-9a-f]{64})$/i.exec(asset.digest)?.[1]
          : undefined;
      const url = asset?.browser_download_url;
      if (
        asset === undefined ||
        digest === undefined ||
        typeof url !== 'string' ||
        !RELEASE_ASSET.test(url) ||
        typeof asset.size !== 'number'
      ) {
        return null;
      }
      return { name, url, sha256: digest, size: asset.size };
    };
    const core = pick(PACKAGE);
    if (core === null) throw new AppError('INTEGRITY', 'Ollama release has no verifiable package');
    return {
      version: typeof release.tag_name === 'string' ? release.tag_name : '',
      core,
      rocm: pick(ROCM_PACKAGE),
    };
  }

  /** Подписи Authenticode всех exe в папке: каждый подписан, подписант — Ollama. */
  async function verifySignatures(dir: string): Promise<void> {
    const text = await powershell(
      "ConvertTo-Json -Compress -InputObject @(Get-ChildItem -LiteralPath $env:ULTIMA_DIR -Recurse -File -Filter '*.exe' | ForEach-Object { $s = Get-AuthenticodeSignature -LiteralPath $_.FullName; @{ file = $_.Name; status = $s.Status.ToString(); subject = [string]$s.SignerCertificate.Subject } })",
      { ULTIMA_DIR: dir },
      5 * 60_000,
    );
    const files = parseList(text).map((item) => ({
      file: typeof item.file === 'string' ? item.file : '',
      status: typeof item.status === 'string' ? item.status : null,
      subject: typeof item.subject === 'string' ? item.subject : '',
    }));
    const bad = files.find((item) => item.status !== 'Valid' || !/Ollama/i.test(item.subject));
    if (bad !== undefined || !files.some((item) => item.file.toLowerCase() === 'ollama.exe')) {
      throw new AppError('INTEGRITY', 'Ollama signature is not valid', {
        file: bad?.file ?? 'ollama.exe',
        status: bad?.status ?? null,
      });
    }
  }

  /** Готовая папка — на место; свежие exe ненадолго держит антивирус. */
  async function moveInto(from: string, to: string): Promise<void> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        await renameWithRetry(from, to);
        return;
      } catch (error) {
        if (!isAppError(error) || error.code !== 'FILE_LOCKED' || attempt >= 10) throw error;
        await sleep(1000);
      }
    }
  }

  return {
    prepare: tidyOnce,
    status,
    start,

    async install(operation) {
      if ((await client.version()) !== null || (await findExe()) !== null) return start();
      const release = await latestRelease();
      gpu ??= detectGpu({ tempDir: options.tempDir });
      const card = await gpu;
      const amd = /AMD|Radeon/i.test(card?.name ?? '');
      const packages = [release.core, ...(amd && release.rocm !== null ? [release.rocm] : [])].map(
        (item) => ({ ...item, file: join(options.tempDir, item.name) }),
      );
      const total = packages.reduce((sum, item) => sum + item.size, 0);
      // Распаковка — во временную папку: пока подписи не проверены, ollama.exe не на месте и
      // запустить его нельзя; прерванная установка не выглядит установленной.
      const staging = join(options.tempDir, 'ollama-core');
      const target = join(options.userData, OWN_DIR);
      log.info('ollama: installing', {
        version: release.version,
        packages: packages.map((item) => item.name),
        size: total,
      });
      try {
        let offset = 0;
        for (const item of packages) {
          const at = offset;
          await options.downloader.download({
            url: item.url,
            destination: item.file,
            sha256: item.sha256,
            sizeBytes: item.size,
            totalTimeoutMs: DOWNLOAD_TIMEOUT_MS,
            signal: operation.signal,
            onProgress: (done) => operation.onProgress('download', at + done, total),
          });
          offset += item.size;
        }
        await rm(staging, { recursive: true, force: true });
        offset = 0;
        for (const item of packages) {
          const at = offset;
          // Прогресс распаковки — в долях архива, чтобы оба архива шли одной полосой.
          await extractZip(item.file, staging, {
            signal: operation.signal,
            limits: { maxTotalBytes: UNPACKED_LIMIT },
            onProgress: (bytes, all) =>
              operation.onProgress(
                'extract',
                at + Math.round((bytes / Math.max(all, 1)) * item.size),
                total,
              ),
          });
          await rm(item.file, { force: true });
          offset += item.size;
        }
        // Без байтов: полоса бежит, пока идёт проверка.
        operation.onProgress('verify', 0, 0);
        await verifySignatures(staging);
        throwIfAborted(operation.signal);
        // В «Ollama Core» нет ollama.exe (иначе установка не нужна): там только остатки.
        await rm(target, { recursive: true, force: true });
        await mkdir(options.userData, { recursive: true });
        await moveInto(staging, target);
      } finally {
        await Promise.all([
          ...packages.map((item) => rm(item.file, { force: true })),
          rm(staging, { recursive: true, force: true }),
        ]).catch(() => undefined);
      }
      operation.onProgress('start', 0, 0);
      return start();
    },

    async pull(modelId, operation) {
      const model = LOCAL_MODELS.find((item) => item.id === modelId);
      if (model === undefined) throw new AppError('VALIDATION', 'Unknown model', { modelId });
      if ((await client.version()) === null) await start();
      log.info('ollama: pulling', { model: model.ollama });
      try {
        await client.pull(
          model.ollama,
          (done, total) => operation.onProgress('download', done, total),
          operation.signal,
        );
      } catch (error) {
        if (operation.signal.aborted) throw new AppError('ABORTED', 'Download cancelled');
        throw new AppError(
          'NETWORK',
          'Model download failed',
          { model: model.id },
          { cause: error },
        );
      }
      return status();
    },

    async remove(name) {
      const installed = await client.tags();
      if (!installed.some((model) => model.name === name)) {
        throw new AppError('NOT_FOUND', 'Model is not installed');
      }
      await client.remove(name);
      log.info('ollama: removed', { model: name, catalog: findCatalogModel(name)?.id ?? null });
      return status();
    },

    async uninstall({ models }) {
      const dir = await ownInstall();
      if (dir === null) {
        throw new AppError('NOT_FOUND', 'Ollama was not installed by ULTIMA', {
          reason: 'not-own',
        });
      }
      if (models) {
        if ((await client.version()) === null) await start();
        const installed = await client.tags();
        for (const model of installed) await client.remove(model.name);
        log.info('ollama: removed all models', { count: installed.length });
      }
      stopOwnServer();
      // И то, что запущено из этой папки не нами: приложение в трее, сервер прошлого запуска.
      await stopProcesses(await ownProcesses([dir]));
      log.info('ollama: uninstalling', { dir });
      const exe = join(dir, 'ollama.exe');
      let code: number | null = null;
      if (await exists(join(dir, UNINSTALLER))) {
        // Ollama из установщика: его деинсталлятор убирает ещё PATH, ярлыки и запись
        // в «Приложениях». Работу он доделывает из своей копии: ждём, пока исчезнет ollama.exe.
        const result = await runProcess(
          join(dir, UNINSTALLER),
          ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART'],
          { timeoutMs: 5 * 60_000 },
        );
        code = result.exitCode;
        const until = Date.now() + 60_000;
        while ((await exists(exe)) && Date.now() < until) await sleep(500);
      }
      // Архивная Ollama — просто папка; у установщика здесь остаются журналы и пустые папки.
      await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }).catch(
        () => undefined,
      );
      if (await exists(exe)) {
        throw new AppError('INTERNAL', 'Ollama was not uninstalled', { code });
      }
      log.info('ollama: uninstalled', { models });
      return status();
    },

    shutdown: stopOwnServer,
  };
}
