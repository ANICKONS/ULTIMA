// «Инструменты игры»: кнопка интеграции, «Что сделать» в её панели и сами дела — поставить
// инструменты, указать папку игры, поставить компонент в игру. У каждого дела свой шаг «ваш
// ход»; дело сделано или его пропустили — урок переходит к следующему. Первое нерешённое дело
// Искра показывает в «Что сделать», остальные — в их разделе панели. У игры со сборками —
// папка Mod Organizer 2: она нужна не всем, это просто рассказ. Обычно этот урок предлагает
// другой («для мода нужны инструменты»), и после него Искра возвращает туда. Кончился — панель
// закрывается. Без инструментов для открытия модов урок не засчитан.
//
// «Папка игры» — короткий заход из «Словаря», когда игры не нашли: кнопка, папка и всё.
import type { ToolDescriptor } from '@shared/games';
import type { LessonAnchor } from '../anchors';
import { findAnchor } from '../anchors';
import { closeIntegrationPanel } from '../../integration/IntegrationButton';
import { integrationStatusOf } from '../../integration/integration-store';
import { nextTask, taskTarget } from '../../integration/next-task';
import { modpacks, modpacksStatusOf } from '../../modpacks/modpacks-store';
import type { GameLesson, LessonStep } from '../types';
import { always } from './helpers';

const panelOpen = () => findAnchor('integration.next') !== null;
/** Шаги в панели стоят, пока она открыта: закрыли — назад, к кнопке. */
const inPanel = { above: true, requires: panelOpen } satisfies Partial<LessonStep>;

export const integration: GameLesson = {
  id: 'integration',
  version: 1,
  scope: 'game',
  group: 'extras',
  screen: 'gameAny',
  offer: false,
  minutes: 2,
  available: always,
  ready: (gameId) => gameId === null || integrationStatusOf(gameId) !== null,
  onEnd: closeIntegrationPanel,
  steps: ({ t, gameId, descriptor }) => {
    const s = t.lessons.steps.integration;
    const status = () => integrationStatusOf(gameId);
    // Папка MO2 — в той же панели: её состояние понадобится к шагу про неё.
    if (descriptor.features.modpacks && modpacksStatusOf(gameId) === null) {
      void modpacks.refresh(gameId).catch(() => undefined);
    }

    /** Дело — первое нерешённое: оно в «Что сделать»; иначе — в своём разделе панели. */
    const targetOf = (key: string, section: LessonAnchor) => (): { target: LessonAnchor } => {
      const current = status();
      const first = current === null ? null : taskTarget(nextTask(current, descriptor));
      return { target: first === key ? 'integration.next' : section };
    };

    const toolState = (id: string) =>
      status()?.tools.find((item) => item.id === id)?.state ?? 'missing';
    const toolStep = (tool: ToolDescriptor): LessonStep => {
      // Среду (.NET) без winget ULTIMA не ставит: кнопка ведёт на официальную страницу.
      const manual = tool.kind === 'runtime' && tool.installVia !== 'winget';
      const key = `tool:${tool.id}`;
      return {
        target: 'integration.next',
        ...inPanel,
        title: s.tool.title(tool.name),
        text: manual ? s.tool.manual : tool.requiredFor === 'open' ? s.tool.open : s.tool.pack,
        when: () => status() !== null && toolState(tool.id) !== 'installed',
        variant: () => ({
          ...targetOf(key, 'integration.tools')(),
          ...(toolState(tool.id) === 'update'
            ? { title: s.tool.updateTitle(tool.name), text: s.tool.update }
            : {}),
        }),
        action: {
          hint: manual ? s.tool.manualHint : s.tool.hint,
          done: () => toolState(tool.id) === 'installed',
        },
      };
    };

    const pathValid = () => status()?.gamePath?.valid === true;
    const pathStep: LessonStep = {
      target: 'integration.next',
      ...inPanel,
      title: s.path.title,
      text: s.path.text,
      when: () => status() !== null && !pathValid(),
      variant: () => ({
        ...targetOf('path', 'integration.path')(),
        ...(status()?.gamePath != null ? { title: s.path.invalidTitle } : {}),
      }),
      action: { hint: s.path.hint, done: pathValid },
    };

    const componentSteps = descriptor.components.map((component): LessonStep => {
      const state = () => status()?.components.find((item) => item.id === component.id)?.state;
      return {
        target: 'integration.next',
        ...inPanel,
        title: s.component.title(component.name),
        text: s.component.text,
        // Компонента нет в статусе (игры не нашли) — ставить его некуда.
        when: () => {
          const current = state();
          return current !== undefined && current !== 'installed';
        },
        variant: targetOf(`component:${component.id}`, 'integration.components'),
        action: { hint: s.component.hint, done: () => state() === 'installed' },
      };
    });

    // MO2 нужен только для перевода сборок: просто рассказ, папку можно выбрать прямо тут.
    const mo2Steps: LessonStep[] = descriptor.features.modpacks
      ? [
          {
            target: 'integration.mo2',
            ...inPanel,
            title: s.mo2.title,
            text: s.mo2.text,
            interactive: true,
            variant: () =>
              modpacksStatusOf(gameId)?.source != null ? { text: s.mo2.ready, mood: 'happy' } : {},
          },
        ]
      : [];

    return [
      // Пропустить нельзя: без панели урок не о чем.
      {
        target: 'game.integration',
        title: s.button.title,
        text: s.button.text,
        // Панель уже открыта (урок начат из словаря, а она раскрылась по кнопке) — сразу к делу.
        when: () => !panelOpen(),
        action: { hint: s.button.hint, done: panelOpen, required: true },
      },
      {
        target: 'integration.next',
        ...inPanel,
        ...s.next,
        when: () => {
          const current = status();
          return current !== null && nextTask(current, descriptor).kind !== 'done';
        },
      },
      ...descriptor.tools.filter((tool) => tool.requiredFor !== 'optional').map(toolStep),
      pathStep,
      ...componentSteps,
      ...mo2Steps,
      {
        target: 'integration.next',
        ...inPanel,
        ...s.done,
        mood: 'happy',
        // Что-то пропустили — не «всё готово», а где это сделать потом.
        variant: () => {
          const current = status();
          return current === null || nextTask(current, descriptor).kind === 'done'
            ? {}
            : { ...s.doneLater, mood: 'wink' };
        },
        // Без инструментов мод не открыть: такой урок не засчитан.
        unfinished: () => status()?.canOpen !== true,
      },
    ];
  },
};

export const gamePath: GameLesson = {
  id: 'gamePath',
  version: 1,
  scope: 'game',
  group: 'extras',
  screen: 'gameAny',
  offer: false,
  hidden: true,
  minutes: 1,
  available: always,
  ready: (gameId) => gameId === null || integrationStatusOf(gameId) !== null,
  onEnd: closeIntegrationPanel,
  steps: ({ t, gameId }) => {
    const s = t.lessons.steps.gamePath;
    const valid = () => integrationStatusOf(gameId)?.gamePath?.valid === true;
    return [
      {
        target: 'game.integration',
        ...s.button,
        when: () => !panelOpen(),
        action: { hint: s.button.hint, done: panelOpen, required: true },
      },
      {
        target: 'integration.path',
        ...inPanel,
        title: s.path.title,
        text: s.path.text,
        when: () => !valid(),
        action: { hint: s.path.hint, done: valid },
      },
      {
        target: 'integration.path',
        ...inPanel,
        ...s.done,
        mood: 'happy',
        variant: () => (valid() ? {} : { ...s.later, mood: 'wink' }),
        unfinished: () => !valid(),
      },
    ];
  },
};
