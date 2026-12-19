import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTempDir } from '../../../tests/helpers/temp';
import { readMo2Instance } from '../shared/mo2';
import { readBg3Profile } from './mo2';
import { listModules } from './modsettings';

const shortDesc = (folder: string, uuid: string) =>
  [
    '            <node id="ModuleShortDesc">',
    `              <attribute id="Folder" type="LSString" value="${folder}" />`,
    '              <attribute id="MD5" type="LSString" value="" />',
    `              <attribute id="Name" type="LSString" value="${folder} &amp; Co" />`,
    '              <attribute id="PublishHandle" type="uint64" value="0" />',
    `              <attribute id="UUID" type="guid" value="${uuid}" />`,
    '              <attribute id="Version64" type="int64" value="36028797018963968" />',
    '            </node>',
  ].join('\n');

/** Как пишет плагин BG3 для MO2: старый `ModOrder` и новый `Mods` рядом. */
const MO2_MODSETTINGS = [
  "<?xml version='1.0' encoding='UTF-8'?>",
  '<save>',
  '  <version major="4" minor="8" revision="0" build="500" />',
  '  <region id="ModuleSettings">',
  '    <node id="root">',
  '      <children>',
  '        <node id="ModOrder">',
  '          <children>',
  '            <node id="Module">',
  '              <attribute id="UUID" type="FixedString" value="AAAA0000-0000-0000-0000-000000000001" />',
  '            </node>',
  '          </children>',
  '        </node>',
  '        <node id="Mods">',
  '          <children>',
  shortDesc('GustavX', 'cb555efe-2d9e-131f-8195-a89329d218ea'),
  shortDesc('ModA', 'AAAA0000-0000-0000-0000-000000000001'),
  '          </children>',
  '        </node>',
  '      </children>',
  '    </node>',
  '  </region>',
  '</save>',
].join('\n');

describe('порядок загрузки профиля MO2', () => {
  it('ModOrder рядом с Mods не мешает; UUID в нижнем регистре', () => {
    expect(
      listModules(MO2_MODSETTINGS).map(({ folder, uuid, name }) => [folder, uuid, name]),
    ).toEqual([
      ['GustavX', 'cb555efe-2d9e-131f-8195-a89329d218ea', 'GustavX & Co'],
      ['ModA', 'aaaa0000-0000-0000-0000-000000000001', 'ModA & Co'],
    ]);
    expect(listModules('<save><node id="Mods" /></save>')).toEqual([]);
  });
});

describe('профиль BG3 в MO2', () => {
  let temp: Awaited<ReturnType<typeof createTempDir>>;
  beforeEach(async () => {
    temp = await createTempDir();
  });
  afterEach(() => temp.cleanup());

  async function pak(mod: string, name: string, bytes = 4) {
    await mkdir(join(temp.dir, 'mods', mod, 'PAK_FILES'), { recursive: true });
    await writeFile(join(temp.dir, 'mods', mod, 'PAK_FILES', name), Buffer.alloc(bytes));
  }

  it('включённые моды с паками по возрастанию приоритета', async () => {
    await writeFile(join(temp.dir, 'ModOrganizer.ini'), "[General]\ngameName=Baldur's Gate 3\n");
    const profile = join(temp.dir, 'profiles', 'Main');
    await mkdir(profile, { recursive: true });
    await writeFile(
      join(profile, 'modlist.txt'),
      '# generated\n+Top\n-Late_separator\n-Disabled\n+Group_separator\n+NoPaks\n+Missing\n+Bottom\n',
    );
    await writeFile(join(profile, 'modsettings.lsx'), MO2_MODSETTINGS);
    await pak('Top', 'Top.pak', 10);
    await pak('Top', 'readme.txt');
    await pak('Disabled', 'Disabled.pak');
    await pak('Bottom', 'B2.PAK', 3);
    await pak('Bottom', 'B1.pak', 2);
    await mkdir(join(temp.dir, 'mods', 'NoPaks', 'Public'), { recursive: true });

    const result = await readBg3Profile(await readMo2Instance(temp.dir), 'Main');
    expect(result.enabledMods).toBe(4);
    // Разделитель в MO2 стоит над своими модами: в файле — сразу после них.
    expect(result.mods.map((mod) => [mod.name, mod.priority, mod.category])).toEqual([
      ['Bottom', 0, null],
      ['Top', 3, 'Late'],
    ]);
    expect(result.mods[0]?.paks.map((item) => [item.path, item.size])).toEqual([
      [join(temp.dir, 'mods', 'Bottom', 'PAK_FILES', 'B1.pak'), 2],
      [join(temp.dir, 'mods', 'Bottom', 'PAK_FILES', 'B2.PAK'), 3],
    ]);
    expect(result.loadOrder.map((item) => item.folder)).toEqual(['GustavX', 'ModA']);
  });

  it('без modsettings.lsx порядок загрузки пуст', async () => {
    await writeFile(join(temp.dir, 'ModOrganizer.ini'), "[General]\ngameName=Baldur's Gate 3\n");
    await mkdir(join(temp.dir, 'profiles', 'P'), { recursive: true });
    await writeFile(join(temp.dir, 'profiles', 'P', 'modlist.txt'), '+Only\n');
    await pak('Only', 'Only.pak');
    const result = await readBg3Profile(await readMo2Instance(temp.dir), 'P');
    expect(result.loadOrder).toEqual([]);
    expect(result.mods).toHaveLength(1);
  });
});

// Сборка владельца (только чтение): `ULTIMA_MO2_INSTANCE` или папка DIQ на этом компьютере.
const REAL = process.env.ULTIMA_MO2_INSTANCE ?? 'D:/Mod Organizer Instances/DIQ';
describe.skipIf(!existsSync(join(REAL, 'ModOrganizer.ini')))('настоящий экземпляр MO2', () => {
  it('профили, моды, паки и порядок загрузки читаются', { timeout: 60_000 }, async () => {
    const instance = await readMo2Instance(REAL);
    expect(instance.gameName).toBe("Baldur's Gate 3");
    const name = instance.selectedProfile ?? instance.profiles[0] ?? '';
    const profile = await readBg3Profile(instance, name);
    const paks = profile.mods.flatMap((mod) => mod.paks);
    // DIQ, декабрь 2026: включено 1034, с паками 985, паков 1014, в порядке загрузки 969.
    expect(profile.enabledMods).toBeGreaterThanOrEqual(profile.mods.length);
    expect(profile.mods.length).toBeGreaterThan(0);
    expect(profile.loadOrder.length).toBeGreaterThan(1);
    expect(paks.every((item) => item.path.toLowerCase().endsWith('.pak'))).toBe(true);
    expect(profile.loadOrder[0]?.folder).toMatch(/^Gustav/);
  });
});
