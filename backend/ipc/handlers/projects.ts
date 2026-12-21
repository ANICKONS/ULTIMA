import { basename, dirname, join } from 'node:path';
import type { BrowserWindow, Dialog, OpenDialogOptions, SaveDialogOptions, Shell } from 'electron';
import { AppError } from '../../core/errors';
import type { OperationRegistry } from '../../core/operations';
import type { GameRegistry } from '../../games/registry';
import type { OperationOptions, ProjectService } from '../../services/projects/project-service';
import type { EventPublisher } from '../events';
import type { IpcRouter } from '../router';

export interface ProjectHandlerDeps {
  projects: ProjectService;
  games: GameRegistry;
  operations: OperationRegistry;
  events: EventPublisher;
  dialog: Pick<Dialog, 'showOpenDialog' | 'showSaveDialog'>;
  shell: Pick<Shell, 'showItemInFolder'>;
  window: () => BrowserWindow | null;
  /** Папка для первого сохранения перевода (Документы). */
  defaultOutputDir: string;
}

/** Проекты: открыть мод, собрать перевод, удалить. */
export function registerProjectHandlers(router: IpcRouter, deps: ProjectHandlerDeps): void {
  /** Собранные в этом сеансе файлы: показать в проводнике можно только их. */
  const outputs = new Set<string>();
  let lastOutputDir = deps.defaultOutputDir;

  async function openDialog(options: OpenDialogOptions): Promise<string> {
    const window = deps.window();
    const result =
      window === null
        ? await deps.dialog.showOpenDialog(options)
        : await deps.dialog.showOpenDialog(window, options);
    const path = result.filePaths[0];
    if (result.canceled || path === undefined) throw new AppError('ABORTED', 'Dialog was closed');
    return path;
  }

  async function saveDialog(options: SaveDialogOptions): Promise<string> {
    const window = deps.window();
    const result =
      window === null
        ? await deps.dialog.showSaveDialog(options)
        : await deps.dialog.showSaveDialog(window, options);
    if (result.canceled || result.filePath === undefined || result.filePath === '') {
      throw new AppError('ABORTED', 'Dialog was closed');
    }
    return result.filePath;
  }

  async function withOperation<T>(
    opId: string,
    task: (operation: OperationOptions) => Promise<T>,
  ): Promise<T> {
    const operation = deps.operations.begin(opId);
    try {
      return await task({
        signal: operation.signal,
        onProgress: (phase, done, total) => {
          deps.events.publish('op:progress', { opId, phase, done, total });
        },
      });
    } finally {
      operation.end();
    }
  }

  router.handle('projects:list', ({ gameId }) => deps.projects.list(gameId));
  router.handle('projects:sample', async ({ gameId }) => ({
    path: await deps.projects.samplePath(gameId),
  }));

  router.handle('projects:open', async ({ gameId, path, entry, opId }) => {
    const game = deps.games.get(gameId);
    const source =
      path ??
      (await openDialog({
        title: game.descriptor.name,
        properties: ['openFile', 'dontAddToRecent'],
        filters: [
          {
            name: game.descriptor.name,
            extensions: game.descriptor.sourceExtensions.map((extension) => extension.slice(1)),
          },
        ],
      }));
    return withOperation(opId, (operation) =>
      deps.projects.open(gameId, { path: source, entry: entry ?? null }, operation),
    );
  });

  router.handle('projects:load', ({ gameId, projectId, opId }) =>
    withOperation(opId, (operation) => deps.projects.load(gameId, projectId, operation)),
  );

  router.handle('projects:save', ({ gameId, projectId, revision, changes }) =>
    deps.projects.save(gameId, projectId, revision, changes),
  );

  router.handle('projects:exportStrings', async ({ gameId, projectId, strings }) => {
    const { fileName, filter } = await deps.projects.exchangeTarget(gameId, projectId);
    const path = await saveDialog({
      title: fileName,
      defaultPath: join(lastOutputDir, fileName),
      filters: [filter],
      properties: ['showOverwriteConfirmation', 'dontAddToRecent'],
    });
    lastOutputDir = dirname(path);
    await deps.projects.exportStrings(gameId, strings, path);
    return { path };
  });

  router.handle('projects:importStrings', async ({ gameId, projectId }) => {
    const { filter } = await deps.projects.exchangeTarget(gameId, projectId);
    const path = await openDialog({
      defaultPath: lastOutputDir,
      properties: ['openFile', 'dontAddToRecent'],
      filters: [filter],
    });
    lastOutputDir = dirname(path);
    return { fileName: basename(path), strings: await deps.projects.importStrings(gameId, path) };
  });

  router.handle('projects:menuRequests', async ({ gameId, projectId }) => ({
    requests: (await deps.projects.menuRequests(gameId, projectId)).map(
      ({ owner, mod, strings, letter }) => ({ owner, mod, strings, letter }),
    ),
  }));

  router.handle('projects:saveMenuFile', async ({ gameId, projectId, owner }) => {
    const request = (await deps.projects.menuRequests(gameId, projectId)).find(
      (item) => item.owner.toLowerCase() === owner.toLowerCase(),
    );
    if (request === undefined) {
      throw new AppError('NOT_FOUND', 'Nothing to add to the mod menu file', {
        reason: 'no-menu-request',
      });
    }
    const path = await saveDialog({
      title: request.fileName,
      defaultPath: join(lastOutputDir, request.fileName),
      filters: [{ name: 'JSON', extensions: ['json'] }],
      properties: ['showOverwriteConfirmation', 'dontAddToRecent'],
    });
    lastOutputDir = dirname(path);
    await deps.projects.saveMenuFile(gameId, projectId, request.owner, path);
    outputs.add(path.toLowerCase());
    return { path };
  });

  router.handle('projects:revealSource', async ({ gameId, projectId }) => {
    deps.shell.showItemInFolder(await deps.projects.sourcePath(gameId, projectId));
    return {};
  });

  router.handle('projects:pack', async ({ gameId, projectId, opId, mode }) => {
    const { fileName, filter } = await deps.projects.outputName(gameId, projectId, mode);
    const outputPath = await saveDialog({
      title: fileName,
      defaultPath: join(lastOutputDir, fileName),
      filters: [filter],
      properties: ['showOverwriteConfirmation', 'dontAddToRecent'],
    });
    lastOutputDir = dirname(outputPath);
    const report = await withOperation(opId, (operation) =>
      deps.projects.pack(gameId, projectId, outputPath, operation, mode),
    );
    outputs.add(report.outputPath.toLowerCase());
    return report;
  });

  router.handle('projects:install', async ({ gameId, projectId, opId }) => {
    const result = await withOperation(opId, (operation) =>
      deps.projects.install(gameId, projectId, operation),
    );
    outputs.add(result.pakPath.toLowerCase());
    return result;
  });

  router.handle('projects:delete', async ({ gameId, projectId }) => {
    await deps.projects.remove(gameId, projectId);
    return {};
  });

  router.handle('projects:revealOutput', ({ path }) => {
    if (!outputs.has(path.toLowerCase()))
      throw new AppError('FORBIDDEN', 'Path was not produced by ULTIMA');
    deps.shell.showItemInFolder(path);
    return {};
  });
}
