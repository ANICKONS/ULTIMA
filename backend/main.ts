// Точка входа main-процесса: порядок запуска и сборка зависимостей.
// Бизнес-логики здесь нет — только создание сервисов и передача их друг другу.
import { join } from 'node:path';
import {
  app,
  dialog,
  ipcMain,
  net,
  powerSaveBlocker,
  safeStorage,
  session,
  shell,
  type BrowserWindow,
} from 'electron';
import { APP_ENTRY_URL, APP_NAME, APP_ORIGIN } from '@shared/app';
import { buildContentSecurityPolicy } from './app/csp';
import { installProcessErrorHandlers, watchRendererCrashes } from './app/lifecycle';
import { originOf } from './app/navigation';
import { registerAppScheme, serveRenderer } from './app/protocol';
import { hardenSession, installWebContentsSecurity } from './app/security';
import { configureUserData } from './app/user-data';
import { createMainWindow, guardDevTools } from './app/window';
import { getLogger, initLogging } from './core/logger';
import { createDownloader } from './core/net/download';
import { runEvalMode } from './eval/eval-mode';
import { OperationRegistry } from './core/operations';
import { createAppPaths, prepareAppDirectories } from './core/paths';
import { createRateLimiter } from './core/rate-limit';
import { isProcessRunning } from './core/running';
import { createSteamLocator } from './core/steam';
import { createRegistryReader } from './core/winreg';
import { createGameRegistry } from './games/registry';
import { createEventPublisher } from './ipc/events';
import { createSenderGuard } from './ipc/guards';
import { registerAiHandlers } from './ipc/handlers/ai';
import { registerAccountHandlers } from './ipc/handlers/account';
import { registerAppHandlers } from './ipc/handlers/app';
import { registerCloudHandlers } from './ipc/handlers/cloud';
import { registerDictionaryHandlers } from './ipc/handlers/dictionary';
import { registerUpdateHandlers } from './ipc/handlers/updates';
import { registerGameHandlers } from './ipc/handlers/games';
import { registerLogHandlers } from './ipc/handlers/log';
import { registerModpackHandlers } from './ipc/handlers/modpacks';
import { registerOpHandlers } from './ipc/handlers/op';
import { registerProjectHandlers } from './ipc/handlers/projects';
import { registerSettingsHandlers } from './ipc/handlers/settings';
import { registerTranslationHandlers } from './ipc/handlers/translation';
import { registerWindowHandlers } from './ipc/handlers/window';
import { createIpcRouter } from './ipc/router';
import { createIntegrationService } from './services/integration/integration-service';
import { createModpackService } from './services/modpacks/modpack-service';
import { createModpackStore } from './services/modpacks/modpack-store';
import { createProjectRepository } from './services/projects/project-repository';
import { createSamples } from './services/projects/samples';
import { createAccountService } from './services/account/account-service';
import { createDiscordClient } from './services/account/discord';
import { createDiscordApp } from './services/account/discord-app';
import { createElectronUpdater } from './services/updates/electron-updater';
import { createUpdateService } from './services/updates/update-service';
import { createAiService } from './services/ai/ai-service';
import { createCloudService } from './services/cloud/cloud-service';
import { createSecretStore } from './services/secrets/secret-store';
import { createDictionaryService } from './services/dictionary/dictionary-service';
import { createOllamaClient } from './services/ai/ollama-client';
import { createEngineResolver } from './translation/engine-resolver';
import { createGoogleEngine } from './translation/engines/google';
import { createProjectService } from './services/projects/project-service';
import { createSettingsStore } from './services/settings/settings-store';
import { createToolManager } from './services/tools/tool-manager';

