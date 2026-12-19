import { GAME_IDS, type GameId } from '@shared/games';
import { AppError } from '../core/errors';
import { bg3 } from './bg3';
import type { GameModule } from './contract';
import { mysummercar } from './mysummercar';

/** Все поддерживаемые игры. Порядок — порядок карточек в хабе. */
const MODULES: readonly GameModule[] = [bg3, mysummercar];

export interface GameRegistry {
  list(): readonly GameModule[];
  get(id: GameId): GameModule;
}

export function createGameRegistry(modules: readonly GameModule[] = MODULES): GameRegistry {
  const byId = new Map(modules.map((module) => [module.descriptor.id, module]));
  for (const id of GAME_IDS) {
    if (!byId.has(id)) throw new Error(`Game module "${id}" is not registered`);
  }
  return {
    list: () => modules,
    get(id) {
      const module = byId.get(id);
      if (module === undefined) throw new AppError('NOT_FOUND', 'Unknown game', { gameId: id });
      return module;
    },
  };
}
