// Состояние уроков вне React: какой урок идёт и на каком шаге, какой запустить, когда откроется
// его экран. Урок не закрывается сам: уйти с его экрана — пауза, прервать можно только в «?».
import type { GameId } from '@shared/games';
import { settingsStore, updateSettings } from '../../app/settings';
import { createStore, useStore } from '../../shared/store';
import { LESSON_BY_ID } from './registry';
import type { LessonId, LessonScreen } from './types';

/** Где шёл урок: сюда «Вернуться» приводит с паузы. */
export interface LessonPlace {
  projectId: string | null;
  modpackId: string | null;
}

export interface LessonSession {
  id: LessonId;
  /** Игра урока; у уроков программы — null. */
  gameId: GameId | null;
  index: number;
  /** Куда шли: шаг без элемента пропускается в ту же сторону. */
  direction: 1 | -1;
  /** run — идёт; done — пройден, Искра поздравляет и предлагает следующий. */
  phase: 'run' | 'done';
  /** Человек только что сделал шаг-действие: следующий шаг начинается с похвалы. */
  cheer: boolean;
  place: LessonPlace;
  /** Номер шага среди видимых и сколько их: для «?». */
  progress: { position: number; total: number };
  /** Экран текущего шага: туда ведёт «Продолжить» в «?». */
  screen: LessonScreen;
  /** Отличает два запуска одного урока подряд. */
  run: number;
  /**
   * Урок начат из другого (чего-то не хватило) на этом экране: первые шаги ведут отсюда к
   * экрану урока по кнопкам программы. `null` — урок начат на своём экране.
   */
  from: LessonScreen | null;
  /** Шаги, которые человек видел: по ним счёт «шаг N из M» (пройденный путь не пропадает). */
  seen: readonly number[];
  /**
   * Урок кончился, а главное в нём сделано (`phase: 'done'`). `false` — отложен: мод не
   * открыли, инструменты не поставили, гость не вошёл. Такой урок не засчитывается.
   */
  finished: boolean;
}

/** Урок на паузе, пока идёт урок, который он предложил (`LessonDetour`). */
export interface HeldLesson {
  session: LessonSession;
  resume: 'start' | 'here';
}

interface LessonState {
  session: LessonSession | null;
  /** Запуск, когда откроется экран урока (открыли проект — показать редактор). */
  request: { id: LessonId; gameId: GameId | null; at: number } | null;
  /** Цепочка уроков на паузе: последний — тот, к которому вернёмся первым. */
  held: readonly HeldLesson[];
}

export const lessonStore = createStore<LessonState>({ session: null, request: null, held: [] });

/** Запрос, которого так и не дождались (проект не открылся), больше не запускает урок. */
const REQUEST_TTL_MS = 90_000;
let runs = 0;

export function useLessons<T>(select: (state: LessonState) => T): T {
  return useStore(lessonStore, select);
}

/** Начать урок как обычно: цепочка уроков на паузе забывается. */
export function requestLesson(id: LessonId, gameId: GameId | null): void {
  lessonStore.set({ session: null, request: { id, gameId, at: Date.now() }, held: [] });
}

/**
 * Сначала другой урок (для шага чего-то не хватает): идущий урок встаёт на паузу, новый
 * начинается прямо здесь и ведёт к своему экрану с `from`.
 */
export function startDetour(
  id: LessonId,
  gameId: GameId | null,
  from: LessonScreen,
  resume: HeldLesson['resume'],
): void {
  const state = lessonStore.get();
  if (state.session === null) return;
  runs += 1;
  lessonStore.set({
    session: {
      id,
      gameId,
      index: 0,
      direction: 1,
      phase: 'run',
      cheer: false,
      place: state.session.place,
      progress: { position: 1, total: 1 },
      screen: from,
      run: runs,
      from,
      seen: [],
      finished: true,
    },
    request: null,
    held: [...state.held, { session: state.session, resume }],
  });
}

/** Урок, к которому вернёмся после этого; `null` — цепочки нет. */
export function heldLesson(state: LessonState): HeldLesson | null {
  return state.held.at(-1) ?? null;
}

/** «Вернуться к уроку»: урок с паузы снова идёт — с начала или с того шага. */
export function resumeHeld(): LessonSession | null {
  const state = lessonStore.get();
  const held = heldLesson(state);
  if (held === null) return null;
  runs += 1;
  const session: LessonSession = {
    ...held.session,
    index: held.resume === 'start' ? 0 : held.session.index,
    seen: held.resume === 'start' ? [] : held.session.seen,
    direction: 1,
    phase: 'run',
    cheer: false,
    finished: true,
    run: runs,
  };
  lessonStore.set({ session, request: null, held: state.held.slice(0, -1) });
  return session;
}

