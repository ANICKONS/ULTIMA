// Сборка официального словаря из «игры» с настоящим Divine: маленькие паки в той же
// раскладке, что у BG3. Проверяет и то, что папка игры только читается. Без Divine и .NET 8
// тест пропускается (Divine ищется как в pipeline.divine.test.ts).
import { existsSync } from 'node:fs';
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTempDir } from '../../../tests/helpers/temp';
import { createDivine } from './divine';
import { bg3OfficialDictionary } from './official-dictionary';

const DIVINE_EXE = [
  process.env.ULTIMA_DIVINE,
  join(
    process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming'),
    'ULTIMA-dev',
    'Tools',
    'BG3',
    'divine',
    '1.20.4',
    'Divine.exe',
  ),
].find((path) => process.platform === 'win32' && path !== undefined && existsSync(path));

const loca = (rows: readonly [string, string][]): string =>
  `<?xml version="1.0" encoding="utf-8"?>\n<contentList>\n${rows
    .map(([uid, text]) => `  <content contentuid="${uid}" version="1">${text}</content>`)
    .join('\n')}\n</contentList>\n`;

/** Все файлы папки с размером и временем изменения: после сборки ничего не должно поменяться. */
async function snapshot(dir: string): Promise<string[]> {
  const out: string[] = [];
  const walk = async (current: string) => {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) await walk(path);
      else {
        const info = await stat(path);
        out.push(`${path.slice(dir.length)}:${info.size}:${info.mtimeMs}`);
      }
    }
  };
  await walk(dir);
  return out.sort();
}

describe.skipIf(DIVINE_EXE === undefined)(
  'официальный словарь BG3 с Divine',
  { timeout: 60_000 },
  () => {
    const divine = createDivine(DIVINE_EXE ?? '');
    let temp: { dir: string; cleanup(): Promise<void> };
    let game: string;

    async function pak(path: string, files: Record<string, string>, asLoca: string[] = []) {
      const src = join(temp.dir, 'src', path.replace(/[\\/:]/g, '_'));
      for (const [name, text] of Object.entries(files)) {
        const out = join(src, ...name.split('/'));
        await mkdir(dirname(out), { recursive: true });
        if (asLoca.includes(name)) {
          const xml = `${out}.xml`;
          await writeFile(xml, text, 'utf8');
          await divine.convertLoca(xml, out);
          await rm(xml);
        } else {
          await writeFile(out, text, 'utf8');
        }
      }
      await mkdir(dirname(path), { recursive: true });
      await divine.create(src, path);
    }

    beforeAll(async () => {
      temp = await createTempDir('ultima-official-');
      game = join(temp.dir, 'Baldurs Gate 3');
      const data = join(game, 'Data');
      await pak(
        join(data, 'Localization', 'English.pak'),
        {
          'Localization/English/english.loca': loca([
            ['h01', 'Reckless Attack'],
            ['h02', 'Blinded'],
            [
              't1',
              'Targets are &lt;LSTag Type="Status" Tooltip="BLINDED"&gt;blinded&lt;/LSTag&gt;.',
            ],
          ]),
        },
        ['Localization/English/english.loca'],
      );
      await pak(
        join(data, 'Localization', 'Russian', 'Russian.pak'),
        {
          'Localization/Russian/russian.loca': loca([
            ['h01', 'Безрассудная атака'],
            ['h02', 'Слепота'],
            ['t1', 'Цели &lt;LSTag Type="Status" Tooltip="BLINDED"&gt;ослеплены&lt;/LSTag&gt;.'],
          ]),
        },
        ['Localization/Russian/russian.loca'],
      );
      await pak(join(data, 'Shared.pak'), {
        'Public/Shared/Stats/Generated/Data/Spell_Shout.txt':
          'new entry "Shout_RecklessAttack"\ntype "SpellData"\ndata "DisplayName" "h01;1"\n',
        'Public/Shared/Stats/Generated/Data/Status_BOOST.txt':
          'new entry "BLINDED"\ntype "StatusData"\ndata "DisplayName" "h02;1"\n',
        // Модели и текстуры не распаковываются.
        'Public/Shared/Assets/big.bin': 'x'.repeat(1024),
      });
    });
    afterAll(() => temp.cleanup());

    it('имена и формы в тегах из паков игры; папка игры не меняется', async () => {
      const before = await snapshot(game);
      const workDir = join(temp.dir, 'work');
      await mkdir(workDir, { recursive: true });
      const phases: string[] = [];
      const dictionary = await bg3OfficialDictionary.build(game, 'ru', {
        tempDir: workDir,
        resolveTool: () => Promise.resolve(DIVINE_EXE ?? ''),
        progress: (phase) => phases.push(phase),
      });
      expect(dictionary.names.map((name) => [name.source, name.target, name.kinds])).toEqual([
        ['Blinded', 'Слепота', ['status']],
        ['Reckless Attack', 'Безрассудная атака', ['spell']],
      ]);
      expect(dictionary.tags).toEqual({ BLINDED: { blinded: 'ослеплены' } });
      expect(dictionary.fingerprint).toBe(await bg3OfficialDictionary.fingerprint(game, 'ru'));
      expect(phases).toEqual(expect.arrayContaining(['extract', 'convert', 'terms']));
      expect(await snapshot(game)).toEqual(before);
      expect(existsSync(join(workDir, 'data', 'Public', 'Shared', 'Assets'))).toBe(false);
    });

    it('нет русской локализации — NOT_FOUND no-localization', async () => {
      await expect(
        bg3OfficialDictionary.build(join(temp.dir, 'missing'), 'ru', {
          tempDir: temp.dir,
          resolveTool: () => Promise.resolve(DIVINE_EXE ?? ''),
          progress: () => undefined,
        }),
      ).rejects.toMatchObject({ code: 'NOT_FOUND', details: { reason: 'no-localization' } });
    });
  },
);
