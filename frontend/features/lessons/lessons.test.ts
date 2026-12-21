import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DictionaryStatus } from '@shared/dictionary';
import type { GameDescriptor, IntegrationStatus } from '@shared/games';
import type { ModpackStatus } from '@shared/modpacks';
import type { Project } from '@shared/projects';
import { DEFAULT_SETTINGS, SettingsSchema, type Settings } from '@shared/settings';
import { en } from '../../locales/en';
import { ru } from '../../locales/ru';
import { MOCK_GAMES } from '../../platform/mock/fixtures';
import { navigationStore } from '../../app/navigation';
import { settingsStore } from '../../app/settings';
import { askProjectSetup, closeProjectSetup } from '../projects/project-ops';
import { panelTab } from '../editor/editor-panel';
import { accountStore } from '../account/account-store';
import { aiStore } from '../ai/ai-store';
import { sessionStore } from '../editor/editor-session';
import { createEditorStore } from '../editor/editor-store';
import { activeWorkspace } from '../modpacks/workspace/workspace-store';
import { placeCard } from './placement';
import { parseRich, richLength, richPlain } from './rich-text';
import {
  courseDone,
  LESSON_BY_ID,
  LESSONS,
  lessonAvailable,
  lessonDone,
  lessonsOf,
  nextLesson,
  offerDeclined,
} from './registry';
import { blockOf, hereOf, isOn, SETTINGS_SCREENS, type LessonDeps } from './screens';
import { canGoBack, progressOf, stepAfter, stepBefore } from './steps';
import { pathSteps } from './path';
import {
  beginLesson,
  closeLesson,
  currentIskraHome,
  heldLesson,
  lessonStore,
  resetIskraHome,
  resumeHeld,
  sendIskraHome,
  setLessonStep,
  startDetour,
} from './lesson-store';
import type { GameLessonContext, LessonId, LessonModule, LessonStep } from './types';

const [bg3, msc] = MOCK_GAMES as [GameDescriptor, GameDescriptor];

// Словарь игры в уроках — то, что задал тест.
const dictionary = vi.hoisted(() => ({ status: null as DictionaryStatus | null }));
vi.mock('../dictionary/dictionary-store', async (load) => ({
  ...(await load<Record<string, unknown>>()),
  dictionaryStatusOf: () => dictionary.status,
  refreshDictionary: () => Promise.resolve(dictionary.status),
}));

// Инструменты игры, папка MO2 и элементы на экране — то, что задал тест.
const world = vi.hoisted(() => ({
  integration: null as IntegrationStatus | null,
  modpacks: null as ModpackStatus | null,
  /** Якоря, которые сейчас на экране; `all` — все. */
  anchors: new Set<string>(),
  all: false,
}));
vi.mock('../integration/integration-store', async (load) => ({
  ...(await load<Record<string, unknown>>()),
  integrationStatusOf: () => world.integration,
}));
vi.mock('../modpacks/modpacks-store', async (load) => {
  const actual = await load<Record<string, unknown>>();
  return {
    ...actual,
    modpacksStatusOf: () => world.modpacks,
    modpacks: { ...(actual.modpacks as object), refresh: () => Promise.resolve() },
  };
});
/** Документ, в котором есть только якоря `world.anchors`: уроки ищут элементы по ним. */
const fakeDocument = {
  querySelectorAll: (selector: string) => {
    const id = /^\[data-lesson="(.+)"\]$/.exec(selector)?.[1];
    if (id === undefined || !(world.all || world.anchors.has(id))) return [];
    return [
      {
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 40, height: 20 }),
        closest: () => null,
      },
    ];
  },
};
const official = (
  state: DictionaryStatus['official']['state'],
  reason: DictionaryStatus['official']['reason'] = null,
): DictionaryStatus => ({
  language: 'ru',
  supported: true,
  official: { state, reason, imported: false, builtAt: null, names: 0, tags: 0, texts: 0 },
  user: 0,
});

/**
 * Открытый в редакторе проект: строки One, Two, Three; `translated` — сколько переведено.
 * `menu` — Three — строка меню настроек мода (MCM); `machineKeys` — черновики ИИ по ключам.
 */
function openProject(
  options: {
    translated?: number;
    machine?: number;
    machineKeys?: string[];
    menu?: boolean;
    language?: string;
    sample?: boolean;
  } = {},
) {
  const keys = ['h1', 'h2', 'h3'];
  const translations = Object.fromEntries(
    keys.slice(0, options.translated ?? 0).map((key) => [key, `Перевод ${key}`]),
  );
  const project: Project = {
    schemaVersion: 4,
    id: '0c1d2e3f-4a5b-4c6d-8e7f-001122334455',
    gameId: 'bg3',
    revision: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    source: { path: 'D:\\Mods\\Mod.pak', format: 'pak', sha256: null, size: null, entry: null },
    target: { language: options.language ?? 'ru' },
    meta: { name: 'Mod_RU', author: 'A', description: '', uuid: 'u' },
    translations,
    rows: {
      bookmarked: [],
      hidden: [],
      technical: {},
      machine: options.machineKeys ?? keys.slice(0, options.machine ?? 0),
    },
    custom: [],
    stats: { total: 3, translated: options.translated ?? 0 },
  };
  const store = createEditorStore({
    strings: [
      { key: 'h1', text: 'One' },
      { key: 'h2', text: 'Two' },
      options.menu === true
        ? {
            key: 'h3',
            text: 'Three',
            menu: {
              kind: 'setting' as const,
              item: 'mod/setting:three',
              name: 'Three',
              path: [],
              pathKinds: [],
              field: 'name' as const,
              order: 0,
            },
          }
        : { key: 'h3', text: 'Three' },
    ],
    project,
    // С меню сводка нужна сразу: урок переключает часть списка.
    schedule: options.menu === true ? (run) => run() : () => undefined,
  });
  sessionStore.set({
    gameId: 'bg3',
    projectId: project.id,
    phase: 'ready',
    progress: { opId: '', phase: null, done: 0, total: 0 },
    doc: { sample: options.sample === true } as never,
    store,
    error: null,
    baseRevision: 1,
    saving: false,
    savedAt: null,
  });
  return store;
}

/** Без входа — гость; уроки смотрят на это сами, когда до шага дошли. */
const ACCOUNT = accountStore.get();
const asMember = () => accountStore.set({ ...ACCOUNT, tier: 'participant' });
afterEach(() => {
  dictionary.status = null;
  sessionStore.set(null);
  settingsStore.set(null);
  accountStore.set(ACCOUNT);
  aiStore.set((state) => ({ ...state, status: null }));
});

const context = (
  descriptor: GameDescriptor,
  extra: Partial<GameLessonContext> = {},
): GameLessonContext => ({
  t: ru,
  guest: false,
  gameId: descriptor.id,
  descriptor,
  sample: descriptor.features.sampleMod,
  openSample: () => undefined,
  ...extra,
});

