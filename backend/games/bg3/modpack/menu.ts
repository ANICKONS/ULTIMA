// Просьбы к авторам модов сборки (mcm.ts `menuAuthorRequest`): у строк меню настроек нет
// хэндла в blueprint мода, перевести их можно только своим blueprint, а с ним пак перевода не
// виден в списке модов игры. Blueprint — из скана, как есть.
import type { MenuAuthorFile, ModpackSource } from '../../contract';
import { menuAuthorRequest, parseBlueprint } from '../mcm';
import type { Bg3ModpackData } from './collect';

export const bg3MenuRequests: NonNullable<ModpackSource['menuRequests']> = ({
  data,
  mods,
  language,
}) => {
  const out: MenuAuthorFile[] = [];
  for (const blueprint of (data as Partial<Bg3ModpackData> | null)?.mcm ?? []) {
    if (blueprint.generated.length === 0) continue;
    const parsed = parseBlueprint(blueprint.text);
    if (parsed === null) continue;
    const mod = mods[blueprint.mod]?.name ?? blueprint.owner;
    const request = menuAuthorRequest(parsed, blueprint.owner, {
      description: blueprint.description ?? null,
      generated: new Set(blueprint.generated),
      mod,
      language,
    });
    if (request !== null) {
      out.push({ owner: blueprint.owner, mod, ...request, fileName: 'MCM_blueprint.json' });
    }
  }
  return out;
};
