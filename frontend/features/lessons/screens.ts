// Экраны уроков: какой открыт сейчас, готов ли он и как до него дойти.
import type { GameId } from '@shared/games';
import {
  navigate,
  navigationStore,
  openEditor,
  openGame,
  openModpack,
  openSection,
  type Route,
} from '../../app/navigation';
import { closeSettings, openSettings, uiStore, type SettingsPage } from '../../app/ui';
import { call } from '../../platform/ipc';
import { createStore } from '../../shared/store';
import { requestIntegrationPanel } from '../integration/IntegrationButton';
import { integrationStatusOf } from '../integration/integration-store';
import type { useProjectActions } from '../projects/project-actions';
import type { LessonAnchor } from './anchors';
import { requestLesson, type LessonPlace } from './lesson-store';
import { LESSON_BY_ID } from './registry';
import type { LessonId, LessonModule, LessonScreen } from './types';

/** Экраны в окне настроек: окно поверх программы — их собственное. */
export const SETTINGS_SCREENS: ReadonlySet<LessonScreen> = new Set(['ai', 'cloud']);
/** Разделы экрана игры: на любом из них есть кнопка интеграции. */
export const GAME_SECTIONS: ReadonlySet<LessonScreen> = new Set(['game', 'modpacks', 'dictionary']);

/** Элемент, по которому видно, что экран готов к уроку. */
export const SCREEN_READY: Readonly<Record<LessonScreen, LessonAnchor>> = {
  hub: 'hub.games',
  game: 'game.open',
  modpacks: 'modpacks.section',
  dictionary: 'dictionary.section',
  gameAny: 'game.integration',
  editor: 'editor.table',
  modpack: 'modpack.mods',
  ai: 'ai.server',
  cloud: 'cloud.service',
};

/** Что открыто: экран по маршруту и раздел окна настроек, если оно открыто. */
export interface Here {
  screen: LessonScreen;
  gameId: GameId | null;
  settings: LessonScreen | null;
}

export function hereOf(route: Route, settings: { open: boolean; page: SettingsPage }): Here {
  const page = settings.open && (settings.page === 'ai' || settings.page === 'cloud');
  const inSettings = page ? (settings.page as LessonScreen) : null;
  if (route.name === 'hub') return { screen: 'hub', gameId: null, settings: inSettings };
  if (route.name === 'game') {
    const screen = route.section === 'projects' ? 'game' : route.section;
    return { screen, gameId: route.gameId, settings: inSettings };
  }
  return { screen: route.name, gameId: route.gameId, settings: inSettings };
}

export const hereKey = (here: Here): string => `${here.screen}:${here.gameId}:${here.settings}`;

/**
 * Открыт ли экран: раздел настроек — в окне (игра не важна), экран программы — по маршруту
 * (хаб — без игры), остальные — по маршруту и игре.
 */
export function isOn(screen: LessonScreen, gameId: GameId | null, here: Here): boolean {
  if (SETTINGS_SCREENS.has(screen)) return here.settings === screen;
  if (screen === 'hub') return here.screen === 'hub';
  if (screen === 'gameAny') return here.gameId === gameId && GAME_SECTIONS.has(here.screen);
  return here.screen === screen && here.gameId === gameId;
}

export function placeOf(route: Route): LessonPlace {
  return {
    projectId: route.name === 'editor' ? route.projectId : null,
    modpackId: route.name === 'modpack' ? route.modpackId : null,
  };
}

/** Что известно об игре, чтобы начать урок: последний проект и сборка, готовы ли инструменты. */
export interface LessonDeps {
  latestProject: string | null;
  latestModpack: string | null;
  toolsReady: boolean;
  /** Открыть пробный мод; null — у игры его нет. */
  openSample: (() => void) | null;
}

/** Почему урок не начать: нужны инструменты, открытый мод или сборка. */
export type LessonBlock = 'tools' | 'project' | 'modpack' | null;

export function blockOf(lesson: LessonModule, deps: LessonDeps | null): LessonBlock {
  if (lesson.scope === 'app' || deps === null) return null;
  if (lesson.screen === 'editor') {
    if (!deps.toolsReady) return 'tools';
    if (deps.latestProject === null && deps.openSample === null) return 'project';
  }
  if (lesson.screen === 'modpack' && deps.latestModpack === null) return 'modpack';
  return null;
}

