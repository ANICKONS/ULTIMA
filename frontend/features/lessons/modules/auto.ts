// «Авто-перевод»: открыть панель, движки, словарь игры (если он не собран или недоступен),
// запуск. Шаги подстраиваются под то, что сейчас в проекте: переводить нечего — Искра так и
// говорит; движок не настроен — подсказывает, что делать; перевод уже идёт или закончился —
// рассказывает о нём. Гостю — что авто-перевод открывается входом.
import { localReadiness, aiStore } from '../../ai/ai-store';
import { cloudReadiness, cloudStore } from '../../cloud/cloud-store';
import {
  DICTIONARY_LANGUAGE,
  dictionaryStatusOf,
  refreshDictionary,
} from '../../dictionary/dictionary-store';
import { canAutoTranslate } from '@shared/account';
import { accountStore } from '../../account/account-store';
import {
  autoTranslateStore,
  pauseAutoTranslate,
  resumeAutoTranslate,
} from '../../editor/auto-translate';
import { settingsStore } from '../../../app/settings';
import type { Messages } from '../../../locales/ru';
import { findAnchor } from '../anchors';
import type { GameLesson, LessonStep, LessonVariant } from '../types';
import { editorSummary } from './helpers';

const job = (): boolean => autoTranslateStore.get() !== null;
/** Гость сейчас (а не когда урок начался): вошёл посреди урока — урок идёт дальше. */
const guestNow = (): boolean => !canAutoTranslate(accountStore.get().tier);
const panelOpen = (): boolean => findAnchor('editor.autoCard') !== null;
const nothingLeft = (): boolean => (editorSummary()?.counts.untranslated ?? 1) === 0;

/** Что сказать о словаре игры перед переводом; `null` — всё в порядке (или ещё неизвестно). */
function dictionaryNote(t: Messages, gameId: Parameters<typeof dictionaryStatusOf>[0]) {
  const s = t.lessons.steps.auto.dictionary;
  const language = editorSummary()?.language ?? DICTIONARY_LANGUAGE;
  if (language !== DICTIONARY_LANGUAGE) return s.language;
  const official = dictionaryStatusOf(gameId, DICTIONARY_LANGUAGE)?.official;
  if (official === undefined || official.state === 'ready') return null;
  if (official.reason === 'no-game') return s.noGame;
  if (official.reason === 'no-tool') return s.noTool;
  if (official.state === 'unavailable') return null;
  return official.state === 'outdated' ? s.outdated : s.missing;
}

/** Выбранный движок не готов к переводу: что именно не так. */
function setupNote(t: Messages): string | null {
  const settings = settingsStore.get();
  if (settings === null) return null;
  const s = t.lessons.steps.auto.setup;
  const engine = settings.translation.engine;
  if (engine === 'ollama') {
    const state = localReadiness(aiStore.get().status, settings.translation.localModel).state;
    return state === 'ready' || state === 'checking' ? null : s.local(s.localReasons[state]);
  }
  if (engine === 'cloud') {
    const readiness = cloudReadiness(cloudStore.get().status, settings);
    if (readiness.state === 'ready' || readiness.state === 'checking') return null;
    return s.cloud(t.settings.cloud.providers[readiness.provider], s.cloudReasons[readiness.state]);
  }
  return null;
}

