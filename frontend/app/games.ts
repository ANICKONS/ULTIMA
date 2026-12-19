// Описания игр от backend (`games:list`) + плагины frontend (арт, палитра).
import type { GameDescriptor, GameId } from '@shared/games';
import { GAME_PLUGINS, type GamePlugin } from '../games/registry';
import { call } from '../platform/ipc';
import { createStore, useStore } from '../shared/store';

export interface Game {
  descriptor: GameDescriptor;
  plugin: GamePlugin;
}

export const gamesStore = createStore<readonly Game[]>([]);

export async function loadGames(): Promise<readonly Game[]> {
  const descriptors = await call('games:list', {});
  const games = descriptors.map((descriptor) => ({
    descriptor,
    plugin: GAME_PLUGINS[descriptor.id],
  }));
  gamesStore.set(games);
  return games;
}

export function useGames(): readonly Game[] {
  return useStore(gamesStore);
}

export function useGame(id: GameId): Game {
  const game = useStore(gamesStore, (games) => games.find((item) => item.descriptor.id === id));
  if (game === undefined) throw new Error(`Game ${id} is not loaded`);
  return game;
}