/** Запрос в силе: экран урока ещё может открыться. */
export function requestOf(state: LessonState): LessonState['request'] {
  const request = state.request;
  return request !== null && Date.now() - request.at < REQUEST_TTL_MS ? request : null;
}

export function beginLesson(id: LessonId, gameId: GameId | null, place: LessonPlace): void {
  runs += 1;
  lessonStore.set({
    session: {
      id,
      gameId,
      index: 0,
      direction: 1,
      phase: 'run',
      cheer: false,
      place,
      progress: { position: 1, total: 1 },
      screen: LESSON_BY_ID[id].screen,
      run: runs,
      from: null,
      seen: [],
      finished: true,
    },
    request: null,
    held: [],
  });
}

function patchSession(patch: Partial<LessonSession>): void {
  lessonStore.set((state) =>
    state.session === null ? state : { ...state, session: { ...state.session, ...patch } },
  );
}

/** Шаг показан: он в счёте «шаг N из M», даже если потом скроется. */
export function markStepSeen(index: number): void {
  const current = lessonStore.get().session;
  if (current === null || current.seen.includes(index)) return;
  patchSession({ seen: [...current.seen, index] });
}

/** Новый шаг. `cheer` — предыдущий шаг-действие сделан: похвала видна весь этот шаг. */
export function setLessonStep(index: number, direction: 1 | -1, cheer = false): void {
  patchSession({ index, direction, cheer });
}

export function setLessonProgress(
  progress: { position: number; total: number },
  screen: LessonScreen,
): void {
  const current = lessonStore.get().session;
  if (
    current?.progress.position === progress.position &&
    current.progress.total === progress.total &&
    current.screen === screen
  ) {
    return;
  }
  patchSession({ progress, screen });
}

export function setLessonPlace(place: LessonPlace): void {
  patchSession({ place });
}

/**
 * Урок кончился. Пройден — отметка в настройках, Искра поздравляет; отложен (`finished:
 * false`) — без отметки, Искра говорит, что вернёмся к нему потом.
 */
export function completeLesson(cheer = false, finished = true): void {
  const session = lessonStore.get().session;
  if (session === null || session.phase === 'done') return;
  patchSession({ phase: 'done', cheer, finished });
  if (finished) markLessonDone(session.id);
  LESSON_BY_ID[session.id].onEnd?.();
}

/** Закрыть поздравление (или прерванный урок): обучение ничего не показывает. */
export function closeLesson(): void {
  lessonStore.set({ session: null, request: null, held: [] });
}

/** «Прервать урок» в «?». Пройденным он от этого не становится. */
export const abortLesson = closeLesson;

export function markLessonDone(id: LessonId): void {
  const version = LESSON_BY_ID[id].version;
  if ((settingsStore.get()?.onboarding.tours[id] ?? 0) >= version) return;
  void updateSettings({ onboarding: { tours: { [id]: version } } }).catch(() => undefined);
}

/**
 * Искра уходит, когда от помощи отказались («Не сейчас», «Позже») и после поздравления. В первый
 * раз она улетает в свой значок в заголовке и выглядывает оттуда: «я тут» (`peek`). Дальше
 * полёт надоедает: Искра в углу просто сворачивается, а значок коротко вспыхивает.
 */
export interface IskraHome {
  id: number;
  peek: boolean;
}

const homeStore = createStore<IskraHome | null>(null);
let homes = 0;
/** Выглядывала в этом запуске: отметка в настройках могла ещё не дойти. */
let peeked = false;

export function sendIskraHome(): void {
  homes += 1;
  const peek = !peeked && settingsStore.get()?.onboarding.homeShown !== true;
  if (peek) {
    peeked = true;
    void updateSettings({ onboarding: { homeShown: true } }).catch(() => undefined);
  }
  homeStore.set(() => ({ id: homes, peek }));
}

export function iskraHomeDone(): void {
  homeStore.set(() => null);
}

export function useIskraHome(): IskraHome | null {
  return useStore(homeStore, (value) => value);
}

export const currentIskraHome = (): IskraHome | null => homeStore.get();

/** Для тестов: Искра снова не выглядывала в этом запуске. */
export function resetIskraHome(): void {
  peeked = false;
  homeStore.set(() => null);
}

/** «Не сейчас» на предложении урока: больше не предлагать эту версию. */
export function declineOffer(id: LessonId): void {
  const version = LESSON_BY_ID[id].version;
  if ((settingsStore.get()?.onboarding.offers[id] ?? 0) >= version) return;
  void updateSettings({ onboarding: { offers: { [id]: version } } }).catch(() => undefined);
}
