// «Экран игры»: инструменты, открытие мода, проекты, разделы игры и дорога обратно в хаб.
import { integrationStatusOf } from '../../integration/integration-store';
import type { GameLesson } from '../types';
import { always, formatsOf } from './helpers';

export const game: GameLesson = {
  id: 'game',
  version: 2,
  scope: 'game',
  group: 'first',
  screen: 'game',
  offer: true,
  minutes: 1,
  available: always,
  steps: ({ t, gameId, descriptor }) => {
    const s = t.lessons.steps.game;
    const ready = integrationStatusOf(gameId)?.canOpen !== false;
    const sections = descriptor.features.modpacks || descriptor.features.dictionary;
    return [
      { target: 'game.integration', ...s.integration },
      {
        target: 'game.open',
        title: s.open.title,
        text: ready ? s.open.text(formatsOf(descriptor)) : s.open.setup,
      },
      { target: 'game.projects', ...s.projects },
      ...(sections
        ? [
            {
              target: 'game.tabs' as const,
              title: s.tabs.title,
              text: descriptor.features.modpacks ? s.tabs.modpacks : s.tabs.dictionary,
            },
          ]
        : []),
      // Другая игра — в хабе: эта кнопка и «Хаб» в строке сверху.
      { target: 'game.hub', ...s.hub, mood: 'wink' },
    ];
  },
};
