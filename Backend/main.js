// ─────────────────────────────────────────────────────────────────────────────
//  main.js — ULTIMA 2.0 composition root: app lifecycle, the window, services
//  and the IPC channels of core/ipc/contract.js.
//
//  The 1.x handlers (Backend/handlers/*, ipcChannels.js) and managers are not
//  loaded; they stay in the tree until their features are ported.
// ─────────────────────────────────────────────────────────────────────────────
const path = require('node:path');
const { fileURLToPath } = require('node:url');
const { app, BrowserWindow, dialog, ipcMain, screen, session, shell } = require('electron');
const { AppError } = require('./core/errors');
const { resolveUserDataDir, createPaths } = require('./core/paths');
const { createIpcRegistry, createEmitter } = require('./core/ipc/register');
const steam = require('./core/steam');
const dotnet = require('./core/tools/runtimes/dotnet');
const { createToolManager } = require('./core/tools/toolManager');
const registry = require('./games/registry');
const { createSettingsService } = require('./services/settings/settingsService');
const { createProjectStore } = require('./services/projects/projectStore');
const { createIntegrationService } = require('./services/integration/integrationService');

// ── Before ready: identity, data folder, single instance ────────────────────
app.setName('ULTIMA');
const userDataOverride = resolveUserDataDir({ isPackaged: app.isPackaged, appDataDir: app.getPath('appData') });
if (userDataOverride) app.setPath('userData', userDataOverride);

const DEV_SERVER_URL = process.env.VITE_DEV_SERVER_URL || null;
// The dev server page has no CSP; silence that warning in development only.
if (DEV_SERVER_URL) process.env.ELECTRON_DISABLE_SECURITY_WARNINGS = 'true';
// 1.x workaround: DirectComposition breaks rendering on some AMD integrated GPUs.
app.commandLine.appendSwitch('disable-direct-composition');

const DIST_DIR = path.join(__dirname, '../dist');
const INDEX_HTML = path.join(DIST_DIR, 'index.html');
const WINDOW = { width: 1360, height: 860, minWidth: 960, minHeight: 600 };
const DIALOG_TITLES = {
  ru: { gamePath: 'Выберите папку игры', modOrganizer: 'Выберите папку экземпляра Mod Organizer 2' },
  en: { gamePath: 'Select the game folder', modOrganizer: 'Select the Mod Organizer 2 instance folder' },
};

let mainWindow = null;

if (!app.requestSingleInstanceLock()) {
  app.exit(0); // another instance owns this userData; exit before any window/service starts
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
  app.whenReady().then(start).catch((err) => {
    console.error('[main] startup failed:', err);
    dialog.showErrorBox('ULTIMA', `Startup failed: ${err?.message || err}`);
    app.exit(1);
  });
}

app.on('window-all-closed', () => app.quit());

// ── Navigation & content security ───────────────────────────────────────────
/** True for URLs of the app itself (dev server origin, or a file inside dist/). */
function isAppUrl(raw) {
  try {
    const url = new URL(raw);
    if (DEV_SERVER_URL) return url.origin === new URL(DEV_SERVER_URL).origin;
    if (url.protocol !== 'file:') return false;
    const rel = path.relative(path.resolve(DIST_DIR), path.resolve(fileURLToPath(url)));
    return rel !== '' && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
  } catch {
    return false; // unparsable URL: never ours
  }
}

app.on('web-contents-created', (_event, contents) => {
  contents.on('will-navigate', (event) => { if (!isAppUrl(event.url)) event.preventDefault(); });
  contents.on('will-redirect', (event) => { if (!isAppUrl(event.url)) event.preventDefault(); });
  contents.on('will-attach-webview', (event) => event.preventDefault());
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
});

/** IPC is accepted only from the main window's top frame showing the app. */
function isTrustedSender(event) {
  return Boolean(mainWindow) && event.sender === mainWindow.webContents && isAppUrl(event.senderFrame?.url ?? '');
}