const stepsOf = (lesson: LessonModule, descriptor: GameDescriptor, extra = {}): LessonStep[] =>
  lesson.scope === 'app'
    ? lesson.steps({ t: ru, guest: false })
    : lesson.steps(context(descriptor, extra));

const targets = (steps: LessonStep[]) => steps.map((step) => step.target);

const withDone = (done: Partial<Record<LessonId, number>>, offers = {}): Settings =>
  SettingsSchema.parse({ onboarding: { tours: done, offers } });

describe('уроки: реестр и тексты', () => {
  it('у каждого урока свой id, название и подсказка в обеих локалях', () => {
    expect(new Set(LESSONS.map((lesson) => lesson.id)).size).toBe(LESSONS.length);
    for (const lesson of LESSONS) {
      expect(LESSON_BY_ID[lesson.id]).toBe(lesson);
      for (const locale of [ru, en]) {
        expect(locale.lessons.names[lesson.id]).not.toBe('');
        expect(locale.lessons.hints[lesson.id]).not.toBe('');
      }
    }
  });

  it('у каждого урока, который Искра предлагает, есть реплика предложения в обеих локалях', () => {
    for (const lesson of LESSONS.filter((item) => item.offer)) {
      for (const locale of [ru, en]) {
        const offers = locale.lessons.offers as Record<string, string>;
        expect(offers[lesson.id], lesson.id).toMatch(/\S/);
      }
    }
  });

  it('шаги собираются для каждой игры, гостя и участника; у шага есть заголовок и текст', () => {
    for (const descriptor of [bg3, msc]) {
      for (const guest of [false, true]) {
        for (const lesson of LESSONS.filter((item) => lessonAvailable(item, descriptor))) {
          const steps = stepsOf(lesson, descriptor, { guest });
          expect(steps.length, `${descriptor.id}/${lesson.id}`).toBeGreaterThan(0);
          for (const step of steps) {
            expect(step.title).toMatch(/\S/);
            expect(step.text).toMatch(/\S/);
            if (step.action !== undefined) expect(step.action.hint).toMatch(/\S/);
          }
        }
      }
    }
  });

  it('уроки по возможностям игры: у MSC нет сборок, у игры без ИИ нет авто-перевода и проверки', () => {
    expect(lessonsOf('modpacks', msc)).toEqual([]);
    expect(lessonsOf('modpacks', bg3).map((lesson) => lesson.id)).toEqual([
      'modpacks',
      'modpack',
      'modpackChecks',
    ]);
    const noAi: GameDescriptor = { ...msc, features: { ...msc.features, autoTranslate: false } };
    const course = lessonsOf('first', noAi).map((lesson) => lesson.id);
    expect(course).not.toContain('auto');
    expect(course).not.toContain('review');
    expect(lessonsOf('extras', noAi).map((lesson) => lesson.id)).not.toContain('ai');
    // Уроки по игре без игры недоступны, знакомство с программой — всегда.
    expect(lessonsOf('first', null)).toEqual([]);
    expect(lessonsOf('basics', null).map((lesson) => lesson.id)).toEqual(['intro']);
  });
});

