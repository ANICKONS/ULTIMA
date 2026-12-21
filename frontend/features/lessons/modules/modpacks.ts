// «Перевод сборок» (раздел игры), «Экран сборки» и «Проверка сборки». Папка MO2 ещё не выбрана —
// Искра зовёт её выбрать, а не «сменить».
import { modpacksStatusOf } from '../../modpacks/modpacks-store';
import { viewOf } from '../../modpacks/workspace/views';
import { findAnchor } from '../anchors';
import type { GameLesson, LessonVariant } from '../types';
import { modpackState } from './helpers';

export const modpacks: GameLesson = {
  id: 'modpacks',
  version: 2,
  scope: 'game',
  group: 'modpacks',
  screen: 'modpacks',
  offer: true,
  minutes: 1,
  available: (descriptor) => descriptor.features.modpacks,
  ready: (gameId) => gameId === null || modpacksStatusOf(gameId) !== null,
  steps: ({ t, gameId }) => {
    const s = t.lessons.steps.modpacks;
    return [
      {
        target: 'modpacks.source',
        ...s.source,
        variant: () => {
          const status = modpacksStatusOf(gameId);
          return status !== null && status.source === null ? { text: s.noSource } : {};
        },
      },
      { target: 'modpacks.profiles', ...s.profiles, optional: true },
      { target: 'modpacks.folder', ...s.folder, optional: true },
      { target: 'modpacks.folders', ...s.folders, optional: true },
    ];
  },
};

/** Подробности строки открыты (панель справа). */
const detailOpen = (): boolean => findAnchor('modpack.detail') !== null;

/**
 * «Экран сборки» (третья версия, декабрь 2026: экран переделан): дерево модов и «Меню модов»,
 * вкладки с уточнениями, строка с полосой состояния, подробности справа (нажать на строку —
 * шаг-действие), авто-перевод, пак и пересканирование. Ошибки и «Исправить» — в уроке
 * «Проверка сборки».
 */
export const modpack: GameLesson = {
  id: 'modpack',
  version: 3,
  scope: 'game',
  group: 'modpacks',
  screen: 'modpack',
  offer: true,
  minutes: 2,
  available: (descriptor) => descriptor.features.modpacks,
  steps: ({ t }) => {
    const s = t.lessons.steps.modpack;
    return [
      { target: 'modpack.mods', ...s.mods },
      // Ветка «Меню модов» есть, только если у модов сборки есть меню настроек (MCM).
      { target: 'modpack.menus', ...s.menus, optional: true },
      { target: 'modpack.filters', ...s.filters, optional: true },
      {
        target: 'modpack.rows',
        ...s.rows,
        optional: true,
        // Подробности уже открыты — нажимать незачем, рассказ о строке.
        variant: () => (detailOpen() ? { action: undefined } : {}),
        action: { hint: s.rows.hint, done: detailOpen },
      },
      // Не открыли («Пропустить») — шаг пропускается; закрыли — урок вернётся к строкам.
      { target: 'modpack.detail', ...s.detail, optional: true, requires: detailOpen },
      // Авто-перевод сборки видят только авторы сборок с ролью в Discord.
      { target: 'modpack.auto', ...s.auto, optional: true },
      { target: 'modpack.packName', ...s.packName },
      { target: 'editor.pack', ...s.pack, optional: true },
      { target: 'modpack.rescan', ...s.rescan, optional: true, mood: 'wink' },
    ];
  },
};

/** Открыта «Проверка» (вкладка или её уточнение). */
const inChecks = (): boolean => {
  const state = modpackState();
  return state !== null && viewOf(state.filter) === 'checks';
};

/**
 * «Проверка сборки»: вкладка «Проверка» (нажать — шаг-действие), почему строка в ней,
 * «Исправить автоматически» и «Исправить с ИИ», кнопки под строкой, «Исправленные» и
 * «Изменения». Ошибок нет — Искра так и говорит, но показывает, где их искать потом.
 */
export const modpackChecks: GameLesson = {
  id: 'modpackChecks',
  version: 2,
  scope: 'game',
  group: 'modpacks',
  screen: 'modpack',
  offer: true,
  minutes: 2,
  available: (descriptor) => descriptor.features.modpacks,
  steps: ({ t }) => {
    const s = t.lessons.steps.modpackChecks;
    // Ошибок в выбранной области нет: о вкладке — так и сказать.
    const clean = (): LessonVariant =>
      (modpackState()?.counts?.checks ?? 1) === 0 ? { text: s.tab.clean } : {};
    let noTab = false;
    return [
      {
        target: 'modpack.view.checks',
        ...s.tab,
        variant: clean,
        action: { hint: s.tab.hint, done: inChecks },
        onSkip: () => {
          noTab = true;
        },
      },
      // Уточнения и кнопки «Проверки» — только когда она открыта.
      {
        target: 'modpack.refine',
        ...s.reasons,
        optional: true,
        when: () => inChecks() && (modpackState()?.counts?.checks ?? 0) > 0,
      },
      {
        target: 'modpack.bulk',
        ...s.fix,
        optional: true,
        when: () => !noTab || inChecks(),
      },
      { target: 'modpack.rows', ...s.row, optional: true },
      { target: 'modpack.view.done', ...s.fixed },
      // «Изменения» — после второго скана: что поменялось в сборке.
      { target: 'modpack.changes', ...s.changes, optional: true, mood: 'happy' },
    ];
  },
};
