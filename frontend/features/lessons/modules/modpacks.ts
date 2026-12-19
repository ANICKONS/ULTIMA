// «Перевод сборок» (раздел игры) и «Экран сборки». Папка MO2 ещё не выбрана — Искра зовёт
// её выбрать, а не «сменить».
import { modpacksStatusOf } from '../../modpacks/modpacks-store';
import type { GameLesson } from '../types';

export const modpacks: GameLesson = {
  id: 'modpacks',
  version: 2,
  scope: 'game',
  group: 'modpacks',
  screen: 'modpacks',
  offer: true,
  minutes: 1,
  available: (descriptor) => descriptor.features.modpacks,
  ready: (gameId) => gameId === null || modpacksStatusOf(gameId) !== null,
  steps: ({ t, gameId }) => {
    const s = t.lessons.steps.modpacks;
    return [
      {
        target: 'modpacks.source',
        ...s.source,
        variant: () => {
          const status = modpacksStatusOf(gameId);
          return status !== null && status.source === null ? { text: s.noSource } : {};
        },
      },
      { target: 'modpacks.profiles', ...s.profiles, optional: true },
      { target: 'modpacks.folder', ...s.folder, optional: true },
      { target: 'modpacks.folders', ...s.folders, optional: true },
    ];
  },
};

export const modpack: GameLesson = {
  id: 'modpack',
  version: 2,
  scope: 'game',
  group: 'modpacks',
  screen: 'modpack',
  offer: true,
  minutes: 2,
  available: (descriptor) => descriptor.features.modpacks,
  steps: ({ t }) => {
    const s = t.lessons.steps.modpack;
    return [
      { target: 'modpack.mods', ...s.mods },
      { target: 'modpack.filters', ...s.filters, optional: true },
      { target: 'modpack.rows', ...s.rows, optional: true },
      // Авто-перевод сборки видят только авторы сборок с ролью в Discord.
      { target: 'modpack.auto', ...s.auto, optional: true },
      { target: 'modpack.packName', ...s.packName },
      { target: 'editor.pack', ...s.pack, optional: true },
      { target: 'modpack.rescan', ...s.rescan, optional: true },
    ];
  },
};