/**
 * Дойти до экрана урока. Редактор — открытый проект игры, последний или пробный мод; экран
 * сборки — открытая сборка или последняя; разделы ИИ — окно настроек.
 */
export function goToScreen(
  screen: LessonScreen,
  gameId: GameId | null,
  place: LessonPlace,
  deps: LessonDeps | null = null,
): void {
  const route = navigationStore.get().route;
  if (screen === 'hub') {
    if (route.name !== 'hub') navigate({ name: 'hub' });
    return;
  }
  if (screen === 'ai' || screen === 'cloud') {
    openSettings(screen);
    return;
  }
  if (gameId === null) return;
  // Уроки не в окне настроек: если оно открыто (урок по ИИ кончился в нём), закрыть.
  if (uiStore.get().settings.open) closeSettings();
  if (screen === 'gameAny') {
    if (route.name !== 'game' || route.gameId !== gameId) openGame(gameId, 'projects');
    return;
  }
  if (screen === 'game' || screen === 'modpacks' || screen === 'dictionary') {
    const section = screen === 'game' ? 'projects' : screen;
    if (route.name === 'game' && route.gameId === gameId) openSection(section);
    else openGame(gameId, section);
    return;
  }
  if (screen === 'editor') {
    if (route.name === 'editor' && route.gameId === gameId) return;
    const projectId = place.projectId ?? deps?.latestProject ?? null;
    if (projectId !== null) openEditor(gameId, projectId);
    else deps?.openSample?.();
    return;
  }
  if (route.name === 'modpack' && route.gameId === gameId) return;
  const modpackId = place.modpackId ?? deps?.latestModpack ?? null;
  if (modpackId !== null) openModpack(gameId, modpackId);
}

/** Начать урок: дойти до его экрана, урок начнётся, когда экран будет готов. */
export function startLesson(id: LessonId, gameId: GameId | null, deps: LessonDeps | null): void {
  const lesson = LESSON_BY_ID[id];
  requestLesson(id, lesson.scope === 'app' ? null : gameId);
  goToScreen(lesson.screen, gameId, { projectId: null, modpackId: null }, deps);
}

/** Сколько ждать перехода (уход из редактора с несохранёнными правками ждёт ответа человека). */
const NAVIGATION_WAIT_MS = 60_000;

const onProjects = (gameId: GameId): boolean => {
  const route = navigationStore.get().route;
  return route.name === 'game' && route.gameId === gameId && route.section === 'projects';
};

/** Выполнить на экране «Проекты» игры: окна открытия мода живут там. */
function onProjectsScreen(gameId: GameId, run: () => void): void {
  if (onProjects(gameId)) {
    run();
    return;
  }
  const stop = navigationStore.subscribe(() => {
    if (!onProjects(gameId)) return;
    stop();
    clearTimeout(timer);
    run();
  });
  const timer = setTimeout(stop, NAVIGATION_WAIT_MS);
  openGame(gameId, 'projects');
}

/**
 * Просьба открыть пробный мод: её выполняет SampleOpener (LessonLayer) — ему нужны действия
 * с проектами игры (уведомления об ошибках, быстрая настройка), а это хук.
 */
export const sampleRequests = createStore<{ gameId: GameId; at: number } | null>(null);

export function requestSample(gameId: GameId): void {
  sampleRequests.set({ gameId, at: Date.now() });
}

/**
 * Открыть пробный мод игры обычным путём открытия мода (быстрая настройка → редактор). Без
 * инструментов — панель инструментов: без них мод не открыть.
 */
export function openSampleMod(gameId: GameId, actions: ReturnType<typeof useProjectActions>): void {
  if (integrationStatusOf(gameId)?.canOpen === false) {
    onProjectsScreen(gameId, requestIntegrationPanel);
    return;
  }
  onProjectsScreen(gameId, () => {
    void call('projects:sample', { gameId })
      .then(({ path }) => actions.open({ path }))
      .catch((error: unknown) => actions.fail(error));
  });
}
