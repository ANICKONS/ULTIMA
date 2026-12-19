// «Словарь», «Локальный ИИ», «Облачный ИИ». Словарь ещё не собран или устарел — первый шаг
// просит собрать его (кнопка в вырезе работает); собрать нельзя — Искра говорит почему и
// предлагает показать, как это исправить.
import { DICTIONARY_LANGUAGE, dictionaryStatusOf } from '../../dictionary/dictionary-store';
import type { GameLesson, LessonVariant } from '../types';

export const dictionary: GameLesson = {
  id: 'dictionary',
  version: 2,
  scope: 'game',
  group: 'extras',
  screen: 'dictionary',
  offer: true,
  minutes: 1,
  available: (descriptor) => descriptor.features.dictionary,
  ready: (gameId) => gameId === null || dictionaryStatusOf(gameId, DICTIONARY_LANGUAGE) !== null,
  steps: ({ t, gameId }) => {
    const s = t.lessons.steps.dictionary;
    const official = (): LessonVariant => {
      const state = dictionaryStatusOf(gameId, DICTIONARY_LANGUAGE)?.official;
      if (state === undefined || state.state === 'ready') return {};
      // Собрать нельзя. Нет папки игры — короткий заход «Папка игры» (только она); нет Divine —
      // урок «Инструменты игры». Потом — обратно сюда.
      const fix = (lesson: 'gamePath' | 'integration') => ({
        lesson,
        label: s.fix,
        skip: s.fixLater,
        resume: 'here' as const,
      });
      if (state.reason === 'no-game') {
        return { text: s.noGame, mood: 'think', detour: fix('gamePath') };
      }
      if (state.reason === 'no-tool') {
        return { text: s.noTool, mood: 'think', detour: fix('integration') };
      }
      if (state.state === 'unavailable') return {};
      const outdated = state.state === 'outdated';
      return {
        text: outdated ? s.outdated : s.missing,
        action: {
          hint: outdated ? s.rebuildHint : s.buildHint,
          done: () => dictionaryStatusOf(gameId, DICTIONARY_LANGUAGE)?.official.state === 'ready',
        },
      };
    };
    return [
      { target: 'dictionary.official', ...s.official, variant: official },
      { target: 'dictionary.search', ...s.search },
      { target: 'dictionary.add', ...s.add, mood: 'wink' },
      { target: 'dictionary.share', ...s.share },
      { target: 'dictionary.terms', ...s.terms, optional: true },
    ];
  },
};

export const ai: GameLesson = {
  id: 'ai',
  version: 2,
  scope: 'game',
  group: 'extras',
  screen: 'ai',
  offer: false,
  minutes: 1,
  available: (descriptor) => descriptor.features.autoTranslate,
  steps: ({ t }) => {
    const s = t.lessons.steps.ai;
    return [
      { target: 'ai.server', ...s.server },
      { target: 'ai.gpu', ...s.gpu },
      { target: 'ai.models', ...s.models, optional: true },
    ];
  },
};

export const cloud: GameLesson = {
  id: 'cloud',
  version: 2,
  scope: 'game',
  group: 'extras',
  screen: 'cloud',
  offer: false,
  minutes: 1,
  available: (descriptor) => descriptor.features.autoTranslate,
  steps: ({ t }) => {
    const s = t.lessons.steps.cloud;
    return [
      { target: 'cloud.service', ...s.service },
      { target: 'cloud.url', ...s.url, optional: true },
      { target: 'cloud.key', ...s.key },
      { target: 'cloud.model', ...s.model },
    ];
  },
};
