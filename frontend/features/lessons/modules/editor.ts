// «Редактор»: перевести одну строку (самому или «Переведи за меня» в пробном моде), потом
// прогресс, фильтры (у мода с меню настроек — и вкладки «Тексты мода · Меню настроек»), поиск,
// панель слева (мод, словарь строки, проверка), авто-перевод и сборка — по возможностям игры.
import { insertIntoRow } from '../../editor/active-row';
import { openPanelTab, panelTab } from '../../editor/editor-panel';
import { sessionStore } from '../../editor/editor-session';
import { reducedMotion } from '../flight';
import type { GameLesson } from '../types';
import { always, editorSummary, typingSettled, watchInput } from './helpers';
import { samplePhrase } from './sample-phrases';

/** Пауза между буквами, когда Искра печатает перевод сама. */
const TYPE_MS = 55;
let typing = false;

/**
 * Пустая строка с готовым переводом (пробный мод): сначала среди тех, что на экране, потом
 * по порядку таблицы.
 */
function sampleTarget(): { key: string; text: string } | null {
  const store = sessionStore.get()?.store;
  if (store == null) return null;
  const language = store.getSummary().language;
  const pick = (key: string | undefined) => {
    const row = key === undefined ? undefined : store.getRow(key);
    if (row === undefined || row.translated) return null;
    const text = samplePhrase(row.original, language);
    return text === null ? null : { key: row.key, text };
  };
  const fields =
    typeof document === 'undefined'
      ? []
      : document.querySelectorAll<HTMLTextAreaElement>('textarea[data-key]');
  for (const field of fields) {
    const found = pick(field.dataset.key);
    if (found !== null) return found;
  }
  for (const key of store.getScope()) {
    const found = pick(key);
    if (found !== null) return found;
  }
  return null;
}

/** «Переведи за меня»: Искра печатает перевод в строку по букве, как человек. */
function typeForMe(): void {
  const store = sessionStore.get()?.store;
  const target = sampleTarget();
  if (typing || store == null || target === null) return;
  document
    .querySelector(`textarea[data-key="${CSS.escape(target.key)}"]`)
    ?.scrollIntoView({ block: 'nearest' });
  if (reducedMotion()) {
    insertIntoRow(store, target.key, target.text);
    return;
  }
  typing = true;
  const letters = [...target.text];
  let at = 0;
  const tick = () => {
    insertIntoRow(store, target.key, letters[at] ?? '');
    at += 1;
    if (at < letters.length) setTimeout(tick, TYPE_MS);
    else typing = false;
  };
  tick();
}

export const editor: GameLesson = {
  id: 'editor',
  version: 2,
  scope: 'game',
  group: 'first',
  screen: 'editor',
  offer: true,
  minutes: 2,
  available: always,
  steps: ({ t, guest, descriptor }) => {
    const s = t.lessons.steps.editor;
    const start = editorSummary()?.translated ?? 0;
    // Готовый перевод есть только у строк пробного мода.
    const assist = sampleTarget() !== null;
    watchInput();
    return [
      {
        target: 'editor.table',
        title: s.table.title,
        text: assist ? s.table.sample : s.table.text,
        // Всё уже переведено: новую строку не перевести, но любую можно поправить.
        variant: () => {
          const store = sessionStore.get()?.store;
          if (store == null || store.getSummary().counts.untranslated > 0) return {};
          const revision = store.getRevision();
          return {
            text: s.table.done,
            action: {
              hint: s.table.doneHint,
              done: () => store.getRevision() !== revision && typingSettled(),
            },
          };
        },
        action: {
          hint: s.table.hint,
          done: () => (editorSummary()?.translated ?? 0) > start && typingSettled(),
          ...(assist ? { assist: { label: s.table.assist, run: typeForMe } } : {}),
        },
      },
      { target: 'editor.progress', ...s.progress, mood: 'happy' },
      { target: 'editor.filters', ...s.filters },
      // Вкладки частей списка есть только у мода с меню настроек (MCM).
      { target: 'editor.parts', ...s.parts, optional: true },
      { target: 'editor.search', ...s.search },
      // Панель слева: вкладка «Мод» (открыта сама, даже если человек был на другой), потом
      // «Словарь» и «Проверка» — нажать на вкладку и посмотреть. Пропустил нажатие — вкладку
      // откроет следующий шаг: рассказ всегда про то, что на экране.
      {
        target: 'editor.side',
        ...s.side,
        onShow: () => openPanelTab('mod'),
      },
      ...(descriptor.features.dictionary
        ? [
            {
              target: 'editor.tab.dictionary' as const,
              ...s.dictionaryTab,
              action: { hint: s.dictionaryTab.hint, done: () => panelTab() === 'dictionary' },
            },
            {
              target: 'editor.side' as const,
              ...s.dictionaryPanel,
              interactive: true,
              onShow: () => openPanelTab('dictionary'),
            },
          ]
        : []),
      {
        target: 'editor.tab.checks',
        ...s.checksTab,
        action: { hint: s.checksTab.hint, done: () => panelTab() === 'checks' },
      },
      {
        target: 'editor.side',
        ...s.checksPanel,
        interactive: true,
        onShow: () => openPanelTab('checks'),
      },
      ...(descriptor.features.autoTranslate
        ? [
            {
              target: 'editor.auto' as const,
              title: s.auto.title,
              // Гостю авто-перевод закрыт: откроется после входа.
              text: guest ? s.auto.guest : s.auto.text,
              mood: 'wink' as const,
            },
          ]
        : []),
      { target: 'editor.pack', ...s.pack },
    ];
  },
};
