import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTempDir } from '../../../../tests/helpers/temp';
import { readPakFolder } from './folder';

let temp: Awaited<ReturnType<typeof createTempDir>>;
beforeEach(async () => {
  temp = await createTempDir();
});
afterEach(() => temp.cleanup());

const MODSETTINGS = `<?xml version="1.0" encoding="UTF-8"?>
<save><region id="ModuleSettings"><node id="root"><children><node id="Mods"><children>
<node id="ModuleShortDesc"><attribute id="Folder" type="LSString" value="GustavX"/><attribute id="UUID" type="guid" value="cb555efe-2d9e-131f-8195-a89329d218ea"/></node>
<node id="ModuleShortDesc"><attribute id="Folder" type="LSString" value="ModB"/><attribute id="Name" type="LSString" value="Mod B"/><attribute id="UUID" type="guid" value="BBBB0000-0000-0000-0000-000000000002"/></node>
</children></node></children></node></region></save>`;

async function file(path: string, content = 'pak'): Promise<void> {
  await mkdir(join(path, '..'), { recursive: true });
  await writeFile(path, content);
}

describe('сборка из папки с паками', () => {
  it('паки во всех подпапках; подпапка — категория; порядок загрузки из папки', async () => {
    const dir = join(temp.dir, 'DIQ 149');
    await file(join(dir, 'b.pak'));
    await file(join(dir, 'Classes', 'A Mod.PAK'));
    await file(join(dir, 'notes.txt'));
    await file(join(dir, '.hidden', 'x.pak'));
    await file(join(dir, 'modsettings.lsx'), MODSETTINGS);
    const profile = await readPakFolder(dir);
    expect(profile.name).toBe('DIQ 149');
    expect(profile.mods.map((mod) => [mod.name, mod.category, mod.priority])).toEqual([
      ['b', null, 0],
      ['A Mod', 'Classes', 1],
    ]);
    expect(profile.mods.every((mod) => mod.nameFromMeta === true)).toBe(true);
    expect(profile.mods[1]?.paks[0]?.path).toBe(join(dir, 'Classes', 'A Mod.PAK'));
    expect(profile.loadOrder.map((module) => module.uuid)).toEqual([
      'cb555efe-2d9e-131f-8195-a89329d218ea',
      'bbbb0000-0000-0000-0000-000000000002',
    ]);
  });

  it('папка Mods игры — порядок из PlayerProfiles; без файла порядка — пусто', async () => {
    const data = join(temp.dir, 'Larian Studios', "Baldur's Gate 3");
    await file(join(data, 'Mods', 'a.pak'));
    await file(join(data, 'PlayerProfiles', 'Public', 'modsettings.lsx'), MODSETTINGS);
    expect((await readPakFolder(join(data, 'Mods'))).loadOrder).toHaveLength(2);

    const loose = join(temp.dir, 'loose');
    await file(join(loose, 'a.pak'));
    expect((await readPakFolder(loose)).loadOrder).toEqual([]);
  });

  it('нет паков или папки — NOT_FOUND', async () => {
    const empty = join(temp.dir, 'empty');
    await file(join(empty, 'readme.txt'));
    await expect(readPakFolder(empty)).rejects.toMatchObject({
      code: 'NOT_FOUND',
      details: { reason: 'no-paks' },
    });
    await expect(readPakFolder(join(temp.dir, 'nope'))).rejects.toMatchObject({
      code: 'NOT_FOUND',
      details: { reason: 'no-folder' },
    });
  });
});
