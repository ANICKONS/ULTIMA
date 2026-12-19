// «Проверка перевода»: строки, которые перевёл ИИ. Нет таких — Искра скажет, что сначала нужен
// авто-перевод (гостю — что он откроется после входа). Значок ИИ в строке на шаге о ней
// нажимается: Искра сама зовёт его нажать.
import type { GameLesson } from '../types';
import { editorSummary } from './helpers';

export const review: GameLesson = {
  id: 'review',
  version: 2,
  scope: 'game',
  group: 'first',
  screen: 'editor',
  offer: false,
  minutes: 1,
  available: (descriptor) => descriptor.features.autoTranslate,
  steps: ({ t, guest }) => {
    const s = t.lessons.steps.review;
    if ((editorSummary()?.counts.machine ?? 0) === 0) {
      return [
        {
          target: 'editor.filters',
          title: s.nothing.title,
          text: guest ? s.nothing.guest : s.nothing.text,
          mood: 'think',
          // Проверять нечего: урок отложен до первого авто-перевода.
          unfinished: () => true,
        },
      ];
    }
    // «Перевести заново» и «Оставить все» есть только под фильтром черновиков.
    const drafts = () => editorSummary()?.filter === 'machine';
    let noFilter = false;
    return [
      {
        target: 'editor.machine',
        title: s.filter.title,
        text: s.filter.text,
        action: { hint: s.filter.hint, done: drafts },
        onSkip: () => {
          noFilter = true;
        },
      },
      { target: 'editor.table', ...s.row, interactive: true },
      { target: 'editor.redo', ...s.redo, optional: true, when: () => !noFilter || drafts() },
      { target: 'editor.acceptAll', ...s.all, optional: true, when: () => !noFilter || drafts() },
      { target: 'editor.issues', ...s.issues, optional: true },
    ];
  },
};
