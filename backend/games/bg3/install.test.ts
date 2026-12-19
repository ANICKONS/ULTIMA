import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTempDir } from '../../../tests/helpers/temp';
import { buildZip } from '../../../tests/helpers/zip';
import type { InstallContext } from '../contract';
import { installTranslation, larianDataDir } from './install';
import type { ModuleEntry } from './modsettings';

const ORIGINAL_UUID = '88fadf2c-152d-404e-b863-c12273559e1c';

const block = (folder: string, uuid: string): string =>
  [
    '                        <node id="ModuleShortDesc">',
    `                            <attribute id="Folder" type="LSString" value="${folder}"/>`,
    '                            <attribute id="MD5" type="LSString" value=""/>',
    `                            <attribute id="Name" type="LSString" value="${folder}"/>`,
    '                            <attribute id="PublishHandle" type="uint64" value="0"/>',
    `                            <attribute id="UUID" type="guid" value="${uuid}"/>`,
    '                            <attribute id="Version64" type="int64" value="36028797018963968"/>',
    '                        </node>',
  ].join('\n');

const settings = (...blocks: string[]): string =>
  [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<save>',
    '    <version major="4" minor="8" revision="0" build="700"/>',
    '    <region id="ModuleSettings">',
    '        <node id="root">',
    '            <children>',
    '                <node id="Mods">',
    '                    <children>',
    ...blocks,
    '                    </children>',
    '                </node>',
    '            </children>',
    '        </node>',
    '    </region>',
    '</save>',
    '',
  ].join('\n');

const GUSTAV = block('GustavX', 'cb555efe-2d9e-131f-8195-a89329d218ea');
const ORIGINAL = block('Artificer', ORIGINAL_UUID);

const ENTRY: ModuleEntry = {
  folder: 'Artificer_RU',
  md5: '',
  name: 'Artificer_RU',
  publishHandle: '0',
  uuid: '22222222-2222-4222-8222-222222222222',
  version64: '75153818781745152',
};

