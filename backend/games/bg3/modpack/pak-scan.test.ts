import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppError } from '../../../core/errors';
import { buildLocaBinary } from '../../../../tests/helpers/loca';
import { createTempDir } from '../../../../tests/helpers/temp';
import type { Divine } from '../divine';
import { scanPakCached } from './pak-scan';

const META = `<?xml version="1.0" encoding="UTF-8"?>
<save><region id="Config"><node id="root"><children><node id="ModuleInfo">
<attribute id="Author" type="LSString" value="Someone"/>
<attribute id="Description" type="LSString" value="Desc"/>
<attribute id="Folder" type="LSString" value="ModA"/>
<attribute id="Name" type="LSString" value="Mod A"/>
<attribute id="UUID" type="FixedString" value="AAAA0000-0000-0000-0000-000000000001"/>
</node></children></node></region></save>`;

/** Divine, который «распаковывает» заданные файлы. */
function fakeDivine(
  files: Record<string, string | Buffer>,
  fail?: Error,
): Divine & { calls: number } {
  const divine = {
    calls: 0,
    list: () => Promise.resolve([]),
    async extract(_pak: string, destination: string) {
      divine.calls += 1;
      if (fail !== undefined) throw fail;
      for (const [path, content] of Object.entries(files)) {
        const target = join(destination, ...path.split('/'));
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, content);
      }
    },
    create: () => Promise.resolve(),
    convertLoca: () => Promise.resolve(),
  };
  return divine;
}

let temp: Awaited<ReturnType<typeof createTempDir>>;
let dirs: { cacheDir: string; tempDir: string };
beforeEach(async () => {
  temp = await createTempDir();
  dirs = { cacheDir: join(temp.dir, 'cache'), tempDir: join(temp.dir, 'tmp') };
  await mkdir(dirs.tempDir, { recursive: true });
});
afterEach(() => temp.cleanup());

const PAK = { path: 'D:/mods/A/PAK_FILES/A.pak', size: 100, mtimeMs: 5 };

describe('скан пака', () => {
  it('локализация (.loca и .xml), meta.lsx; повтор — из кэша', async () => {
    const divine = fakeDivine({
      'Mods/ModA/meta.lsx': META,
      'Mods/ModA/Localization/English/a.loca': buildLocaBinary([
        { uid: 'h1', version: 2, text: 'Hello' },
      ]),
      'Localization/Russian/a.xml':
        '<contentList><content contentuid="h1" version="1">Привет &amp; всё</content></contentList>',
      'Mods/ModA/MCM_blueprint.json': '{"Settings":[]}',
    });
    const first = await scanPakCached(divine, PAK, dirs);
    expect(first.cached).toBe(false);
    expect(first.scan).toMatchObject({
      meta: { uuid: 'aaaa0000-0000-0000-0000-000000000001', folder: 'ModA', author: 'Someone' },
      folders: ['ModA'],
      blueprints: [{ path: 'Mods/ModA/MCM_blueprint.json', text: '{"Settings":[]}' }],
      errors: [],
      files: [
        {
          path: 'Localization/Russian/a.xml',
          language: 'russian',
          entries: [['h1', 'Привет & всё', '1']],
        },
        {
          path: 'Mods/ModA/Localization/English/a.loca',
          language: 'english',
          entries: [['h1', 'Hello', '2']],
        },
      ],
    });
    const second = await scanPakCached(divine, PAK, dirs);
    expect(second).toEqual({ scan: first.scan, cached: true });
    expect(divine.calls).toBe(1);
    // Пак обновился — читается заново.
    await scanPakCached(divine, { ...PAK, mtimeMs: 6 }, dirs);
    expect(divine.calls).toBe(2);
    expect(await readdir(dirs.cacheDir)).toHaveLength(2);
    // Тот же файл в другой папке (новая ревизия сборки) — из кэша, путь нынешний.
    const moved = await scanPakCached(divine, { ...PAK, path: 'E:/rev149/A.pak' }, dirs);
    expect(moved.cached).toBe(true);
    expect(moved.scan.pak).toBe('E:/rev149/A.pak');
    expect(divine.calls).toBe(2);
  });

  it('ошибка — в итоге пака, такой пак не кэшируется', async () => {
    const broken = fakeDivine({ 'Localization/English/bad.loca': Buffer.from('nope') });
    const result = await scanPakCached(broken, PAK, dirs);
    expect(result.scan.errors).toEqual([expect.stringContaining('Localization/English/bad.loca')]);
    await scanPakCached(broken, PAK, dirs);
    expect(broken.calls).toBe(2);

    const failing = fakeDivine({}, new AppError('TOOL_FAILED', 'Divine failed'));
    expect((await scanPakCached(failing, PAK, dirs)).scan.errors).toEqual(['Divine failed']);
  });

  it('нет .NET или отмена — ошибка скана, а не пака', async () => {
    const divine = fakeDivine({}, new AppError('RUNTIME_MISSING', '.NET is missing'));
    await expect(scanPakCached(divine, PAK, dirs)).rejects.toMatchObject({
      code: 'RUNTIME_MISSING',
    });
    const aborted = fakeDivine({}, new AppError('ABORTED', 'cancelled'));
    await expect(scanPakCached(aborted, PAK, dirs)).rejects.toMatchObject({ code: 'ABORTED' });
  });

  it('паспорт перевода сборки читается; чужой формат — нет', async () => {
    const passport = {
      format: 'ultima-modpack-translation',
      version: 1,
      language: 'ru',
      modpack: 'DIQ',
      pack: {
        name: 'DIQ_RU',
        folder: 'DIQ_RU',
        uuid: '0f1e2d3c-4b5a-4968-8776-655443322110',
        build: 2,
        revision: 148,
      },
      author: 'Anick',
      createdAt: '2026-12-15T10:00:00.000Z',
      engines: [],
      entries: [['h1', 'hash', 'Hello', 'Привет', 'manual', -1, 1]],
    };
    const divine = fakeDivine({
      'Mods/DIQ_RU/meta.lsx': META,
      'Mods/DIQ_RU/ULTIMA/translation.json': JSON.stringify(passport),
    });
    expect((await scanPakCached(divine, PAK, dirs)).scan.passport).toEqual(passport);
    const other = fakeDivine({ 'Mods/X/ULTIMA/translation.json': '{"format":"other"}' });
    const scan = await scanPakCached(other, { ...PAK, path: 'D:/mods/B/B.pak' }, dirs);
    expect(scan.scan).toMatchObject({ passport: null, errors: [] });
  });
});
