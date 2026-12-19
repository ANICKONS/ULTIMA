import type { GameId } from '@shared/games';
import { createStore } from '../shared/store';

/** Игра, чей арт сейчас за окном (фон «Жидкого стекла»); null — фирменная сцена ULTIMA. */
export const sceneStore = createStore<GameId | null>(null);
