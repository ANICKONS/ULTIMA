import { join } from 'node:path';
import type { BrowserWindow, Dialog, Shell } from 'electron';
import { sanitizeFileName } from '../../core/fs-safe';
import type { AccountService } from '../../services/account/account-service';
import { AppError } from '../../core/errors';
import type { OperationRegistry } from '../../core/operations';
import type { ModpackService } from '../../services/modpacks/modpack-service';
import type { EventPublisher } from '../events';
import type { IpcRouter } from '../router';

export interface ModpackHandlerDeps {
  modpacks: ModpackService;
  operations: OperationRegistry;
  events: EventPublisher;
  account: Pick<AccountService, 'tier' | 'modpacks'>;
  dialog: Pick<Dialog, 'showOpenDialog' | 'showSaveDialog'>;
  shell: Pick<Shell, 'showItemInFolder'>;
  /** Папка для первого сохранения пака (Документы). */
  defaultOutputDir: string;
  window: () => BrowserWindow | null;
}

/** Перевод сборок: экземпляр Mod Organizer 2. */
export function registerModpackHandlers(router: IpcRouter, deps: ModpackHandlerDeps): void {
  router.handle('modpacks:status', ({ gameId }) => deps.modpacks.status(gameId));
  router.handle('modpacks:clearSource', ({ gameId }) => deps.modpacks.clearSource(gameId));
  router.handle('modpacks:list', ({ gameId }) => deps.modpacks.list(gameId));
  router.handle('modpacks:create', ({ gameId, profile, language }) =>
    deps.modpacks.create(gameId, profile, language),
  );
  router.handle('modpacks:mods', ({ gameId, modpackId }) => deps.modpacks.mods(gameId, modpackId));
  router.handle('modpacks:rows', ({ gameId, modpackId, scope, filter, query, offset, limit }) =>
    deps.modpacks.rows(gameId, modpackId, { scope, filter, query, offset, limit }),
  );
  /** Собранные в этом сеансе паки: показать в проводнике можно только их. */
  const outputs = new Set<string>();
  let lastOutputDir = deps.defaultOutputDir;
  router.handle('modpacks:pack', async ({ gameId, modpackId, opId }) => {
    const project = (await deps.modpacks.list(gameId)).find((item) => item.id === modpackId);
    if (project === undefined) throw new AppError('NOT_FOUND', 'Modpack project not found');
    const window = deps.window();
    const options = {
      title: project.pack.name,
      defaultPath: join(lastOutputDir, `${sanitizeFileName(project.pack.folder, 'modpack')}.zip`),
      filters: [{ name: 'Mod Organizer 2 (zip)', extensions: ['zip'] }],
    };
    const result =
      window === null
        ? await deps.dialog.showSaveDialog(options)
        : await deps.dialog.showSaveDialog(window, options);
    if (result.canceled || result.filePath === undefined || result.filePath === '') {
      throw new AppError('ABORTED', 'Dialog was closed');
    }
    const outputPath = result.filePath;
    const operation = deps.operations.begin(opId);
    try {
      const packed = await deps.modpacks.pack(gameId, modpackId, {
        outputPath,
        signal: operation.signal,
        onProgress: (progress) => deps.events.publish('op:progress', { opId, ...progress }),
      });
      outputs.add(outputPath.toLowerCase());
      lastOutputDir = join(outputPath, '..');
      return packed;
    } finally {
      operation.end();
    }
  });
  router.handle('modpacks:install', async ({ gameId, modpackId, opId }) => {
    const operation = deps.operations.begin(opId);
    try {
      const installed = await deps.modpacks.install(gameId, modpackId, {
        signal: operation.signal,
        onProgress: (progress) => deps.events.publish('op:progress', { opId, ...progress }),
      });
      outputs.add(installed.install.pakPath.toLowerCase());
      return installed;
    } finally {
      operation.end();
    }
  });
  router.handle('modpacks:revealOutput', ({ path }) => {
    if (!outputs.has(path.toLowerCase()))
      throw new AppError('FORBIDDEN', 'Path was not produced by ULTIMA');
    deps.shell.showItemInFolder(path);
    return {};
  });
  router.handle('modpacks:menuRequests', async ({ gameId, modpackId }) => ({
    requests: (await deps.modpacks.menuRequests(gameId, modpackId)).map(
      ({ owner, mod, strings, letter }) => ({ owner, mod, strings, letter }),
    ),
  }));
  router.handle('modpacks:saveMenuFile', async ({ gameId, modpackId, owner }) => {
    const request = (await deps.modpacks.menuRequests(gameId, modpackId)).find(
      (item) => item.owner.toLowerCase() === owner.toLowerCase(),
    );
    if (request === undefined) {
      throw new AppError('NOT_FOUND', 'Nothing to add to the mod menu file', {
        reason: 'no-menu-request',
      });
    }
    const window = deps.window();
    const options = {
      title: request.fileName,
      defaultPath: join(lastOutputDir, request.fileName),
      filters: [{ name: 'JSON', extensions: ['json'] }],
    };
    const result =
      window === null
        ? await deps.dialog.showSaveDialog(options)
        : await deps.dialog.showSaveDialog(window, options);
    if (result.canceled || result.filePath === undefined || result.filePath === '') {
      throw new AppError('ABORTED', 'Dialog was closed');
    }
    const path = result.filePath;
    await deps.modpacks.saveMenuFile(gameId, modpackId, request.owner, path);
    outputs.add(path.toLowerCase());
    lastOutputDir = join(path, '..');
    return { path };
  });
  router.handle('modpacks:edit', ({ gameId, modpackId, key, text }) =>
    deps.modpacks.edit(gameId, modpackId, key, text),
  );
  router.handle('modpacks:configure', ({ gameId, modpackId, settings }) =>
    deps.modpacks.configure(gameId, modpackId, settings),
  );
  router.handle('modpacks:decide', ({ gameId, modpackId, decision, target }) =>
    deps.modpacks.decide(gameId, modpackId, decision, target),
  );
  router.handle('modpacks:revisions', ({ gameId, modpackId }) =>
    deps.modpacks.revisions(gameId, modpackId),
  );
  router.handle('modpacks:changes', ({ gameId, modpackId, ...query }) =>
    deps.modpacks.changes(gameId, modpackId, query),
  );
  router.handle(
    'modpacks:translate',
    async ({
      gameId,
      modpackId,
      jobId,
      engine,
      model,
      provider,
      scope,
      noHandle,
      queue,
      redo,
      repair,
    }) => {
      // Авто-перевод сборок — разработчику и авторам сборок (роль на Discord-сервере ULTIMA).
      if (!deps.account.modpacks()) {
        throw new AppError('TIER_REQUIRED', 'Modpack auto-translation is not available', {
          reason: 'modpacks',
          required: 'modpacks',
        });
      }
      const operation = deps.operations.begin(jobId);
      try {
        return await deps.modpacks.translate(gameId, modpackId, {
          jobId,
          choice: {
            engine,
            ...(model === undefined ? {} : { model }),
            ...(provider === undefined ? {} : { provider }),
          },
          scope,
          ...(queue === undefined ? {} : { queue }),
          ...(redo === undefined ? {} : { redo }),
          ...(repair === undefined ? {} : { repair }),
          ...(noHandle === true ? { noHandle } : {}),
          signal: operation.signal,
          onJob: (job) => deps.events.publish('modpacks:progress', { gameId, modpackId, job }),
        });
      } finally {
        operation.end();
      }
    },
  );
  router.handle('modpacks:pause', ({ modpackId }) => {
    deps.modpacks.pause(modpackId);
    return {};
  });
  router.handle('modpacks:resume', ({ modpackId }) => {
    deps.modpacks.resume(modpackId);
    return {};
  });
  router.handle('modpacks:scan', async ({ gameId, modpackId, opId }) => {
    const operation = deps.operations.begin(opId);
    try {
      return await deps.modpacks.scan(gameId, modpackId, {
        signal: operation.signal,
        onProgress: (progress) => {
          deps.events.publish('op:progress', { opId, ...progress });
        },
      });
    } finally {
      operation.end();
    }
  });
  /** Выбор папки; закрыли диалог — ABORTED. */
  const pickFolder = async (title: string): Promise<string> => {
    const window = deps.window();
    const options = { title, properties: ['openDirectory' as const, 'dontAddToRecent' as const] };
    const result =
      window === null
        ? await deps.dialog.showOpenDialog(options)
        : await deps.dialog.showOpenDialog(window, options);
    const path = result.filePaths[0];
    if (result.canceled || path === undefined) throw new AppError('ABORTED', 'Dialog was closed');
    return path;
  };
  router.handle('modpacks:pickSource', async ({ gameId }) =>
    deps.modpacks.setSource(gameId, await pickFolder('Mod Organizer 2')),
  );
  router.handle('modpacks:addFolder', async ({ gameId, language }) =>
    deps.modpacks.addFolder(gameId, await pickFolder('PAK'), language),
  );
  router.handle('modpacks:remove', async ({ gameId, modpackId }) => {
    await deps.modpacks.remove(gameId, modpackId);
    return {};
  });
  router.handle('modpacks:relocate', async ({ gameId, modpackId }) =>
    deps.modpacks.relocate(gameId, modpackId, await pickFolder('PAK')),
  );
}