describe('installTranslation (BG3)', () => {
  let root = '';
  let cleanup: () => Promise<void> = () => Promise.resolve();
  let running = false;
  let tempCount = 0;

  const dataDir = (): string => larianDataDir(join(root, 'local'));
  const settingsPath = (): string => join(dataDir(), 'PlayerProfiles', 'Public', 'modsettings.lsx');
  const backupsDir = (): string => join(root, 'backups');

  async function writeSettings(content: string | Buffer): Promise<void> {
    await mkdir(join(dataDir(), 'PlayerProfiles', 'Public'), { recursive: true });
    await writeFile(settingsPath(), content);
  }

  async function context(): Promise<InstallContext> {
    tempCount += 1;
    const tempDir = join(root, `temp-${tempCount}`);
    await mkdir(tempDir, { recursive: true });
    return {
      tempDir,
      resolveTool: () => Promise.reject(new Error('no tools')),
      progress: () => undefined,
      localAppData: join(root, 'local'),
      backupsDir: backupsDir(),
      isRunning: () => Promise.resolve(running),
      now: () => new Date(Date.UTC(2025, 0, 1, 12, 0, tempCount)),
      gamePath: null,
      userDirs: { documents: join(root, 'docs'), home: join(root, 'home') },
    };
  }

  async function install(originalUuid: string | null = ORIGINAL_UUID) {
    const zipPath = join(root, 'translation.zip');
    await writeFile(
      zipPath,
      buildZip([
        { name: 'Artificer_RU.pak', data: 'PAK-CONTENT' },
        { name: 'info.json', data: '{}' },
      ]),
    );
    return installTranslation(
      { zipPath, entry: ENTRY, originalUuid, originalName: 'Artificer' },
      await context(),
    );
  }

  beforeEach(async () => {
    const temp = await createTempDir('ultima-install-');
    root = temp.dir;
    cleanup = temp.cleanup;
    running = false;
    tempCount = 0;
  });
  afterEach(() => cleanup());

  it('кладёт пак в Mods, ставит запись после оригинала и делает бэкап', async () => {
    const before = settings(GUSTAV, ORIGINAL);
    await writeSettings(before);
    const outcome = await install();
    expect(outcome.order).toBe('added');
    expect(outcome.originalName).toBe('Artificer');
    expect(outcome.pakPath).toBe(join(dataDir(), 'Mods', 'Artificer_RU.pak'));
    expect(await readFile(outcome.pakPath, 'utf8')).toBe('PAK-CONTENT');
    // В Mods только пак, без временных файлов и info.json.
    expect(await readdir(join(dataDir(), 'Mods'))).toEqual(['Artificer_RU.pak']);

    const after = await readFile(settingsPath(), 'utf8');
    const order = [...after.matchAll(/id="Folder" type="LSString" value="([^"]+)"/g)].map(
      (match) => match[1],
    );
    expect(order).toEqual(['GustavX', 'Artificer', 'Artificer_RU']);

    expect(outcome.backupPath).not.toBeNull();
    expect(await readFile(outcome.backupPath ?? '', 'utf8')).toBe(before);
  });

  it('повторная установка того же перевода не трогает порядок загрузки', async () => {
    await writeSettings(settings(GUSTAV, ORIGINAL));
    await install();
    const once = await readFile(settingsPath(), 'utf8');
    const again = await install();
    expect(again.order).toBe('unchanged');
    expect(again.backupPath).toBeNull();
    expect(await readFile(settingsPath(), 'utf8')).toBe(once);
    expect(await readdir(backupsDir())).toHaveLength(1);
  });

  it('сохраняет BOM, если он был', async () => {
    await writeSettings(Buffer.from('\uFEFF' + settings(GUSTAV, ORIGINAL), 'utf8'));
    await install();
    const raw = await readFile(settingsPath());
    expect([...raw.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(raw.subarray(3).toString('utf8')).toContain('value="Artificer_RU"');
    expect(raw.subarray(3).toString('utf8').startsWith('<?xml')).toBe(true);
  });

  it('оригинала нет в порядке загрузки: пак копируется, порядок не меняется', async () => {
    const before = settings(GUSTAV);
    await writeSettings(before);
    const outcome = await install();
    expect(outcome.order).toBe('not-listed');
    expect(outcome.backupPath).toBeNull();
    expect(existsSync(outcome.pakPath)).toBe(true);
    expect(await readFile(settingsPath(), 'utf8')).toBe(before);
    expect(existsSync(backupsDir())).toBe(false);
  });

  it('пока игра запущена, ничего не трогает', async () => {
    const before = settings(GUSTAV, ORIGINAL);
    await writeSettings(before);
    running = true;
    await expect(install()).rejects.toMatchObject({
      code: 'FILE_LOCKED',
      details: { reason: 'game-running' },
    });
    expect(existsSync(join(dataDir(), 'Mods'))).toBe(false);
    expect(await readFile(settingsPath(), 'utf8')).toBe(before);
  });

  it('без данных игры — понятная ошибка', async () => {
    await expect(install()).rejects.toMatchObject({
      code: 'NOT_FOUND',
      details: { reason: 'no-game-data' },
    });
  });

  it('чужой мод с той же папкой: конфликт, пак не копируется', async () => {
    await writeSettings(
      settings(GUSTAV, ORIGINAL, block('Artificer_RU', '33333333-3333-4333-8333-333333333333')),
    );
    await expect(install()).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'folder-taken' },
    });
    expect(existsSync(join(dataDir(), 'Mods'))).toBe(false);
  });

  it('хранит не больше 10 бэкапов', async () => {
    await writeSettings(settings(GUSTAV, ORIGINAL));
    await mkdir(backupsDir(), { recursive: true });
    for (let i = 0; i < 12; i += 1) {
      await writeFile(join(backupsDir(), `modsettings-2024-01-${String(i + 10)}.lsx`), 'old');
    }
    await install();
    const kept = await readdir(backupsDir());
    expect(kept).toHaveLength(10);
    expect(kept.some((name) => name.startsWith('modsettings-2025-'))).toBe(true);
  });
});
