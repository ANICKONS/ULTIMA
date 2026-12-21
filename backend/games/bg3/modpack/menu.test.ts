import { describe, expect, it } from 'vitest';
import { mcmHandle, parseBlueprint } from '../mcm';
import type { Bg3ModpackData } from './collect';
import { bg3MenuRequests } from './menu';

describe('просьбы к авторам модов сборки', () => {
  it('по blueprint из скана: имя мода — из скана, только моды со строками без хэндла', () => {
    const on = mcmHandle('Menu', 'setting:on.name');
    const data: Bg3ModpackData = {
      sources: [],
      index: { paths: {}, folders: {}, uuids: {}, vanilla: [] },
      mcm: [
        {
          mod: 1,
          path: 'Mods/Menu/MCM_blueprint.json',
          owner: 'Menu',
          text: JSON.stringify({ Settings: [{ Id: 'on', Name: 'Enable', Type: 'checkbox' }] }),
          keys: [on],
          generated: [on],
          mirror: 'Localization/Russian/ULTIMA_MCM_Menu.loca',
          nativeEntries: null,
        },
        // Хэндлы есть у всех строк — автора просить не о чем.
        {
          mod: 0,
          path: 'Mods/Done/MCM_blueprint.json',
          owner: 'Done',
          text: JSON.stringify({
            Settings: [{ Id: 'x', Name: 'X', Type: 'checkbox', Handles: { NameHandle: 'hX' } }],
          }),
          keys: ['hX'],
          generated: [],
          mirror: 'Localization/Russian/ULTIMA_MCM_Done.loca',
          nativeEntries: null,
        },
      ],
    };
    const requests = bg3MenuRequests({
      data,
      mods: [{ name: 'Done' }, { name: 'Better Menu' }],
      language: 'ru',
    });
    expect(
      requests.map(({ owner, mod, strings, fileName }) => ({ owner, mod, strings, fileName })),
    ).toEqual([{ owner: 'Menu', mod: 'Better Menu', strings: 1, fileName: 'MCM_blueprint.json' }]);
    expect(parseBlueprint(requests[0]?.file ?? '')).toEqual({
      Settings: [{ Id: 'on', Name: 'Enable', Type: 'checkbox', Handles: { NameHandle: on } }],
    });
    expect(requests[0]?.letter).toContain("I'm translating Better Menu into Russian.");
    // Скан старше меню модов — просить не о чем.
    expect(
      bg3MenuRequests({ data: { sources: [], index: data.index }, mods: [], language: 'ru' }),
    ).toEqual([]);
  });
});