describe('уроки: содержание', () => {
  it('знакомство: хаб, профиль, Искра, настройки (как в заголовке) — и выбор игры', () => {
    const steps = stepsOf(LESSON_BY_ID.intro, bg3);
    expect(targets(steps)).toEqual([
      undefined,
      'hub.games',
      'titlebar.profile',
      'help',
      'titlebar.settings',
      'hub.games',
    ]);
    expect(steps.at(-1)?.action).toBeDefined();
  });

  it('экран игры: разделы и форматы файлов — по возможностям игры; в конце — дорога в хаб', () => {
    expect(targets(stepsOf(LESSON_BY_ID.game, bg3))).toEqual([
      'game.integration',
      'game.open',
      'game.projects',
      'game.tabs',
      'game.hub',
    ]);
    const steps = stepsOf(LESSON_BY_ID.game, msc);
    expect(steps.find((step) => step.target === 'game.tabs')?.text).toBe(
      ru.lessons.steps.game.tabs.dictionary,
    );
    expect(steps[1]?.text).toContain('dll');
  });

  it('открытие мода: шаг про инструменты — только если их нет; «Открыть пробный» — где он есть', () => {
    const steps = stepsOf(LESSON_BY_ID.open, bg3);
    // Статус инструментов неизвестен — шаг про них не показывается.
    expect(steps[0]?.when?.()).toBe(false);
    expect(steps[1]?.action?.assist?.label).toBe(ru.lessons.steps.open.drop.assist);
    const bare = stepsOf(LESSON_BY_ID.open, msc, { sample: false });
    expect(bare[1]?.action?.assist).toBeUndefined();
  });

  it('открытие мода: дальше окно нового проекта — язык, имя, автор и «Создать проект»', () => {
    const steps = stepsOf(LESSON_BY_ID.open, bg3);
    // Шаг про инструменты — посередине, без подсветки: кнопку покажет урок «Инструменты игры».
    expect(targets(steps)).toEqual([
      undefined,
      'game.open',
      'setup.language',
      'setup.name',
      'setup.author',
      'setup.create',
      'game.open',
    ]);
    const setup = steps.slice(2, -1);
    // Шаги идут в окне, его поля работают и пока Искра рассказывает; окна нет — шаг отменён.
    expect(setup.every((step) => step.inWindow === true && step.requires?.() === false)).toBe(true);
    expect(setup.slice(0, 3).every((step) => step.interactive === true)).toBe(true);
    // «Отмена» и крестик окна работают на каждом его шаге.
    expect(setup.every((step) => step.exits?.includes('setup.cancel') === true)).toBe(true);
    expect(steps[5]?.action?.hint).toBe(ru.lessons.steps.open.create.hint);
    // «Создать проект» не пропустить: передумали — «Отмена» окна.
    expect(steps[5]?.action?.required).toBe(true);
    // Окно не открыто — назад, к открытию мода (шаги окна пропускаются).
    expect(stepBefore(steps, 5)).toBe(1);
  });

  it('авто-перевод гостю: вход — шаг урока; вошёл — урок идёт дальше, нет — отложен', () => {
    const steps = stepsOf(LESSON_BY_ID.auto, bg3);
    // Шаг про словарь — у игры со словарём, показывается, только когда с ним не всё в порядке.
    expect(targets(steps)).toEqual([
      'editor.auto',
      'editor.autoCard',
      'editor.autoEngines',
      'editor.autoEngines',
      'editor.autoStart',
      'editor.auto',
      'editor.auto',
    ]);
    openProject({ translated: 1 });
    const locked = steps[1];
    const guestLater = steps.at(-1);
    expect(locked?.when?.()).toBe(true);
    expect(locked?.action?.done()).toBe(false);
    expect(steps[2]?.when?.()).toBe(false);
    expect(guestLater?.when?.()).toBe(true);
    expect(guestLater?.unfinished?.()).toBe(true);
    // Вошёл посреди урока: шаг входа сделан, дальше — движки и запуск.
    asMember();
    expect(locked?.action?.done()).toBe(true);
    expect(locked?.when?.()).toBe(false);
    expect(guestLater?.when?.()).toBe(false);
    const noDictionary: GameDescriptor = {
      ...bg3,
      features: { ...bg3.features, dictionary: false },
    };
    expect(stepsOf(LESSON_BY_ID.auto, noDictionary)).toHaveLength(6);
  });

  it('авто-перевод: переводить нечего — Искра так и говорит, вместо «нажмите»', () => {
    const s = ru.lessons.steps.auto;
    openProject({ translated: 3 });
    const [open] = stepsOf(LESSON_BY_ID.auto, bg3);
    expect(open?.variant?.()).toMatchObject({ title: s.nothing.title, action: undefined });
    openProject({ translated: 1 });
    expect(open?.variant?.()).toEqual({});
  });

  it('авто-перевод: словарь не собран, устарел, собрать нельзя или язык не русский', () => {
    const s = ru.lessons.steps.auto.dictionary;
    const step = stepsOf(LESSON_BY_ID.auto, bg3)[3];
    const note = () => step?.variant?.().text;
    openProject({ translated: 1 });
    dictionary.status = official('missing');
    expect(note()).toBe(s.missing);
    dictionary.status = official('outdated');
    expect(note()).toBe(s.outdated);
    dictionary.status = official('missing', 'no-tool');
    expect(note()).toBe(s.noTool);
    dictionary.status = official('missing', 'no-game');
    expect(note()).toBe(s.noGame);
    openProject({ translated: 1, language: 'uk' });
    expect(note()).toBe(s.language);
  });

  it('авто-перевод: движок не настроен — подсказка вместо «Начать перевод»; перевод закончился', () => {
    const s = ru.lessons.steps.auto;
    const steps = stepsOf(LESSON_BY_ID.auto, bg3);
    const start = steps[4];
    settingsStore.set(SettingsSchema.parse({ translation: { engine: 'ollama' } }));
    aiStore.set((state) => ({ ...state, status: { server: 'missing', installed: [] } as never }));
    const setup = start?.variant?.();
    expect(setup?.title).toBe(s.setup.title);
    expect(setup?.text).toContain(s.setup.localReasons.missing);
    expect(setup?.action?.hint).toBe(s.setup.hint);
    settingsStore.set(SettingsSchema.parse({ translation: { engine: 'google' } }));
    expect(start?.variant?.()).toEqual({});
    // Перевод в уроке не запускали — шаг о том, что его можно запустить и позже; урок отложен.
    expect(steps[5]?.variant?.()).toMatchObject(s.later);
    expect(steps[5]?.unfinished?.()).toBe(true);
  });

  it('редактор: всё переведено — поправить любую строку; гостю авто-перевод — после входа', () => {
    const s = ru.lessons.steps.editor;
    const store = openProject({ translated: 3 });
    const [table] = stepsOf(LESSON_BY_ID.editor, bg3);
    const done = table?.variant?.();
    expect(done?.text).toBe(s.table.done);
    expect(done?.action?.hint).toBe(s.table.doneHint);
    expect(done?.action?.done()).toBe(false);
    store.setText('h1', 'Другой перевод');
    openProject({ translated: 1 });
    expect(table?.variant?.()).toEqual({});
    const guest = stepsOf(LESSON_BY_ID.editor, bg3, { guest: true });
    expect(guest.find((step) => step.target === 'editor.auto')?.text).toBe(s.auto.guest);
  });

  it('сборка: меню «куда» — как у кнопки: у пробного мода и игры без установки его нет', () => {
    const s = ru.lessons.steps.pack;
    openProject({ translated: 1 });
    // Шаг про инструменты — посередине; последний — «соберём потом», если не собрали.
    expect(targets(stepsOf(LESSON_BY_ID.pack, bg3))).toEqual([
      undefined,
      'editor.pack',
      'editor.packMenu',
      'editor.pack',
    ]);
    const single: GameDescriptor = { ...bg3, features: { ...bg3.features, install: false } };
    expect(targets(stepsOf(LESSON_BY_ID.pack, single))).toEqual([
      undefined,
      'editor.pack',
      'editor.pack',
    ]);
    openProject({ translated: 1, sample: true });
    const sample = stepsOf(LESSON_BY_ID.pack, bg3);
    expect(targets(sample)).toEqual([undefined, 'editor.pack', 'editor.pack']);
    expect(sample[1]?.text).toBe(s.sample);
    expect(sample[1]?.action).toBeUndefined();
    // Инструменты неизвестны — считаем, что есть: шаг про них не нужен.
    expect(sample[0]?.when?.()).toBe(false);
    openProject({ translated: 0 });
    expect(stepsOf(LESSON_BY_ID.pack, bg3)[1]?.variant?.().text).toContain(s.empty);
  });

  it('проверка без строк от ИИ: один шаг — сначала авто-перевод (гостю — вход)', () => {
    const s = ru.lessons.steps.review;
    expect(targets(stepsOf(LESSON_BY_ID.review, bg3))).toEqual(['editor.filters']);
    expect(stepsOf(LESSON_BY_ID.review, bg3, { guest: true })[0]?.text).toBe(s.nothing.guest);
  });

  it('словарь: не собран или устарел — собрать (действие); собрать нельзя — почему', () => {
    const s = ru.lessons.steps.dictionary;
    const [first] = stepsOf(LESSON_BY_ID.dictionary, bg3);
    dictionary.status = official('missing');
    expect(first?.variant?.()).toMatchObject({ text: s.missing, action: { hint: s.buildHint } });
    expect(first?.variant?.().action?.done()).toBe(false);
    dictionary.status = official('outdated');
    expect(first?.variant?.().action?.hint).toBe(s.rebuildHint);
    dictionary.status = official('missing', 'no-tool');
    // Собрать нельзя — Искра предлагает урок «Инструменты игры» и вернётся сюда.
    expect(first?.variant?.()).toMatchObject({
      text: s.noTool,
      mood: 'think',
      detour: { lesson: 'integration', resume: 'here' },
    });
    dictionary.status = official('ready');
    expect(first?.variant?.()).toEqual({});
    // Урок ждёт, пока экран узнает, собран ли словарь.
    expect(LESSON_BY_ID.dictionary.ready?.('bg3')).toBe(true);
    dictionary.status = null;
    expect(LESSON_BY_ID.dictionary.ready?.('bg3')).toBe(false);
  });

  it('знакомство: уже вошли — профиль не зовёт во вход', () => {
    const profile = stepsOf(LESSON_BY_ID.intro, bg3).find(
      (step) => step.target === 'titlebar.profile',
    );
    expect(profile?.variant?.()).toEqual({});
    const before = accountStore.get();
    accountStore.set({ ...before, tier: 'participant', user: { name: 'Anickon' } as never });
    expect(profile?.variant?.()).toEqual({ text: ru.lessons.steps.intro.profile.signedIn });
    accountStore.set(before);
  });
});