export const auto: GameLesson = {
  id: 'auto',
  version: 2,
  scope: 'game',
  group: 'first',
  screen: 'editor',
  offer: false,
  minutes: 1,
  available: (descriptor) => descriptor.features.autoTranslate,
  steps: ({ t, gameId, descriptor }) => {
    const s = t.lessons.steps.auto;
    // Состояние словаря — к шагу про него.
    if (descriptor.features.dictionary && !guestNow()) {
      void refreshDictionary(gameId, DICTIONARY_LANGUAGE).catch(() => undefined);
    }
    const nothing: LessonVariant = { ...s.nothing, mood: 'think', action: undefined };
    const open: LessonStep = {
      target: 'editor.auto',
      title: s.open.title,
      text: s.open.text,
      // Перевод уже идёт — о нём расскажет последний шаг.
      when: () => !job(),
      // Переводить нечего: кнопка не откроет панель, а скажет «Все строки уже переведены».
      variant: () => (nothingLeft() ? nothing : {}),
      action: { hint: s.open.hint, done: panelOpen },
    };
    // Перевод запустили в этом уроке: последний шаг о нём, даже если он уже закончился.
    let started = false;
    // Перевод, придержанный уроком: в пробном моде он кончается за миг, и человек не успел бы
    // рассмотреть панель идущего перевода. Идёт дальше по «Дальше» (или когда шаг ушёл).
    let held = false;
    const startedNow = () => {
      const current = autoTranslateStore.get();
      if (current !== null && !started) {
        started = true;
        if (!current.paused) {
          held = true;
          void pauseAutoTranslate().catch(() => undefined);
        }
      }
      return started;
    };
    const release = () => {
      if (!held) return;
      held = false;
      void resumeAutoTranslate().catch(() => undefined);
    };
    // Шаги панели: пока она не открыта, они в счёте «шаг N из M»; переводить нечего — их нет.
    // Стоят, пока панель открыта: её не открыли («Пропустить») — шаги пропускаются, закрыли —
    // урок возвращается к шагу «откройте». Гостю — сначала вход (он бесплатный): вошёл —
    // урок идёт дальше, не вошёл — урок отложен.
    const inPanel = () => !guestNow() && !job() && (panelOpen() || !nothingLeft());
    return [
      open,
      {
        target: 'editor.autoCard',
        ...s.locked,
        mood: 'wink',
        when: guestNow,
        variant: () => (panelOpen() ? {} : { target: 'editor.auto' }),
        action: { hint: s.locked.hint, done: () => !guestNow() },
      },
      { target: 'editor.autoEngines', ...s.engines, when: inPanel, requires: panelOpen },
      ...(descriptor.features.dictionary
        ? [
            {
              target: 'editor.autoEngines' as const,
              title: s.dictionary.title,
              text: s.dictionary.missing,
              mood: 'think' as const,
              when: () => inPanel() && dictionaryNote(t, gameId) !== null,
              requires: panelOpen,
              // Словаря нет — предложить урок про него: собрать или понять, почему нельзя.
              // Язык не русский — урок не поможет, только подсказка.
              variant: (): LessonVariant => {
                const note = dictionaryNote(t, gameId) ?? s.dictionary.missing;
                if (note === s.dictionary.language) return { text: note };
                return {
                  text: note,
                  detour: {
                    lesson: 'dictionary',
                    label: s.dictionary.go,
                    skip: s.dictionary.skip,
                    resume: 'start',
                  },
                };
              },
            },
          ]
        : []),
      {
        target: 'editor.autoStart',
        title: s.start.title,
        text: s.start.text,
        when: inPanel,
        requires: panelOpen,
        // Движок не настроен — предложить урок по нему (окно настроек, раздел ИИ). Вся панель
        // в вырезе и работает: можно выбрать Google и начать, урок это засчитает.
        variant: (): LessonVariant => {
          const note = setupNote(t);
          if (note === null) return {};
          const engine = settingsStore.get()?.translation.engine;
          return {
            target: 'editor.autoCard',
            interactive: true,
            title: s.setup.title,
            text: note,
            mood: 'think',
            action: { hint: s.setup.hint, done: startedNow },
            detour: {
              lesson: engine === 'ollama' ? 'ai' : 'cloud',
              label: s.setup.go,
              skip: s.setup.skip,
              resume: 'start',
            },
          };
        },
        action: { hint: s.start.hint, done: startedNow },
      },
      {
        target: 'editor.auto',
        ...s.running,
        mood: 'happy',
        when: () => !guestNow() && (job() || started || !nothingLeft()),
        // Придержали — «Дальше», и перевод пойдёт; идёт — о прогрессе; закончился — что дальше;
        // не запускали — что можно и позже (урок отложен: главное не сделано).
        variant: () =>
          held ? s.held : job() ? {} : started ? s.finished : { ...s.later, mood: 'wink' },
        onNext: release,
        onLeave: release,
        unfinished: () => !started && !job(),
      },
      {
        target: 'editor.auto',
        ...s.guestLater,
        mood: 'wink',
        when: guestNow,
        unfinished: () => true,
      },
    ];
  },
};
