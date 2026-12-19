// «Открытие мода»: если инструментов нет — сначала они, потом мод (свой или пробный), потом
// окно нового проекта: язык, имя, автор. Урок заканчивается, когда открылся редактор:
// следующий урок, «Редактор», идёт уже там. Знакомый мод открывается сразу в редакторе —
// шаги окна пропускаются; окно отменили — урок возвращается к открытию мода. Пропустили
// инструменты или сам мод — шаги окна не нужны, Искра говорит, как открыть мод потом, а урок
// не засчитан.
import { integrationStatusOf } from '../../integration/integration-store';
import { opsStore } from '../../projects/project-ops';
import type { GameLesson, LessonStep } from '../types';
import { always, formatsOf, routeIs } from './helpers';

export const open: GameLesson = {
  id: 'open',
  version: 2,
  scope: 'game',
  group: 'first',
  screen: 'game',
  offer: false,
  minutes: 2,
  available: always,
  steps: ({ t, gameId, descriptor, sample, openSample }) => {
    const s = t.lessons.steps.open;
    const formats = formatsOf(descriptor);
    const setupOpen = () => opsStore.get().setup?.gameId === gameId;
    // Статус ещё не пришёл — считаем, что инструменты есть.
    const noTools = () => integrationStatusOf(gameId)?.canOpen === false;
    // Мод в этом уроке так и не открыли: пропустили инструменты или сам мод.
    let skipped = false;
    // Шаги окна нового проекта: видны, пока не открылся редактор (их считает «шаг N из M»),
    // и стоят, пока окно открыто. «Отмена» работает: выбрал не тот мод — закрыл окно и открыл
    // другой, урок идёт дальше.
    const inSetup = {
      inWindow: true,
      when: () => !routeIs('editor'),
      requires: setupOpen,
      exits: ['setup.cancel'],
    } satisfies Partial<LessonStep>;
    return [
      // Посередине и без подсветки: кнопку интеграции покажет урок «Инструменты игры», если
      // человек выберет «Покажи».
      {
        title: s.tools.title,
        text: s.tools.text,
        mood: 'think',
        when: noTools,
        // Поставил сам (панель уже была открыта) — шаг засчитан.
        action: {
          hint: s.tools.hint,
          done: () => integrationStatusOf(gameId)?.canOpen === true,
        },
        // Урок «Инструменты игры» покажет, что поставить, и вернёт сюда.
        detour: {
          lesson: 'integration',
          label: s.tools.assist,
          skip: s.tools.skip,
          resume: 'here',
        },
        onSkip: () => {
          if (noTools()) skipped = true;
        },
      },
      {
        target: 'game.open',
        title: s.drop.title,
        text: sample ? s.drop.sample(formats) : s.drop.text(formats),
        // Без инструментов мод не открыть: этот шаг не для того, кто их пропустил.
        when: () => !noTools(),
        action: {
          hint: s.drop.hint,
          done: () => setupOpen() || routeIs('editor'),
          ...(sample ? { assist: { label: s.drop.assist, run: openSample } } : {}),
        },
        onSkip: () => {
          skipped = true;
        },
      },
      { target: 'setup.language', ...s.language, ...inSetup, interactive: true, mood: 'happy' },
      { target: 'setup.name', ...s.name, ...inSetup, interactive: true },
      { target: 'setup.author', ...s.author, ...inSetup, interactive: true },
      {
        target: 'setup.create',
        title: s.create.title,
        text: s.create.text,
        ...inSetup,
        // Между «Создать проект» и редактором окна уже нет: шаг держится и тогда.
        requires: () => setupOpen() || routeIs('editor'),
        // Не создавать — это «Отмена» окна: урок вернётся к открытию мода.
        action: { hint: s.create.hint, done: () => routeIs('editor'), required: true },
      },
      {
        target: 'game.open',
        title: s.later.title,
        text: s.later.text,
        mood: 'wink',
        when: () => skipped && !routeIs('editor'),
        variant: () => (noTools() ? { target: 'game.integration', text: s.later.noTools } : {}),
        // Мод так и не открыли: урок не засчитан и ждёт.
        unfinished: () => true,
      },
    ];
  },
};