describe('уроки: цепочки («сначала сделаем это»)', () => {
  afterEach(() => closeLesson());

  it('чего-то не хватает — шаг предлагает урок про это', () => {
    openProject({ translated: 1 });
    dictionary.status = official('missing', 'no-game');
    const auto = stepsOf(LESSON_BY_ID.auto, bg3);
    // Словаря нет — урок «Словарь», авто-перевод потом с начала (панель уже закрыта).
    expect(auto[3]?.variant?.().detour).toMatchObject({ lesson: 'dictionary', resume: 'start' });
    // Язык не русский — урок не поможет: только подсказка.
    openProject({ translated: 1, language: 'uk' });
    expect(auto[3]?.variant?.().detour).toBeUndefined();
    // Локальный ИИ не готов — урок «Локальный ИИ».
    settingsStore.set(SettingsSchema.parse({ translation: { engine: 'ollama' } }));
    aiStore.set((state) => ({ ...state, status: { server: 'missing', installed: [] } as never }));
    expect(auto[4]?.variant?.().detour).toMatchObject({ lesson: 'ai', resume: 'start' });
    // Нет инструментов: открыть мод и собрать — урок «Инструменты игры», потом сюда же.
    expect(stepsOf(LESSON_BY_ID.open, bg3)[0]?.detour).toMatchObject({
      lesson: 'integration',
      resume: 'here',
    });
    expect(stepsOf(LESSON_BY_ID.pack, bg3)[0]?.detour?.lesson).toBe('integration');
    // В словаре: нет папки игры — короткий заход «Папка игры», нет Divine — «Инструменты игры».
    const [official_] = stepsOf(LESSON_BY_ID.dictionary, bg3);
    dictionary.status = official('unavailable', 'no-game');
    expect(official_?.variant?.().detour?.lesson).toBe('gamePath');
    dictionary.status = official('unavailable', 'no-tool');
    expect(official_?.variant?.().detour?.lesson).toBe('integration');
    expect(LESSON_BY_ID.gamePath.hidden).toBe(true);
  });

  it('путь к экрану урока — по кнопкам: выйти из редактора, вкладка, шестерёнка и раздел', () => {
    const route = (from: Parameters<typeof pathSteps>[1], to: Parameters<typeof pathSteps>[2]) =>
      pathSteps(ru, from, to).map((step) => [step.screen, step.target]);
    expect(route('editor', 'dictionary')).toEqual([
      ['editor', 'editor.exit'],
      ['game', 'game.tab.dictionary'],
    ]);
    // Кнопка интеграции есть на любой вкладке игры: из редактора — только выйти.
    expect(route('editor', 'gameAny')).toEqual([['editor', 'editor.exit']]);
    expect(route('dictionary', 'gameAny')).toEqual([]);
    expect(route('modpack', 'dictionary')).toEqual([
      ['modpack', 'modpack.exit'],
      ['modpacks', 'game.tab.dictionary'],
    ]);
    // Настройки открываются отовсюду: из редактора выходить не нужно.
    expect(route('editor', 'ai')).toEqual([
      ['editor', 'titlebar.settings'],
      ['editor', 'settings.nav.ai'],
    ]);
    expect(route('dictionary', 'dictionary')).toEqual([]);
    // Шаг раздела настроек — в их окне.
    expect(pathSteps(ru, 'game', 'cloud')[1]?.inWindow).toBe(true);
  });

  it('урок на паузе ждёт; после того урока — обратно, с начала или с того же шага', () => {
    const place = { projectId: 'p1', modpackId: null };
    beginLesson('auto', 'bg3', place);
    setLessonStep(2, 1);
    startDetour('dictionary', 'bg3', 'editor', 'start');
    const detour = lessonStore.get().session;
    expect(detour).toMatchObject({ id: 'dictionary', from: 'editor', index: 0, place });
    expect(heldLesson(lessonStore.get())?.session.id).toBe('auto');
    // Ещё глубже: для словаря нужна папка игры.
    setLessonStep(3, 1);
    startDetour('integration', 'bg3', 'dictionary', 'here');
    expect(lessonStore.get().held.map((item) => item.session.id)).toEqual(['auto', 'dictionary']);
    // Вернулись к словарю на тот же шаг, потом к авто-переводу с начала.
    expect(resumeHeld()).toMatchObject({ id: 'dictionary', index: 3, phase: 'run' });
    expect(resumeHeld()).toMatchObject({ id: 'auto', index: 0, place });
    expect(resumeHeld()).toBeNull();
    // Урок, начатый как обычно, цепочку забывает.
    startDetour('dictionary', 'bg3', 'editor', 'start');
    beginLesson('game', 'bg3', place);
    expect(lessonStore.get().held).toEqual([]);
  });

  it('«Инструменты игры»: кнопка, «Что сделать», дела по одному, MO2 и «готово»', () => {
    const steps = stepsOf(LESSON_BY_ID.integration, bg3);
    expect(targets(steps)).toEqual([
      'game.integration',
      'integration.next',
      'integration.next',
      'integration.next',
      'integration.next',
      'integration.mo2',
      'integration.next',
    ]);
    // Кнопку не пропустить: без панели урок не о чем.
    expect(steps[0]?.action?.required).toBe(true);
    // Шаги в панели — над ней и стоят, пока она открыта.
    const inPanel = steps.slice(1);
    expect(inPanel.every((step) => step.above === true && step.requires !== undefined)).toBe(true);
    // Кончился — панель закрывается; без инструментов для модов урок не засчитан.
    expect(LESSON_BY_ID.integration.onEnd).toBeDefined();
    expect(steps.at(-1)?.unfinished?.()).toBe(true);
    // У игры без сборок про MO2 не говорим, зато есть компонент для игры.
    expect(targets(stepsOf(LESSON_BY_ID.integration, msc))).not.toContain('integration.mo2');
    expect(targets(stepsOf(LESSON_BY_ID.integration, msc))).toContain('integration.next');
    expect(LESSON_BY_ID.integration.screen).toBe('gameAny');
    const here = (screen: 'game' | 'dictionary' | 'editor') => ({
      screen,
      gameId: 'bg3' as const,
      settings: null,
    });
    expect(isOn('gameAny', 'bg3', here('dictionary'))).toBe(true);
    expect(isOn('gameAny', 'bg3', here('game'))).toBe(true);
    expect(isOn('gameAny', 'bg3', here('editor'))).toBe(false);
  });
});