// ── Window ──────────────────────────────────────────────────────────────────
function createWindow(emit) {
  const { workAreaSize } = screen.getPrimaryDisplay(); // DIP, same unit as CSS px
  const win = new BrowserWindow({
    width: Math.max(WINDOW.minWidth, Math.min(WINDOW.width, workAreaSize.width)),
    height: Math.max(WINDOW.minHeight, Math.min(WINDOW.height, workAreaSize.height)),
    minWidth: WINDOW.minWidth,
    minHeight: WINDOW.minHeight,
    frame: false,
    backgroundColor: '#0a0a0c',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
    },
  });
  win.on('maximize', () => emit('window:maximizedChanged', { maximized: true }));
  win.on('unmaximize', () => emit('window:maximizedChanged', { maximized: false }));
  win.on('closed', () => { if (mainWindow === win) mainWindow = null; });
  win.webContents.on('render-process-gone', (_e, details) => {
    console.error('[renderer] process gone:', details.reason, details.exitCode);
  });
  if (DEV_SERVER_URL) win.loadURL(DEV_SERVER_URL);
  else win.loadFile(INDEX_HTML);
  return win;
}

/** Folder picker owned by main; null when cancelled. */
async function pickFolder(title) {
  const options = { title, properties: ['openDirectory', 'dontAddToRecent'] };
  const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options);
  return result.canceled || !result.filePaths.length ? null : result.filePaths[0];
}

// ── Services & IPC ──────────────────────────────────────────────────────────
function registerChannels({ register, registerSend }, services) {
  const { settings, projects, integration } = services;
  const titles = async () => DIALOG_TITLES[(await settings.get()).general.appLanguage] || DIALOG_TITLES.ru;

  register('app:info', () => ({ version: app.getVersion(), isPackaged: app.isPackaged, platform: process.platform }));
  register('shell:openExternal', async ({ url }) => { await shell.openExternal(url); return null; });
  register('settings:get', () => settings.get());
  register('settings:update', ({ patch }) => settings.update(patch));
  register('games:list', () => registry.listGames());

  register('integration:status', ({ gameId }) => integration.status(gameId));
  register('integration:detectGamePath', ({ gameId }) => integration.detectGamePath(gameId));
  register('integration:clearGamePath', ({ gameId }) => integration.clearGamePath(gameId));
  register('integration:pickGamePath', async ({ gameId }) => {
    const dir = await pickFolder((await titles()).gamePath);
    return dir ? integration.setGamePath(gameId, dir) : integration.status(gameId);
  });
  register('integration:pickModOrganizer', async ({ gameId }) => {
    if (!integration.supportsModOrganizer(gameId)) {
      throw new AppError('UNSUPPORTED', 'This game has no Mod Organizer integration', { gameId });
    }
    const dir = await pickFolder((await titles()).modOrganizer);
    return dir ? integration.setModOrganizer(gameId, dir) : integration.status(gameId);
  });

  register('tools:install', ({ gameId, toolId }) => integration.installTool(gameId, toolId));
  register('tools:cancel', ({ gameId, toolId }) => integration.cancelTool(gameId, toolId));
  register('tools:remove', ({ gameId, toolId }) => integration.removeTool(gameId, toolId));
  register('projects:list', ({ gameId }) => projects.list(registry.getMeta(gameId)));

  registerSend('window:minimize', () => mainWindow?.minimize());
  registerSend('window:toggleMaximize', () => {
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });
  registerSend('window:close', () => {
    if (!mainWindow) return;
    // The renderer will decide (unsaved work) in a later iteration; for now it is only notified.
    services.emit('window:closeRequested', null);
    mainWindow.close();
  });
}

function start() {
  // No web permission (camera, notifications, ...) is needed, except clipboard writes.
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(permission === 'clipboard-sanitized-write');
  });

  const paths = createPaths(app.getPath('userData'));
  const emit = createEmitter(() => mainWindow?.webContents ?? null);
  const services = {
    emit,
    settings: createSettingsService({ file: paths.settingsFile, legacy: paths.legacy, isGameId: registry.isGameId }),
    projects: createProjectStore({ paths }),
    integration: createIntegrationService({
      registry,
      emit,
      ctx: { paths, steam, dotnet, createToolManager, isPackaged: app.isPackaged, appRoot: app.getAppPath() },
    }),
  };

  const ipc = createIpcRegistry({ ipcMain, ctx: { isGameId: registry.isGameId }, isTrustedSender });
  registerChannels(ipc, services);
  ipc.assertAllRegistered();

  mainWindow = createWindow(emit);
  console.log(`[main] ULTIMA ${app.getVersion()} userData=${paths.root}`);
}
