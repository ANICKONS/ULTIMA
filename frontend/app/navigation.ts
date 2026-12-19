// Навигация — одно состояние, а не набор флагов (в 1.x экран выбирали 4 флага в App.jsx).
// Переходы идут через View Transitions: обложка игры перелетает из хаба в шапку игры.
import type { GameId } from '@shared/games';
import { withViewTransition } from '../design/motion/viewTransition';
import { createStore, useStore } from '../shared/store';

/** Имя перехода обложки игры: капсула в хабе ⇄ обложка в шапке игры. */
export const GAME_ART_TRANSITION = 'game-art';

export type GameSection = 'projects' | 'modpacks' | 'dictionary';

export type Route =
  | { name: 'hub' }
  | { name: 'game'; gameId: GameId; section: GameSection }
  | { name: 'editor'; gameId: GameId; projectId: string }
  /** Экран сборки: моды, строки и сверка перевода. */
  | { name: 'modpack'; gameId: GameId; modpackId: string };

interface NavigationState {
  route: Route;
  /** Откуда пришли: хаб подсвечивает и анимирует обложку игры, из которой вернулись. */
  previous: Route | null;
}

export const navigationStore = createStore<NavigationState>({
  route: { name: 'hub' },
  previous: null,
});

/**
 * Страж ухода с экрана (редактор с несохранёнными правками). Возвращает `true`, если уход
 * перехвачен: тогда страж сам вызовет `proceed`, когда пользователь решит.
 */
export type LeaveGuard = (proceed: () => void) => boolean;
let leaveGuard: LeaveGuard | null = null;

export function setLeaveGuard(guard: LeaveGuard | null): void {
  leaveGuard = guard;
}

/** Уйти с текущего экрана (сменить экран, закрыть окно) с учётом стража. */
export function requestLeave(proceed: () => void): void {
  if (leaveGuard?.(proceed) === true) return;
  proceed();
}

export function navigate(route: Route, options: { transition?: boolean } = {}): void {
  const apply = () => navigationStore.set((state) => ({ route, previous: state.route }));
  const go = () => {
    if (options.transition === false) apply();
    else withViewTransition(apply);
  };
  requestLeave(go);
}

export function openGame(gameId: GameId, section: GameSection = 'projects'): void {
  navigate({ name: 'game', gameId, section });
}

export function openEditor(gameId: GameId, projectId: string): void {
  navigate({ name: 'editor', gameId, projectId });
}

export function openModpack(gameId: GameId, modpackId: string): void {
  navigate({ name: 'modpack', gameId, modpackId });
}

/** Смена раздела внутри игры: без перехода экрана, только содержимое. */
export function openSection(section: GameSection): void {
  const { route } = navigationStore.get();
  if (route.name !== 'game' || route.section === section) return;
  navigate({ ...route, section }, { transition: false });
}

export function useRoute(): Route {
  return useStore(navigationStore, (state) => state.route);
}

export function usePreviousRoute(): Route | null {
  return useStore(navigationStore, (state) => state.previous);
}