/**
 * Человек жмёт «Пропустить» (у выбора — «нет», у рассказа — «Дальше») на каждом шаге, как
 * это делает урок: возвращает реплики, которые он увидел. Урок должен идти только вперёд и
 * кончиться; не вставать на шаг, который тут же вернул бы его назад (так и был цикл); не
 * показывать один текст дважды (будто урок завис) и не звать к элементу, которого нет.
 */
function skipThrough(steps: readonly LessonStep[]): string[] {
  const seen: string[] = [];
  let at = stepAfter(steps, -1, 1);
  for (let guard = 0; at !== 'end' && at !== 'start'; guard += 1) {
    expect(guard).toBeLessThan(steps.length);
    const raw = steps[at] as LessonStep;
    const step = raw.variant === undefined ? raw : { ...raw, ...raw.variant() };
    expect(raw.requires?.() ?? true, step.title).toBe(true);
    const present = step.target === undefined || world.all || world.anchors.has(step.target);
    // Необязательного элемента нет — урок проходит мимо, не показывая шаг.
    if (present || step.optional !== true) {
      expect(present, `${step.title}: ${step.target}`).toBe(true);
      seen.push(`${step.title} | ${step.text}`);
      // «Создать проект» и дорогу к экрану урока не пропустить: дальше — только сделав.
      if (step.detour === undefined && step.action?.required === true) break;
      raw.onSkip?.();
    }
    const next = stepAfter(steps, at, 1);
    if (next !== 'end') expect(next).toBeGreaterThan(at);
    at = next;
  }
  expect(new Set(seen).size).toBe(seen.length);
  return seen;
}
const titles = (seen: string[]) => seen.map((line) => line.split(' | ')[0]);