function main(): void {
  // 1. Папка данных — до всего остального: от неё зависят логи и сессия.
  const userDataDir = configureUserData(app, process.env);
  const paths = createAppPaths(userDataDir);
  initLogging({ logsDir: paths.logs, verbose: !app.isPackaged });
  const log = getLogger('app');
  installProcessErrorHandlers(log);

  // Эталонный набор (`npm run eval`, только в разработке): без окна, рядом с открытым приложением.
  const evalSpec = app.isPackaged ? undefined : process.env.ULTIMA_EVAL;

  // 2. Второй экземпляр отдаёт фокус первому и сразу завершается.
  if (evalSpec === undefined && !app.requestSingleInstanceLock()) {
    app.exit(0);
    return;
  }

  log.info(`Starting ${APP_NAME}`, {
    version: app.getVersion(),
    electron: process.versions.electron,
    packaged: app.isPackaged,
    userData: userDataDir,
  });

  // 3. Безопасность — до создания первого окна.
  app.enableSandbox();
  registerAppScheme();
  const devServerUrl = app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL;
  const devServerOrigin = devServerUrl === undefined ? null : originOf(devServerUrl);
  const appOrigin = devServerOrigin ?? APP_ORIGIN;
  const contentSecurityPolicy = buildContentSecurityPolicy(devServerOrigin);
  const validateContracts = !app.isPackaged;
  installWebContentsSecurity(app, { appOrigin, log: getLogger('security') });

  let mainWindow: BrowserWindow | null = null;
  const currentWindow = (): BrowserWindow | null => mainWindow;

  app.on('second-instance', () => {
    if (mainWindow === null) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
  /**
   * Вернуть окно ULTIMA на передний план после входа в Discord или в браузере. Windows не
   * даёт фоновому окну забрать фокус: на миг «поверх всех» (как в 1.x).
   */
  const bringToFront = () => {
    const window = mainWindow;
    if (window === null || window.isDestroyed()) return;
    if (window.isMinimized()) window.restore();
    window.setAlwaysOnTop(true);
    window.focus();
    setTimeout(() => {
      if (!window.isDestroyed()) window.setAlwaysOnTop(false);
    }, 200);
  };
  app.on('window-all-closed', () => {
    app.quit();
  });

  app
    .whenReady()
    .then(async () => {
      await prepareAppDirectories(paths);

      // 4. Сервисы.
      const settings = await createSettingsStore({ userDataDir, log: getLogger('settings') });
      const games = createGameRegistry();
      const operations = new OperationRegistry();
      const downloader = createDownloader({
        // net.fetch учитывает системный прокси и хранилище сертификатов Windows.
        transport: (url, init) => net.fetch(url, init),
        log: getLogger('download'),
      });
      const tools = createToolManager({ paths, downloader, log: getLogger('tools') });
      const ollama = createOllamaClient({ fetch: (url, init) => net.fetch(url, init) });
      const ai = createAiService({
        client: ollama,
        fetch: (url, init) => net.fetch(url, init),
        downloader,
        log: getLogger('ai'),
        userData: userDataDir,
        tempDir: paths.temp,
        env: process.env,
      });
      // Ключи облачных моделей — шифрованием ОС (на Windows DPAPI), только в main.
      const secrets = createSecretStore({
        userDataDir,
        encryptor: {
          available: () => safeStorage.isAsyncEncryptionAvailable(),
          encrypt: (text) => safeStorage.encryptStringAsync(text),
          decrypt: async (data) => (await safeStorage.decryptStringAsync(data)).result,
        },
        log: getLogger('secrets'),
      });
      const account = createAccountService({
        discord: createDiscordClient((url, init) => net.fetch(url, init)),
        // Вход — в приложении Discord, если оно запущено, иначе в системном браузере
        // (RFC 8252): пароль Discord ULTIMA не видит ни там, ни там.
        discordApp: createDiscordApp(),
        secrets,
        openBrowser: (url) => shell.openExternal(url),
        // Автор переводов по умолчанию — имя в Discord, если своё ещё не введено.
        onSignedIn: ({ name }) => {
          bringToFront();
          if (settings.get().translation.author.trim() === '') {
            void settings.update({ translation: { author: name } }).catch(() => undefined);
          }
        },
        log: getLogger('account'),
      });
      const cloud = createCloudService({
        secrets,
        settings,
        fetch: (url, init) => net.fetch(url, init),
        log: getLogger('cloud'),
      });
      const integration = createIntegrationService({
        games,
        settings,
        tools,
        steam: createSteamLocator({ registry: createRegistryReader({ tempDir: paths.temp }) }),
        components: {
          backupsDir: paths.backups,
          dirs: { documents: app.getPath('documents'), home: app.getPath('home') },
          isRunning: isProcessRunning,
        },
        log: getLogger('integration'),
      });
      const dictionary = createDictionaryService({
        games,
        integration,
        tools,
        paths,
        log: getLogger('dictionary'),
      });
      // Пробные моды — в ресурсах установки (в разработке — `resources` в корне проекта).
      const resourcesDir = app.isPackaged
        ? process.resourcesPath
        : join(app.getAppPath(), 'resources');
      const samples = createSamples(join(resourcesDir, 'samples'));
      const projects = createProjectService({
        games,
        repository: createProjectRepository({
          workspaceDir: paths.workspace,
          log: getLogger('projects'),
          isSample: samples.isSample,
        }),
        samples,
        integration,
        tools,
        paths,
        log: getLogger('projects'),
        // В разработке ULTIMA_LOCALAPPDATA подменяет папку данных игр: e2e не трогает настоящую игру.
        localAppData:
          (!app.isPackaged && process.env.ULTIMA_LOCALAPPDATA) ||
          (process.env.LOCALAPPDATA ?? join(app.getPath('home'), 'AppData', 'Local')),
        userDirs: { documents: app.getPath('documents'), home: app.getPath('home') },
        appVersion: app.getVersion(),
      });
      // net.fetch: системный прокси и сертификаты Windows, как у загрузчика инструментов.
      const google = createGoogleEngine({ fetch: (url, init) => net.fetch(url, init) });

      if (evalSpec !== undefined) {
        try {
          const file = await runEvalMode({
            spec: evalSpec,
            limit: Number(process.env.ULTIMA_EVAL_LIMIT) || null,
            outputDir: join(userDataDir, 'eval'),
            games,
            dictionary,
            ai,
            ollama,
            cloud,
            settings,
            google,
            log: getLogger('eval'),
          });
          log.info('eval: report', { file });
        } catch (error) {
          log.error('eval: failed', error);
        } finally {
          ai.shutdown();
          app.exit(0);
        }
        return;
      }

      // 5. IPC.
      const events = createEventPublisher({
        targets: () => (mainWindow === null ? [] : [mainWindow.webContents]),
        log: getLogger('ipc'),
        validate: validateContracts,
      });
      const router = createIpcRouter({
        ipcMain,
        log: getLogger('ipc'),
        validateOutput: validateContracts,
        isTrustedSender: createSenderGuard({
          appOrigin,
          isAppWindow: (id) => mainWindow !== null && mainWindow.webContents.id === id,
        }),
      });
      registerAppHandlers(router, {
        info: {
          name: APP_NAME,
          version: app.getVersion(),
          electron: process.versions.electron,
          chrome: process.versions.chrome,
          node: process.versions.node,
          platform: process.platform,
          packaged: app.isPackaged,
        },
        openExternal: (url) => shell.openExternal(url),
        log: getLogger('security'),
      });
      registerLogHandlers(router, {
        frontendLog: getLogger('frontend'),
        limiter: createRateLimiter({ capacity: 20, refillPerSecond: 1 }),
      });
      registerOpHandlers(router, { operations });
      registerTranslationHandlers(router, {
        games,
        operations,
        events,
        google,
        ollama,
        ai,
        cloud,
        account,
        dictionary,
        projects,
        log: getLogger('translation'),
      });
      registerAiHandlers(router, { ai, operations, events });
      registerCloudHandlers(router, { cloud });
      registerAccountHandlers(router, { account, operations });
      registerDictionaryHandlers(router, {
        dictionary,
        operations,
        events,
        dialog,
        window: currentWindow,
        defaultOutputDir: app.getPath('documents'),
      });
      // Обновления — только у установленной ULTIMA; в разработке — свой адрес для проверки.
      const devUpdateFeed = app.isPackaged ? undefined : process.env.ULTIMA_UPDATE_FEED;
      const updates = createUpdateService({
        updater:
          app.isPackaged || devUpdateFeed !== undefined
            ? createElectronUpdater({
                log: getLogger('updates'),
                ...(devUpdateFeed === undefined
                  ? {}
                  : { dev: { feedUrl: devUpdateFeed, tempDir: paths.temp } }),
              })
            : null,
        current: app.getVersion(),
        auto: () => settings.get().updates.auto,
        log: getLogger('updates'),
      });
      registerUpdateHandlers(router, { updates });
      // Инструменты разработчика: в разработке — всем, в сборке — уровню «разработчик».
      const devToolsAllowed = () => !app.isPackaged || account.tier() === 'developer';
      registerWindowHandlers(router, { window: currentWindow, devToolsAllowed });
      registerSettingsHandlers(router, { settings });
      registerGameHandlers(router, {
        games,
        integration,
        operations,
        events,
        dialog,
        window: currentWindow,
      });
      registerModpackHandlers(router, {
        modpacks: createModpackService({
          games,
          settings,
          store: createModpackStore({
            workspace: (folder) => paths.forGame('workspace', folder),
            log: getLogger('modpacks'),
          }),
          integration,
          tools,
          paths,
          engines: createEngineResolver({ google, ollama, ai, cloud }),
          dictionary,
          projects,
          // Многочасовой перевод: Windows не усыпляет компьютер, пока идёт задача.
          keepAwake: () => {
            const id = powerSaveBlocker.start('prevent-app-suspension');
            return () => powerSaveBlocker.stop(id);
          },
          log: getLogger('modpacks'),
        }),
        operations,
        events,
        account,
        shell,
        defaultOutputDir: app.getPath('documents'),
        dialog,
        window: currentWindow,
      });
      registerProjectHandlers(router, {
        projects,
        games,
        operations,
        events,
        dialog,
        shell,
        window: currentWindow,
        defaultOutputDir: app.getPath('documents'),
      });
      router.assertComplete();
      settings.subscribe((value) => {
        events.publish('settings:changed', value);
      });
      account.subscribe((value) => {
        events.publish('account:changed', value);
      });
      updates.subscribe((value) => {
        events.publish('updates:changed', value);
      });
      // Автообновление только что включили — проверить сразу, не ждать расписания.
      let autoUpdate = settings.get().updates.auto;
      settings.subscribe((value) => {
        if (value.updates.auto && !autoUpdate) void updates.checkInBackground();
        autoUpdate = value.updates.auto;
      });
      updates.start();
      // Своя Ollama из установщика: убрать автозагрузку и окно в трее сразу, а не когда
      // откроют «Локальный ИИ».
      void ai.prepare();
      await account.start();
      app.on('will-quit', () => {
        router.dispose();
        account.dispose();
        updates.dispose();
        // Свою Ollama — остановить; чужую ULTIMA не трогает.
        ai.shutdown();
      });

      // 6. Окно.
      hardenSession(session.defaultSession, {
        log: getLogger('security'),
        devServer:
          devServerOrigin === null ? null : { origin: devServerOrigin, contentSecurityPolicy },
      });
      if (devServerUrl === undefined) {
        serveRenderer({
          rendererDir: join(__dirname, '../renderer'),
          contentSecurityPolicy,
          log: getLogger('protocol'),
        });
      }
      const window = createMainWindow({
        preloadPath: join(__dirname, '../preload/index.js'),
        url: devServerUrl ?? APP_ENTRY_URL,
        // Включены всегда, но в сборке открываются только у разработчика (ниже).
        devTools: true,
        log: getLogger('window'),
      });
      mainWindow = window;
      const publishState = (): void => {
        events.publish('window:state', {
          maximized: window.isMaximized(),
          focused: window.isFocused(),
        });
      };
      window.on('maximize', publishState);
      window.on('unmaximize', publishState);
      window.on('focus', publishState);
      window.on('blur', publishState);
      watchRendererCrashes(window, getLogger('window'));
      guardDevTools(window, devToolsAllowed);
      window.on('closed', () => {
        mainWindow = null;
      });
    })
    .catch((error: unknown) => {
      log.error('Startup failed', error);
      app.exit(1);
    });
}

main();
