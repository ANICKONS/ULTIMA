// «Знакомство с ULTIMA»: хаб, уроки, профиль, настройки — и выбор игры. Искра предлагает его,
// когда человек впервые в хабе.
import { accountStore } from '../../account/account-store';
import type { AppLesson } from '../types';
import { routeIs } from './helpers';

export const intro: AppLesson = {
  id: 'intro',
  version: 1,
  scope: 'app',
  group: 'basics',
  screen: 'hub',
  offer: true,
  minutes: 1,
  steps: ({ t, guest }) => {
    const s = t.lessons.steps.intro;
    return [
      { ...s.welcome, mood: 'happy' },
      { target: 'hub.games', ...s.games },
      // Кнопки заголовка — слева направо: профиль, Искра, настройки.
      {
        target: 'titlebar.profile',
        ...s.profile,
        // Уже вошли: звать во вход незачем.
        variant: () =>
          accountStore.get().user !== null && !guest ? { text: s.profile.signedIn } : {},
      },
      { target: 'help', ...s.help, mood: 'wink' },
      { target: 'titlebar.settings', ...s.settings },
      {
        target: 'hub.games',
        title: s.pick.title,
        text: s.pick.text,
        action: { hint: s.pick.hint, done: () => routeIs('game') },
      },
    ];
  },
};