describe('уроки: «Пропустить» на каждом шаге', () => {
  const status = (patch: Partial<IntegrationStatus> = {}): IntegrationStatus => ({
    gameId: 'bg3',
    gamePath: { path: 'C:\\Games\\BG3', source: 'auto', valid: true },
    tools: [
      { id: 'divine', state: 'installed', installedVersion: '1.20.4' },
      { id: 'dotnet8', state: 'installed', installedVersion: '8.0.22' },
    ],
    components: [],
    canOpen: true,
    canPack: true,
    ...patch,
  });
  const noDivine = (patch: Partial<IntegrationStatus> = {}) =>
    status({
      tools: [
        { id: 'divine', state: 'missing', installedVersion: null },
        { id: 'dotnet8', state: 'installed', installedVersion: '8.0.22' },
      ],
      canOpen: false,
      canPack: false,
      ...patch,
    });
  const on = (...anchors: string[]) => {
    world.anchors = new Set(anchors);
  };
  beforeEach(() => {
    vi.stubGlobal('document', fakeDocument);
    navigationStore.set({
      route: { name: 'game', gameId: 'bg3', section: 'projects' },
      previous: null,
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    activeWorkspace.set(null);
    world.integration = null;
    world.modpacks = null;
    world.anchors = new Set();
    world.all = false;
    closeProjectSetup();
  });
  const s = ru.lessons.steps;

  it('«Открытие мода»: пропустили мод — шаги окна не держат урок, Искра говорит «потом»', () => {
    world.integration = status();
    on('game.open', 'game.integration');
    expect(titles(skipThrough(stepsOf(LESSON_BY_ID.open, bg3)))).toEqual([
      s.open.drop.title,
      s.open.later.title,
    ]);
  });

  it('«Открытие мода»: пропустили инструменты — мод не открыть, об этом и последний шаг', () => {
    world.integration = noDivine();
    on('game.open', 'game.integration');
    const steps = stepsOf(LESSON_BY_ID.open, bg3);
    const seen = skipThrough(steps);
    expect(titles(seen)).toEqual([s.open.tools.title, s.open.later.title]);
    expect(seen[1]).toContain(s.open.later.noTools);
    // Мод не открыли — урок не засчитан (раньше «пройден» и без инструментов).
    expect(steps.at(-1)?.unfinished?.()).toBe(true);
  });

  it('«Открытие мода»: в окне нового проекта — до «Создать проект», его не пропустить', () => {
    world.integration = status();
    askProjectSetup('bg3', 'p1');
    on('game.open', 'setup.language', 'setup.name', 'setup.author', 'setup.create');
    expect(titles(skipThrough(stepsOf(LESSON_BY_ID.open, bg3)))).toEqual([
      s.open.drop.title,
      s.open.language.title,
      s.open.name.title,
      s.open.author.title,
      s.open.create.title,
    ]);
  });

  it('«Инструменты игры»: пропустили дело — следующее дело, а не то же самое', () => {
    world.integration = noDivine({ gamePath: null });
    world.modpacks = { gameId: 'bg3', source: null };
    on(
      'game.integration',
      'integration.next',
      'integration.tools',
      'integration.path',
      'integration.mo2',
    );
    const steps = stepsOf(LESSON_BY_ID.integration, bg3);
    expect(titles(skipThrough(steps))).toEqual([
      s.integration.next.title,
      s.integration.tool.title('LSLib Divine'),
      s.integration.path.title,
      s.integration.mo2.title,
      s.integration.doneLater.title,
    ]);
    // Первое дело — в «Что сделать», следующее — в своём разделе панели.
    const path = steps.find((step) => step.title === s.integration.path.title);
    expect(path?.variant?.().target).toBe('integration.path');
    const divine = steps.find((step) => step.title === s.integration.tool.title('LSLib Divine'));
    expect(divine?.variant?.().target).toBe('integration.next');
  });

  it('«Инструменты игры»: кнопку не пропустить; закончили без Divine — урок отложен', () => {
    world.integration = noDivine();
    on('game.integration');
    const steps = stepsOf(LESSON_BY_ID.integration, bg3);
    expect(titles(skipThrough(steps))).toEqual([s.integration.button.title]);
    expect(steps.at(-1)?.unfinished?.()).toBe(true);
    world.integration = status();
    expect(steps.at(-1)?.unfinished?.()).toBe(false);
  });

  it('«Папка игры»: кнопка, папка, «готово»; не указали — урок отложен', () => {
    world.integration = status({ gamePath: null });
    on('game.integration', 'integration.next', 'integration.path');
    const steps = stepsOf(LESSON_BY_ID.gamePath, bg3);
    expect(titles(skipThrough(steps))).toEqual([s.gamePath.path.title, s.gamePath.later.title]);
    expect(steps.at(-1)?.unfinished?.()).toBe(true);
    world.integration = status();
    expect(steps.at(-1)?.unfinished?.()).toBe(false);
    expect(steps.at(-1)?.variant?.()).toEqual({});
  });

  it('«Инструменты игры»: всё готово и MO2 выбран — рассказ без дел', () => {
    world.integration = status();
    world.modpacks = { gameId: 'bg3', source: { path: 'D:\\MO2' } as never };
    // Панель уже открыта (урок начат из другого): кнопку не показываем.
    on('game.integration', 'integration.next', 'integration.mo2');
    const seen = skipThrough(stepsOf(LESSON_BY_ID.integration, bg3));
    expect(titles(seen)).toEqual([s.integration.mo2.title, s.integration.done.title]);
    expect(seen[0]).toContain(s.integration.mo2.ready);
  });

  it('«Авто-перевод»: панель не открыли — её шаги пропускаются', () => {
    asMember();
    openProject({ translated: 1 });
    on('editor.auto', 'editor.table');
    expect(titles(skipThrough(stepsOf(LESSON_BY_ID.auto, bg3)))).toEqual([
      s.auto.open.title,
      s.auto.later.title,
    ]);
  });

  it('«Авто-перевод» гостю: вход, а не вошёл — «продолжим после входа»', () => {
    openProject({ translated: 1 });
    on('editor.auto', 'editor.autoCard');
    expect(titles(skipThrough(stepsOf(LESSON_BY_ID.auto, bg3)))).toEqual([
      s.auto.open.title,
      s.auto.locked.title,
      s.auto.guestLater.title,
    ]);
  });

  it('«Авто-перевод»: в панели — движки, словарь, запуск, «когда будете готовы»', () => {
    asMember();
    openProject({ translated: 1 });
    dictionary.status = official('missing');
    on('editor.auto', 'editor.autoCard', 'editor.autoEngines', 'editor.autoStart');
    expect(titles(skipThrough(stepsOf(LESSON_BY_ID.auto, bg3)))).toEqual([
      s.auto.open.title,
      s.auto.engines.title,
      s.auto.dictionary.title,
      s.auto.start.title,
      s.auto.later.title,
    ]);
  });

  it('«Сборка перевода»: пропустили инструменты или кнопку — без меню и с «потом»', () => {
    openProject({ translated: 1 });
    world.integration = noDivine();
    on('editor.pack');
    expect(titles(skipThrough(stepsOf(LESSON_BY_ID.pack, bg3)))).toEqual([
      s.pack.tools.title,
      s.pack.later.title,
    ]);
    // «Упаковать» пропустили — меню не ждём, а урок отложен: «соберёте, когда будете готовы».
    world.integration = status();
    const steps = stepsOf(LESSON_BY_ID.pack, bg3);
    const seen = skipThrough(steps);
    expect(titles(seen)).toEqual([s.pack.button.title, s.pack.later.title]);
    expect(seen[1]).toContain(s.pack.later.button);
    expect(steps.at(-1)?.unfinished?.()).toBe(true);
  });

  it('«Редактор»: панель слева — вкладки мода, словаря и проверки, нужная открывается сама', () => {
    openProject({ translated: 1 });
    on('editor.table', 'editor.progress', 'editor.filters', 'editor.search', 'editor.side');
    on(
      ...[...world.anchors],
      'editor.tab.dictionary',
      'editor.tab.checks',
      'editor.auto',
      'editor.pack',
    );
    const steps = stepsOf(LESSON_BY_ID.editor, bg3);
    expect(titles(skipThrough(steps))).toEqual([
      s.editor.table.title,
      s.editor.progress.title,
      s.editor.filters.title,
      s.editor.search.title,
      s.editor.side.title,
      s.editor.dictionaryTab.title,
      s.editor.dictionaryPanel.title,
      s.editor.checksTab.title,
      s.editor.checksPanel.title,
      s.editor.auto.title,
      s.editor.pack.title,
    ]);
    // Рассказ о вкладке открывает её сам: человек мог быть на другой или пропустить нажатие.
    steps.find((step) => step.title === s.editor.checksPanel.title)?.onShow?.();
    expect(panelTab()).toBe('checks');
    steps.find((step) => step.title === s.editor.side.title)?.onShow?.();
    expect(panelTab()).toBe('mod');
  });

  it('«Черновики ИИ»: фильтр не нажали — кнопок под ним не ждём', () => {
    openProject({ translated: 2, machine: 2 });
    on('editor.machine', 'editor.table');
    expect(titles(skipThrough(stepsOf(LESSON_BY_ID.review, bg3)))).toEqual([
      s.review.filter.title,
      s.review.row.title,
    ]);
  });

  it('«Черновики ИИ»: черновики только в меню настроек — урок открывает эту часть списка', () => {
    const store = openProject({ translated: 3, machineKeys: ['h3'], menu: true });
    expect(store.getSummary()).toMatchObject({ part: 'mod', view: { machine: 0 } });
    stepsOf(LESSON_BY_ID.review, bg3)[0]?.onShow?.();
    expect(store.getSummary()).toMatchObject({ part: 'menu', view: { machine: 1 } });
  });

  it('«Редактор»: у мода с меню настроек — шаг про вкладки «Тексты мода» и «Меню настроек»', () => {
    openProject({ translated: 1, menu: true });
    on(
      'editor.table',
      'editor.progress',
      'editor.filters',
      'editor.parts',
      'editor.search',
      'editor.side',
      'editor.tab.dictionary',
      'editor.tab.checks',
      'editor.auto',
      'editor.pack',
    );
    const seen = titles(skipThrough(stepsOf(LESSON_BY_ID.editor, bg3)));
    expect(seen.slice(0, 5)).toEqual([
      s.editor.table.title,
      s.editor.progress.title,
      s.editor.filters.title,
      s.editor.parts.title,
      s.editor.search.title,
    ]);
  });

  it('«Экран сборки»: строки — нажать, подробности — если открыли; меню модов — если оно есть', () => {
    on(
      'modpack.mods',
      'modpack.filters',
      'modpack.rows',
      'modpack.packName',
      'editor.pack',
      'modpack.rescan',
    );
    const steps = stepsOf(LESSON_BY_ID.modpack, bg3);
    expect(titles(skipThrough(steps))).toEqual([
      s.modpack.mods.title,
      s.modpack.filters.title,
      s.modpack.rows.title,
      s.modpack.packName.title,
      s.modpack.pack.title,
      s.modpack.rescan.title,
    ]);
    // Нажать на строку — шаг-действие: сделано, когда справа открылись подробности.
    const rows = steps.find((step) => step.target === 'modpack.rows');
    expect(rows?.action?.done()).toBe(false);
    on(...[...world.anchors], 'modpack.detail', 'modpack.menus', 'modpack.auto');
    expect(rows?.action?.done()).toBe(true);
    // Подробности уже открыты — нажимать незачем.
    expect(rows?.variant?.()).toEqual({ action: undefined });
    expect(titles(skipThrough(stepsOf(LESSON_BY_ID.modpack, bg3)))).toEqual([
      s.modpack.mods.title,
      s.modpack.menus.title,
      s.modpack.filters.title,
      s.modpack.rows.title,
      s.modpack.detail.title,
      s.modpack.auto.title,
      s.modpack.packName.title,
      s.modpack.pack.title,
      s.modpack.rescan.title,
    ]);
    expect(LESSON_BY_ID.modpack.version).toBe(3);
  });

  it('«Проверка сборки»: вкладку не открыли — уточнений и кнопок не ждём; ошибок нет — так и сказать', () => {
    on(
      'modpack.view.checks',
      'modpack.refine',
      'modpack.bulk',
      'modpack.rows',
      'modpack.view.done',
      'modpack.changes',
    );
    expect(titles(skipThrough(stepsOf(LESSON_BY_ID.modpackChecks, bg3)))).toEqual([
      s.modpackChecks.tab.title,
      s.modpackChecks.row.title,
      s.modpackChecks.fixed.title,
      s.modpackChecks.changes.title,
    ]);
    // «Проверка» открыта: вкладка сделана, дальше — что не так и «Исправить».
    const screen = (filter: string, checks: number) =>
      activeWorkspace.set({ store: { get: () => ({ filter, counts: { checks } }) } } as never);
    screen('check-markup', 3);
    const steps = stepsOf(LESSON_BY_ID.modpackChecks, bg3);
    expect(steps[0]?.action?.done()).toBe(true);
    expect(titles(skipThrough(steps))).toEqual([
      s.modpackChecks.tab.title,
      s.modpackChecks.reasons.title,
      s.modpackChecks.fix.title,
      s.modpackChecks.row.title,
      s.modpackChecks.fixed.title,
      s.modpackChecks.changes.title,
    ]);
    screen('all', 0);
    expect(steps[0]?.variant?.()).toEqual({ text: s.modpackChecks.tab.clean });
    expect(steps[0]?.action?.done()).toBe(false);
  });

  it('«Словарь»: без игры — «Позже», и урок идёт дальше', () => {
    dictionary.status = official('unavailable', 'no-game');
    world.all = true;
    const seen = skipThrough(stepsOf(LESSON_BY_ID.dictionary, bg3));
    expect(seen).toHaveLength(5);
    expect(seen[0]).toContain(s.dictionary.noGame);
  });

  it('любой урок в любой игре доходит до конца, ничего не повторяя', () => {
    world.all = true;
    world.integration = status();
    world.modpacks = { gameId: 'bg3', source: null };
    openProject({ translated: 2, machine: 1 });
    for (const lesson of LESSONS) {
      for (const descriptor of [bg3, msc]) {
        if (lesson.scope === 'game' && !lessonAvailable(lesson, descriptor)) continue;
        expect(skipThrough(stepsOf(lesson, descriptor)).length, lesson.id).toBeGreaterThan(0);
      }
    }
  });

  it('дорогу к экрану урока не пропустить: вместо этого «Отведи меня»', () => {
    for (const [from, to] of [
      ['editor', 'dictionary'],
      ['modpack', 'dictionary'],
      ['editor', 'ai'],
    ] as const) {
      const path = pathSteps(ru, from, to);
      expect(path.length).toBeGreaterThan(0);
      for (const step of path) {
        expect(step.action?.required).toBe(true);
        expect(step.action?.assist?.label).toBe(ru.lessons.path.take);
      }
    }
  });
});

describe('уроки: Искра уходит домой', () => {
  afterEach(() => resetIskraHome());

  it('выглядывает из значка только в первый раз, дальше значок вспыхивает', () => {
    settingsStore.set(SettingsSchema.parse({}));
    sendIskraHome();
    expect(currentIskraHome()?.peek).toBe(true);
    expect(settingsStore.get()?.onboarding.homeShown).toBe(true);
    // Отметка не дошла до настроек (нет связи) — в этом запуске всё равно без полёта.
    settingsStore.set(SettingsSchema.parse({}));
    sendIskraHome();
    expect(currentIskraHome()?.peek).toBe(false);
  });

  it('уже выглядывала в прошлый запуск — сразу вспышка', () => {
    settingsStore.set(SettingsSchema.parse({ onboarding: { homeShown: true } }));
    sendIskraHome();
    expect(currentIskraHome()?.peek).toBe(false);
  });
});

describe('уроки: разметка реплик Искры', () => {
  it('**важное** и {iskra}: печать идёт по видимым символам, диктору — словами', () => {
    expect(parseRich('Урок **«Редактор»** пройден! Жмите {iskra}.')).toEqual([
      { kind: 'text', text: 'Урок ', strong: false },
      { kind: 'text', text: '«Редактор»', strong: true },
      { kind: 'text', text: ' пройден! Жмите ', strong: false },
      { kind: 'iskra' },
      { kind: 'text', text: '.', strong: false },
    ]);
    expect(richLength('a **bc** {iskra}')).toBe(6);
    expect(richPlain('Жмите {iskra}', 'Обучение')).toBe('Жмите «Обучение»');
    // Одинокие звёздочки — просто текст.
    expect(parseRich('2 ** 3')).toEqual([{ kind: 'text', text: '2 ** 3', strong: false }]);
  });
  it('[[Кнопка]] — как кнопка, перевод строки — абзац; оба печатаются по символам', () => {
    expect(parseRich('Жмите [[Дальше]].\nГотово')).toEqual([
      { kind: 'text', text: 'Жмите ', strong: false },
      { kind: 'button', text: 'Дальше' },
      { kind: 'text', text: '.', strong: false },
      { kind: 'break' },
      { kind: 'text', text: 'Готово', strong: false },
    ]);
    expect(richLength('[[ab]]\nc')).toBe(4);
    expect(richPlain('Жмите [[Дальше]].\nГотово', 'Обучение')).toBe('Жмите «Дальше». Готово');
  });

  it('в репликах обеих локалей разметка закрыта, а «?» вместо значка Искры не осталось', () => {
    const texts = (value: unknown): string[] => {
      if (typeof value === 'string') return [value];
      if (typeof value === 'function')
        return texts((value as (...args: string[]) => unknown)('X', 'Y'));
      if (Array.isArray(value)) return value.flatMap(texts);
      if (value !== null && typeof value === 'object') return Object.values(value).flatMap(texts);
      return [];
    };
    for (const locale of [ru, en]) {
      for (const text of texts(locale.lessons)) {
        expect((text.match(/\*\*/g) ?? []).length % 2, text).toBe(0);
        expect(text, text).not.toMatch(/[«“"]\?[»”"]/);
      }
    }
  });
});
describe('уроки: ход по шагам', () => {
  const step = (when?: () => boolean): LessonStep => ({ title: 't', text: 'x', when });
  const steps = [step(), step(() => false), step(), step(() => false)];

  it('следующий шаг пропускает шаги с ложным условием; за последним — конец, до первого — начало', () => {
    expect(stepAfter(steps, 0, 1)).toBe(2);
    expect(stepAfter(steps, 2, 1)).toBe('end');
    expect(stepAfter(steps, 2, -1)).toBe(0);
    expect(stepAfter(steps, 0, -1)).toBe('start');
    expect(stepAfter(steps, -1, 1)).toBe(0);
    expect(canGoBack(steps, 0)).toBe(false);
    expect(canGoBack(steps, 2)).toBe(true);
  });

  it('из окна поверх экрана назад за окно не идём; отменённый шаг возвращает к шагу до окна', () => {
    const open = (requires: boolean): LessonStep => ({
      title: 't',
      text: 'x',
      inWindow: true,
      requires: () => requires,
    });
    const inWindow = [step(), open(true), open(true)];
    expect(canGoBack(inWindow, 1)).toBe(false);
    expect(canGoBack(inWindow, 2)).toBe(true);
    // Окно закрыли — назад, к шагу до окна; не открыли — вперёд мимо его шагов, но в счёте они
    // остаются.
    const flow = [step(), open(false), open(false)];
    expect(stepBefore(flow, 2)).toBe(0);
    expect(stepAfter(flow, 0, 1)).toBe('end');
    expect(progressOf(flow, 0)).toEqual({ position: 1, total: 3 });
    expect(stepBefore([open(true), open(true)], 1)).toBe(0);
    expect(stepBefore([open(false)], 0)).toBe('start');
  });

  it('номер шага — среди видимых', () => {
    expect(progressOf(steps, 0)).toEqual({ position: 1, total: 2 });
    expect(progressOf(steps, 2)).toEqual({ position: 2, total: 2 });
  });
});

describe('уроки: курс и предложения', () => {
  const all = (settings: Settings) => (id: LessonId) => lessonDone(settings, id);

  it('после знакомства — первый непройденный урок курса игры', () => {
    expect(nextLesson('intro', bg3, all(DEFAULT_SETTINGS))?.id).toBe('game');
    const some = withDone({ game: 2, open: 2 });
    expect(nextLesson('intro', bg3, all(some))?.id).toBe('editor');
    // Без игры курса нет.
    expect(nextLesson('intro', null, all(DEFAULT_SETTINGS))).toBeNull();
  });

  it('урок прошли не по порядку: следующий — первый непройденный с начала курса', () => {
    expect(nextLesson('pack', bg3, all(DEFAULT_SETTINGS))?.id).toBe('game');
    expect(nextLesson('editor', bg3, all(withDone({ auto: 2, review: 2 })))?.id).toBe('pack');
  });

  it('после уроков вне курса следующего урока нет', () => {
    expect(nextLesson('dictionary', bg3, all(DEFAULT_SETTINGS))).toBeNull();
    expect(nextLesson('ai', bg3, all(DEFAULT_SETTINGS))).toBeNull();
  });

  it('курс пройден, только когда пройдены все его уроки; сборки и словарь в курс не входят', () => {
    const course = { game: 2, open: 2, editor: 2, auto: 2, review: 2, pack: 2 };
    expect(courseDone(bg3, all(withDone({ pack: 2 })))).toBe(false);
    expect(courseDone(bg3, all(withDone(course)))).toBe(true);
    expect(nextLesson('pack', bg3, all(withDone({ ...course, intro: 1 })))).toBeNull();
    expect(courseDone(null, all(withDone(course)))).toBe(false);
  });

  it('пройден — нынешняя версия; старая отметка экскурсии 1.0 уроки не закрывает', () => {
    expect(lessonDone(withDone({ editor: 2 }), 'editor')).toBe(true);
    expect(lessonDone(withDone({ editor: 1 }), 'editor')).toBe(false);
    expect(offerDeclined(withDone({}, { editor: 2 }), 'editor')).toBe(true);
    expect(offerDeclined(DEFAULT_SETTINGS, 'intro')).toBe(false);
  });
});

describe('уроки: экраны', () => {
  const closed = { open: false, page: 'general' as const };

  it('экран по маршруту и разделу настроек', () => {
    expect(hereOf({ name: 'hub' }, closed)).toEqual({
      screen: 'hub',
      gameId: null,
      settings: null,
    });
    expect(hereOf({ name: 'game', gameId: 'bg3', section: 'projects' }, closed).screen).toBe(
      'game',
    );
    expect(hereOf({ name: 'game', gameId: 'bg3', section: 'dictionary' }, closed).screen).toBe(
      'dictionary',
    );
    expect(
      hereOf({ name: 'editor', gameId: 'bg3', projectId: 'p' }, { open: true, page: 'ai' }),
    ).toEqual({ screen: 'editor', gameId: 'bg3', settings: 'ai' });
    for (const lesson of LESSONS) {
      expect(SETTINGS_SCREENS.has(lesson.screen)).toBe(lesson.id === 'ai' || lesson.id === 'cloud');
    }
  });

  it('урок на своём экране: игра должна совпасть, хаб и настройки — без игры', () => {
    const editor = hereOf({ name: 'editor', gameId: 'bg3', projectId: 'p' }, closed);
    expect(isOn('editor', 'bg3', editor)).toBe(true);
    expect(isOn('editor', 'mysummercar', editor)).toBe(false);
    expect(isOn('hub', null, hereOf({ name: 'hub' }, closed))).toBe(true);
    expect(isOn('ai', 'bg3', hereOf({ name: 'hub' }, { open: true, page: 'ai' }))).toBe(true);
    expect(isOn('ai', 'bg3', editor)).toBe(false);
  });

  it('урок не начать: редактор без инструментов или мода, экран сборки без сборки', () => {
    const deps: LessonDeps = {
      latestProject: null,
      latestModpack: null,
      toolsReady: true,
      openSample: () => undefined,
    };
    expect(blockOf(LESSON_BY_ID.editor, deps)).toBeNull();
    expect(blockOf(LESSON_BY_ID.editor, { ...deps, toolsReady: false })).toBe('tools');
    expect(blockOf(LESSON_BY_ID.editor, { ...deps, openSample: null })).toBe('project');
    expect(blockOf(LESSON_BY_ID.modpack, deps)).toBe('modpack');
    expect(blockOf(LESSON_BY_ID.intro, null)).toBeNull();
  });
});

describe('место карточки шага', () => {
  const view = { width: 1400, height: 900, top: 36 };
  const card = { width: 340, height: 180 };

  it('под элементом, по центру, не за краем окна', () => {
    expect(placeCard({ left: 1300, top: 50, width: 60, height: 40 }, card, view)).toEqual({
      left: 1400 - 340 - 12,
      top: 50 + 40 + 14,
    });
  });

  it('у нижнего края — над элементом; элемент на весь экран — внутри, в правом нижнем углу', () => {
    expect(placeCard({ left: 600, top: 780, width: 200, height: 60 }, card, view).top).toBe(
      780 - 14 - 180,
    );
    const full = placeCard({ left: 360, top: 230, width: 1040, height: 670 }, card, view);
    expect(full.left).toBeGreaterThan(360);
    expect(full.top + card.height).toBeLessThanOrEqual(900 - 12);
  });

  it('без элемента — посередине', () => {
    expect(placeCard(null, card, view)).toEqual({ left: 530, top: 360 });
  });
});
