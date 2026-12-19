// «Сборка перевода»: кнопка сборки и, если есть установка в игру, меню «куда». Меню — как у
// самой кнопки: у пробного мода установки нет, кнопка сразу собирает архив (урок её не
// нажимает). Нет инструментов для сборки — Искра говорит, где их взять; перевода ещё нет —
// что собирать пока нечего.
import { integrationStatusOf } from '../../integration/integration-store';
import { sessionStore } from '../../editor/editor-session';
import { opsStore } from '../../projects/project-ops';
import { findAnchor } from '../anchors';
import type { GameLesson, LessonStep, LessonVariant } from '../types';
import { always, editorSummary } from './helpers';

export const pack: GameLesson = {
  id: 'pack',
  version: 2,
  scope: 'game',
  group: 'first',
  screen: 'editor',
  offer: false,
  minutes: 1,
  available: always,
  steps: ({ t, gameId, descriptor }) => {
    const s = t.lessons.steps.pack;
    const session = sessionStore.get();
    const sample = session?.doc?.sample === true;
    const projectId = session?.projectId ?? null;
    // Меню «архивом / в игру» есть там же, где у кнопки «Упаковать» (EditorScreen, PackMenu).
    const menu = descriptor.features.install && !sample;
    const canPack = () => integrationStatusOf(gameId)?.canPack !== false;
    // Перевода нет: собирать пока нечего, Искра говорит об этом в том же шаге.
    const empty =
      (text: string): (() => LessonVariant) =>
      () =>
        (editorSummary()?.translated ?? 1) === 0 ? { text: `${text} ${s.empty}` } : {};
    // Инструменты пропустили — собрать нечем: в конце Искра скажет, что сделать потом.
    let noTools = false;
    // «Упаковать» пропустили — меню не открылось, рассказывать о нём незачем.
    let noMenu = false;
    // Нет инструментов для сборки — урок «Инструменты игры» (через экран игры) и обратно.
    // Посередине, без подсветки: «Упаковать» без инструментов всё равно не сработает.
    const tools: LessonStep = {
      title: s.tools.title,
      text: s.tools.text,
      mood: 'think',
      // Вернулись из урока «Инструменты игры» с готовыми инструментами — шаг уже не нужен.
      when: () => !canPack(),
      detour: {
        lesson: 'integration',
        label: s.tools.go,
        skip: s.tools.skip,
        resume: 'here',
      },
      onSkip: () => {
        noTools = true;
      },
    };
    // Не собрали — урок не засчитан: нет инструментов или «Упаковать» пропустили.
    const later: LessonStep = {
      target: 'editor.pack',
      ...s.later,
      mood: 'wink',
      when: () => (noTools && !canPack()) || noMenu,
      variant: () => (canPack() ? { text: s.later.button } : {}),
      unfinished: () => true,
    };
    if (!menu) {
      return [
        tools,
        {
          target: 'editor.pack',
          title: s.single.title,
          text: sample ? s.sample : s.single.text,
          when: canPack,
          variant: empty(sample ? s.sample : s.single.text),
        },
        later,
      ];
    }
    return [
      tools,
      {
        target: 'editor.pack',
        title: s.button.title,
        text: s.button.text,
        when: canPack,
        variant: empty(s.button.text),
        action: {
          hint: s.button.hint,
          // Меню открылось — или сборка уже пошла (замечания к разметке, окно «Есть замечания»).
          done: () =>
            findAnchor('editor.packMenu') !== null ||
            (projectId !== null && opsStore.get().packing[projectId] !== undefined),
        },
        onSkip: () => {
          noMenu = true;
        },
      },
      {
        target: 'editor.packMenu',
        ...s.menu,
        mood: 'happy',
        optional: true,
        when: () => canPack() && !noMenu,
      },
      later,
    ];
  },
};
