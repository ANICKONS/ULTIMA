// Все уроки по порядку. Порядок — это и курс: после урока Искра предлагает следующий
// непройденный из «Основ» и «Первого перевода».
import type { GameDescriptor } from '@shared/games';
import type { Settings } from '@shared/settings';
import { auto } from './modules/auto';
import { editor } from './modules/editor';
import { ai, cloud, dictionary } from './modules/extras';
import { game } from './modules/game';
import { gamePath, integration } from './modules/integration';
import { intro } from './modules/intro';
import { modpack, modpackChecks, modpacks } from './modules/modpacks';
import { open } from './modules/open';
import { pack } from './modules/pack';
import { review } from './modules/review';
import type { LessonGroup, LessonId, LessonModule } from './types';

export const LESSONS: readonly LessonModule[] = [
  intro,
  game,
  open,
  editor,
  auto,
  review,
  pack,
  modpacks,
  modpack,
  modpackChecks,
  integration,
  gamePath,
  dictionary,
  ai,
  cloud,
];

export const LESSON_BY_ID = Object.fromEntries(
  LESSONS.map((lesson) => [lesson.id, lesson]),
) as Readonly<Record<LessonId, LessonModule>>;

/** Урок есть у этой игры (уроки программы — всегда; уроки игры без игры — нет). */
export function lessonAvailable(lesson: LessonModule, descriptor: GameDescriptor | null): boolean {
  if (lesson.scope === 'app') return true;
  return descriptor !== null && lesson.available(descriptor);
}

/** Уроки группы в «?»; скрытые (их предлагает только другой урок) — нет. */
export function lessonsOf(group: LessonGroup, descriptor: GameDescriptor | null): LessonModule[] {
  return LESSONS.filter(
    (lesson) =>
      lesson.group === group && lesson.hidden !== true && lessonAvailable(lesson, descriptor),
  );
}

/** Пройдена ли нынешняя версия урока. */
export function lessonDone(settings: Settings, id: LessonId): boolean {
  return (settings.onboarding.tours[id] ?? 0) >= LESSON_BY_ID[id].version;
}

/** Отказались ли от предложения нынешней версии урока («Не сейчас»). */
export function offerDeclined(settings: Settings, id: LessonId): boolean {
  return (settings.onboarding.offers[id] ?? 0) >= LESSON_BY_ID[id].version;
}

const COURSE: ReadonlySet<LessonGroup> = new Set(['basics', 'first']);

/**
 * Следующий урок после пройденного урока «Основ» или курса: первый непройденный дальше, а если
 * дальше всё пройдено — первый непройденный урок курса с начала (прошли не по порядку). После
 * уроков вне курса (сборки, словарь, ИИ) следующего нет: они не цепочка.
 */
export function nextLesson(
  after: LessonId,
  descriptor: GameDescriptor | null,
  done: (id: LessonId) => boolean,
): LessonModule | null {
  if (!COURSE.has(LESSON_BY_ID[after].group)) return null;
  const from = LESSONS.findIndex((lesson) => lesson.id === after);
  const open = (lesson: LessonModule) =>
    lesson.id !== after && lessonAvailable(lesson, descriptor) && !done(lesson.id);
  return (
    LESSONS.slice(from + 1).find((lesson) => COURSE.has(lesson.group) && open(lesson)) ??
    LESSONS.slice(0, from).find((lesson) => lesson.group === 'first' && open(lesson)) ??
    null
  );
}

/** Курс «Первый перевод» по игре пройден целиком. */
export function courseDone(
  descriptor: GameDescriptor | null,
  done: (id: LessonId) => boolean,
): boolean {
  const course = lessonsOf('first', descriptor);
  return course.length > 0 && course.every((lesson) => done(lesson.id));
}
