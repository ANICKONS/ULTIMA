import type { BrowserWindow, Dialog } from 'electron';
import { AppError } from '../../core/errors';
import type { OperationRegistry } from '../../core/operations';
import type { GameRegistry } from '../../games/registry';
import type { IntegrationService } from '../../services/integration/integration-service';
import type { EventPublisher } from '../events';
import type { IpcRouter } from '../router';

export interface GameHandlerDeps {
  games: GameRegistry;
  integration: IntegrationService;
  operations: OperationRegistry;
  events: EventPublisher;
  dialog: Pick<Dialog, 'showOpenDialog'>;
  window: () => BrowserWindow | null;
}

/** Игры, интеграция с игрой, инструменты и компоненты в папке игры. */
export function registerGameHandlers(router: IpcRouter, deps: GameHandlerDeps): void {
  router.handle('games:list', () => deps.games.list().map((game) => game.descriptor));

  router.handle('integration:status', ({ gameId }) => deps.integration.status(gameId));
  router.handle('integration:detectGamePath', ({ gameId }) =>
    deps.integration.detectGamePath(gameId),
  );
  router.handle('integration:clearGamePath', ({ gameId }) =>
    deps.integration.clearGamePath(gameId),
  );
  router.handle('integration:pickGamePath', async ({ gameId }) => {
    const game = deps.games.get(gameId);
    const window = deps.window();
    const options = {
      title: game.descriptor.name,
      properties: ['openDirectory' as const, 'dontAddToRecent' as const],
    };
    const result =
      window === null
        ? await deps.dialog.showOpenDialog(options)
        : await deps.dialog.showOpenDialog(window, options);
    const path = result.filePaths[0];
    if (result.canceled || path === undefined) throw new AppError('ABORTED', 'Dialog was closed');
    return deps.integration.setGamePath(gameId, path);
  });

  router.handle('tools:install', async ({ gameId, toolId, opId }) => {
    const operation = deps.operations.begin(opId);
    try {
      return await deps.integration.installTool(gameId, toolId, {
        signal: operation.signal,
        onProgress: (progress) => {
          deps.events.publish('op:progress', { opId, ...progress });
        },
      });
    } finally {
      operation.end();
    }
  });
  router.handle('tools:remove', ({ gameId, toolId }) =>
    deps.integration.removeTool(gameId, toolId),
  );
  router.handle('components:install', async ({ gameId, componentId, opId }) => {
    const operation = deps.operations.begin(opId);
    try {
      return await deps.integration.installComponent(gameId, componentId, {
        signal: operation.signal,
        onProgress: (progress) => {
          deps.events.publish('op:progress', { opId, ...progress });
        },
      });
    } finally {
      operation.end();
    }
  });
  router.handle('components:remove', ({ gameId, componentId }) =>
    deps.integration.removeComponent(gameId, componentId),
  );
}
