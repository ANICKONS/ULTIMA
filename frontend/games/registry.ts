import type { GameId } from '@shared/games';
import { bg3 } from './bg3';
import type { GamePlugin } from './contract';
import { mysummercar } from './mysummercar';

export type { GamePlugin } from './contract';

/** Плагин на каждую игру из shared/games.ts — компилятор не даст забыть новую игру. */
export const GAME_PLUGINS: Record<GameId, GamePlugin> = { bg3, mysummercar };
