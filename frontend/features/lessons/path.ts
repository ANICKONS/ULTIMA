// Путь до экрана урока по кнопкам программы. Урок, начатый из другого (для шага чего-то не
// хватило), не переносит человека сам: Искра ведёт — «К проектам», вкладка «Словарь»,
// шестерёнка и раздел настроек. Так человек запоминает, где что лежит. Каждый шаг —
// действие на своём экране; уже там — шаг пропускается. Пропустить дорогу нельзя (урок
// остался бы не на своём экране): вместо этого «Отведи меня» — Искра переходит сама.
import { navigationStore, openGame, openSection, type GameSection } from '../../app/navigation';
import { openSettings, uiStore, type SettingsPage } from '../../app/ui';
import type { Messages } from '../../locales/ru';
import type { LessonAnchor } from './anchors';
import { GAME_SECTIONS, SETTINGS_SCREENS } from './screens';
import type { LessonScreen, LessonStep } from './types';

const routeName = () => navigationStore.get().route.name;
const sectionNow = (): GameSection | null => {
  const route = navigationStore.get().route;
  return route.name === 'game' ? route.section : null;
};
const sectionOf = (screen: LessonScreen): GameSection =>
  screen === 'modpacks' ? 'modpacks' : screen === 'dictionary' ? 'dictionary' : 'projects';
const settingsOn = (page: LessonScreen) => {
  const settings = uiStore.get().settings;
  return settings.open && settings.page === page;
};

/** «Отведи меня» из редактора или сборки: сразу в нужный раздел игры. */
const leaveTo = (section: GameSection) => () => {
  const route = navigationStore.get().route;
  if (route.name === 'editor' || route.name === 'modpack') openGame(route.gameId, section);
};

/** Шаги от экрана `from` до экрана `to`; уже там — пусто. */
export function pathSteps(t: Messages, from: LessonScreen, to: LessonScreen): LessonStep[] {
  const s = t.lessons.path;
  const steps: LessonStep[] = [];
  const where = (screen: LessonScreen) => s.where[screen as keyof typeof s.where] ?? '';
  const take = (run: () => void) => ({ label: s.take, run });
  let at = from;

  // Из редактора и экрана сборки — на экран игры (настройки открываются отовсюду).
  const settings = SETTINGS_SCREENS.has(to);
  if (!settings && at === 'editor' && to !== 'editor') {
    steps.push({
      screen: 'editor',
      target: 'editor.exit',
      title: s.leaveEditor.title(where(to)),
      text: s.leaveEditor.text(where(to)),
      mood: 'wink',
      when: () => routeName() === 'editor',
      action: {
        hint: s.leaveEditor.hint,
        done: () => routeName() === 'game',
        required: true,
        assist: take(leaveTo(sectionOf(to))),
      },
    });
    at = 'game';
  } else if (!settings && at === 'modpack' && to !== 'modpack') {
    steps.push({
      screen: 'modpack',
      target: 'modpack.exit',
      title: s.leaveModpack.title(where(to)),
      text: s.leaveModpack.text,
      mood: 'wink',
      when: () => routeName() === 'modpack',
      action: {
        hint: s.leaveModpack.hint,
        done: () => routeName() === 'game',
        required: true,
        assist: take(leaveTo(sectionOf(to))),
      },
    });
    at = 'modpacks';
  }

  // В окно настроек: шестерёнка, потом раздел.
  if (settings) {
    const page = to;
    const name = t.settings.nav[page as 'ai' | 'cloud'];
    const open = take(() => openSettings(page as SettingsPage));
    steps.push({
      screen: at,
      target: 'titlebar.settings',
      title: s.settings.title(name),
      text: s.settings.text(name),
      when: () => !uiStore.get().settings.open,
      action: {
        hint: s.settings.hint,
        done: () => uiStore.get().settings.open,
        required: true,
        assist: open,
      },
    });
    steps.push({
      screen: at,
      inWindow: true,
      target: `settings.nav.${page}` as LessonAnchor,
      title: s.settingsPage.title(name),
      text: s.settingsPage.text(name),
      when: () => !settingsOn(page),
      // Окно настроек закрыли — назад, к шестерёнке.
      requires: () => uiStore.get().settings.open,
      action: {
        hint: s.settingsPage.hint(name),
        done: () => settingsOn(page),
        required: true,
        assist: open,
      },
    });
    return steps;
  }

  // Между разделами игры — вкладкой. Любой раздел годится — вкладка не нужна.
  if (GAME_SECTIONS.has(to) && GAME_SECTIONS.has(at) && to !== at) {
    const section = sectionOf(to);
    const name = t.game.sections[section];
    steps.push({
      screen: at,
      target: `game.tab.${section}` as LessonAnchor,
      title: s.tab.title(name),
      text: s.tab.text(name),
      when: () => sectionNow() !== section,
      action: {
        hint: s.tab.hint(name),
        done: () => sectionNow() === section,
        required: true,
        assist: take(() => openSection(section)),
      },
    });
  }
  return steps;
}
