// Что нужно уроку об игре: описание, последний проект и сборка, готовы ли инструменты.
import type { GameDescriptor, GameId } from '@shared/games';
import { useGames } from '../../app/games';
import { useRoute } from '../../app/navigation';
import { useIntegration } from '../integration/integration-store';
import { useProjects } from '../projects/projects-store';
import { requestSample, type LessonDeps } from './screens';

/** Описание игры по id, если игры загружены. */
export function useDescriptor(gameId: GameId | null): GameDescriptor | null {
  const games = useGames();
  return gameId === null
    ? null
    : (games.find((game) => game.descriptor.id === gameId)?.descriptor ?? null);
}

/**
 * Где идут уроки игры: редактор — в открытом проекте, последнем или пробном моде; экран
 * сборки — в последней сборке (её знает только раздел сборок, поэтому — параметром).
 */
export function useLessonDeps(
  gameId: GameId,
  descriptor: GameDescriptor,
  latestModpack: string | null,
): LessonDeps {
  const route = useRoute();
  const integration = useIntegration(gameId);
  const projects = useProjects(gameId);
  const status = integration.status;
  const inEditor = route.name === 'editor' && route.gameId === gameId;
  return {
    latestProject: inEditor ? route.projectId : (projects.items?.[0]?.id ?? null),
    latestModpack,
    toolsReady: status !== null && status.canOpen && status.canPack,
    openSample: descriptor.features.sampleMod ? () => requestSample(gameId) : null,
  };
}
