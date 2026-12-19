// Интеграция с игрой: папка игры, инструменты, среды и компоненты в папке игры (MSC: MSCLoc API). Отсюда frontend узнаёт, можно ли
// открывать моды (без обязательных инструментов редактор заблокирован) и собирать перевод.
import type { GameId, IntegrationStatus, ToolStatus } from '@shared/games';
import { AppError } from '../../core/errors';
import type { Logger } from '../../core/log-types';
import type { SteamLocator } from '../../core/steam';
import type { GameModule } from '../../games/contract';
import type { GameRegistry } from '../../games/registry';
import type { SettingsStore } from '../settings/settings-store';
import type { ToolInstallProgress, ToolManager } from '../tools/tool-manager';
import {
  componentStatus,
  installComponent,
  removeComponent,
  type ComponentDeps,
} from './components';

export interface IntegrationService {
  status(gameId: GameId): Promise<IntegrationStatus>;
  detectGamePath(gameId: GameId): Promise<IntegrationStatus>;
  setGamePath(gameId: GameId, path: string): Promise<IntegrationStatus>;
  clearGamePath(gameId: GameId): Promise<IntegrationStatus>;
  installTool(
    gameId: GameId,
    toolId: string,
    options: { signal: AbortSignal; onProgress: (progress: ToolInstallProgress) => void },
  ): Promise<IntegrationStatus>;
  removeTool(gameId: GameId, toolId: string): Promise<IntegrationStatus>;
  installComponent(
    gameId: GameId,
    componentId: string,
    options: { signal: AbortSignal; onProgress: (progress: ToolInstallProgress) => void },
  ): Promise<IntegrationStatus>;
  removeComponent(gameId: GameId, componentId: string): Promise<IntegrationStatus>;
}

export interface IntegrationServiceOptions {
  games: GameRegistry;
  settings: SettingsStore;
  tools: ToolManager;
  steam: SteamLocator;
  /** Для компонентов в папке игры: бэкапы, папки пользователя, проверка запущенной игры. */
  components: Omit<ComponentDeps, 'tools' | 'log'>;
  log: Logger;
}

export function createIntegrationService(options: IntegrationServiceOptions): IntegrationService {
  const { games, settings, tools, steam, log } = options;
  const componentDeps: ComponentDeps = { ...options.components, tools, log };

  async function toolStatuses(game: GameModule): Promise<ToolStatus[]> {
    const packages = await Promise.all(
      game.packages.map(async (pkg): Promise<ToolStatus> => {
        const result = await tools.status(game.folder, pkg);
        return { id: pkg.id, state: result.state, installedVersion: result.installedVersion };
      }),
    );
    const runtimes = await Promise.all(
      game.runtimes.map(async (runtime): Promise<ToolStatus> => ({
        id: runtime.id,
        ...(await runtime.check()),
      })),
    );
    return [...packages, ...runtimes];
  }

  async function status(gameId: GameId): Promise<IntegrationStatus> {
    const game = games.get(gameId);
    const stored = settings.get().games[gameId];
    const statuses = await toolStatuses(game);
    const usable = (requirement: 'open' | 'pack'): boolean =>
      game.descriptor.tools
        .filter((tool) => tool.requiredFor === 'open' || tool.requiredFor === requirement)
        .every((tool) => {
          const state = statuses.find((item) => item.id === tool.id)?.state;
          // Устаревший инструмент работает: обновление предлагается, но не навязывается.
          return state === 'installed' || state === 'update';
        });
    const gamePath =
      stored.gamePath === null
        ? null
        : {
            path: stored.gamePath,
            source: stored.gamePathSource ?? 'manual',
            valid: await game.validateGamePath(stored.gamePath),
          };
    const components = await Promise.all(
      game.components.map((component) =>
        componentStatus(component, gamePath?.valid === true ? gamePath.path : null, componentDeps),
      ),
    );
    return {
      gameId,
      gamePath,
      tools: statuses,
      components,
      canOpen: usable('open'),
      canPack: usable('pack'),
    };
  }

  async function savePath(
    gameId: GameId,
    path: string | null,
    source: 'auto' | 'manual' | null,
  ): Promise<void> {
    await settings.update({ games: { [gameId]: { gamePath: path, gamePathSource: source } } });
  }

  /** Компонент и проверенная папка игры: без папки компонент ставить некуда. */
  async function componentTarget(gameId: GameId, componentId: string) {
    const game = games.get(gameId);
    const component = game.components.find((item) => item.id === componentId);
    if (component === undefined) {
      throw new AppError('NOT_FOUND', 'Unknown component', { gameId, componentId });
    }
    const path = settings.get().games[gameId].gamePath;
    if (path === null || !(await game.validateGamePath(path))) {
      throw new AppError('GAME_PATH_INVALID', 'Game folder is not set', { gameId });
    }
    return { game, component, path };
  }

  function findPackage(game: GameModule, toolId: string) {
    const pkg = game.packages.find((item) => item.id === toolId);
    if (pkg !== undefined) return pkg;
    if (game.runtimes.some((runtime) => runtime.id === toolId)) {
      throw new AppError('NOT_SUPPORTED', 'Runtime is installed by the user', { toolId });
    }
    throw new AppError('NOT_FOUND', 'Unknown tool', { gameId: game.descriptor.id, toolId });
  }

  /** Среда, которую ULTIMA ставит сама (winget); остальные — вручную. */
  function installableRuntime(game: GameModule, toolId: string) {
    const runtime = game.runtimes.find((item) => item.id === toolId);
    return runtime?.install === undefined ? null : { install: runtime.install.bind(runtime) };
  }

  return {
    status,
    async detectGamePath(gameId) {
      const game = games.get(gameId);
      const app = await steam.findApp(game.descriptor.steamAppId);
      if (app === null || !(await game.validateGamePath(app.path))) {
        throw new AppError('NOT_FOUND', 'Game was not found in Steam libraries', { gameId });
      }
      log.info(`${gameId}: game found in Steam`, app.library);
      await savePath(gameId, app.path, 'auto');
      return status(gameId);
    },
    async setGamePath(gameId, path) {
      const game = games.get(gameId);
      if (!(await game.validateGamePath(path))) {
        throw new AppError('GAME_PATH_INVALID', 'Folder does not look like the game', { gameId });
      }
      await savePath(gameId, path, 'manual');
      return status(gameId);
    },
    async clearGamePath(gameId) {
      await savePath(gameId, null, null);
      return status(gameId);
    },
    async installTool(gameId, toolId, installOptions) {
      const game = games.get(gameId);
      const runtime = installableRuntime(game, toolId);
      if (runtime !== null) {
        installOptions.onProgress({ phase: 'install', done: 0, total: 0 });
        log.info(`${gameId}: installing runtime`, { toolId });
        await runtime.install({ signal: installOptions.signal });
        return status(gameId);
      }
      await tools.install(game.folder, findPackage(game, toolId), installOptions);
      return status(gameId);
    },
    async removeTool(gameId, toolId) {
      const game = games.get(gameId);
      await tools.remove(game.folder, findPackage(game, toolId));
      return status(gameId);
    },
    async installComponent(gameId, componentId, installOptions) {
      const { game, component, path } = await componentTarget(gameId, componentId);
      await installComponent(game, component, path, componentDeps, installOptions);
      return status(gameId);
    },
    async removeComponent(gameId, componentId) {
      const { game, component, path } = await componentTarget(gameId, componentId);
      await removeComponent(game, component, path, componentDeps);
      return status(gameId);
    },
  };
}
