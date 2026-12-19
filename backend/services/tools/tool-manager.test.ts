import { createHash } from 'node:crypto';
import { readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  serveBuffer,
  startHttpsServer,
  type TestHttpsServer,
} from '../../../tests/helpers/https-server';
import { createMemoryLogger, createTempDir } from '../../../tests/helpers/temp';
import { buildZip } from '../../../tests/helpers/zip';
import { createDownloader } from '../../core/net/download';
import { createAppPaths } from '../../core/paths';
import { createToolManager, type ToolPackage } from './tool-manager';

const sha = (data: Buffer): string => createHash('sha256').update(data).digest('hex');

// Повторяет раскладку LSLib ExportTool: нужные файлы в Packed/Tools/.
const divineV1 = buildZip([
  { name: 'Packed/Tools/Divine.exe', data: 'divine 1' },
  { name: 'Packed/Tools/LSLib.dll', data: 'lslib 1' },
  { name: 'Packed/Readme.md', data: 'not needed' },
]);
const divineV2 = buildZip([
  { name: 'Packed/Tools/Divine.exe', data: 'divine 2' },
  { name: 'Packed/Tools/LSLib.dll', data: 'lslib 2' },
]);
const mscTool = Buffer.from('MscLocTool single-file exe');

let temp: Awaited<ReturnType<typeof createTempDir>>;
let server: TestHttpsServer;

beforeEach(async () => {
  temp = await createTempDir();
  server = await startHttpsServer({
    '/divine-1.zip': serveBuffer(divineV1),
    '/divine-2.zip': serveBuffer(divineV2),
    '/MscLocTool.exe': serveBuffer(mscTool),
    '/gone.zip': (_request, response) => response.writeHead(404).end(),
  });
});

afterEach(async () => {
  await server.close();
  await temp.cleanup();
});

function divine(version: '1.0.0' | '2.0.0', overrides: Partial<ToolPackage> = {}): ToolPackage {
  const archive = version === '1.0.0' ? divineV1 : divineV2;
  return {
    id: 'bg3-divine',
    name: 'LSLib Divine',
    version,
    sources: [server.url(version === '1.0.0' ? '/divine-1.zip' : '/divine-2.zip')],
    sha256: sha(archive),
    sizeBytes: archive.length,
    archive: { type: 'zip', subdir: 'Packed/Tools/' },
    entry: 'Divine.exe',
    ...overrides,
  };
}

function setup() {
  const paths = createAppPaths(temp.dir);
  const log = createMemoryLogger();
  const tools = createToolManager({
    paths,
    log,
    downloader: createDownloader({ transport: server.transport, log }),
  });
  return { tools, toolDir: join(paths.tools, 'BG3', 'bg3-divine') };
}

describe('ToolManager', () => {
  it('ставит инструмент из zip: только нужная подпапка, installed.json, без временных папок', async () => {
    const { tools, toolDir } = setup();
    expect((await tools.status('BG3', divine('1.0.0'))).state).toBe('missing');

    const status = await tools.install('BG3', divine('1.0.0'));

    expect(status).toEqual({
      state: 'installed',
      installedVersion: '1.0.0',
      entryPath: join(toolDir, '1.0.0', 'Divine.exe'),
    });
    expect((await readdir(join(toolDir, '1.0.0'))).sort()).toEqual(['Divine.exe', 'LSLib.dll']);
    expect((await readdir(toolDir)).sort()).toEqual(['1.0.0', 'installed.json']);
    expect(await tools.resolve('BG3', divine('1.0.0'))).toBe(join(toolDir, '1.0.0', 'Divine.exe'));
  });

  it('нет инструмента — TOOL_MISSING', async () => {
    const { tools } = setup();
    await expect(tools.resolve('BG3', divine('1.0.0'))).rejects.toMatchObject({
      code: 'TOOL_MISSING',
    });
  });

  it('удалённый или изменённый файл — corrupt', async () => {
    const { tools, toolDir } = setup();
    await tools.install('BG3', divine('1.0.0'));

    await writeFile(join(toolDir, '1.0.0', 'LSLib.dll'), 'truncated');
    expect((await tools.status('BG3', divine('1.0.0'))).state).toBe('corrupt');

    await tools.install('BG3', divine('1.0.0'));
    expect((await tools.status('BG3', divine('1.0.0'))).state).toBe('installed');

    await rm(join(toolDir, '1.0.0', 'Divine.exe'));
    expect((await tools.status('BG3', divine('1.0.0'))).state).toBe('corrupt');
  });

  it('новая версия в манифесте — update; после установки старая версия удалена', async () => {
    const { tools, toolDir } = setup();
    await tools.install('BG3', divine('1.0.0'));

    const outdated = await tools.status('BG3', divine('2.0.0'));
    expect(outdated).toMatchObject({ state: 'update', installedVersion: '1.0.0' });
    await expect(tools.resolve('BG3', divine('2.0.0'))).rejects.toMatchObject({
      code: 'TOOL_OUTDATED',
    });

    await tools.install('BG3', divine('2.0.0'));
    expect((await readdir(toolDir)).sort()).toEqual(['2.0.0', 'installed.json']);
    expect(await readFile(join(toolDir, '2.0.0', 'Divine.exe'), 'utf8')).toBe('divine 2');
  });

  it('неверный SHA-256 — INTEGRITY, прежняя версия остаётся рабочей', async () => {
    const { tools, toolDir } = setup();
    await tools.install('BG3', divine('1.0.0'));

    await expect(
      tools.install('BG3', divine('2.0.0', { sha256: 'f'.repeat(64) })),
    ).rejects.toMatchObject({
      code: 'INTEGRITY',
    });
    expect(await tools.status('BG3', divine('1.0.0'))).toMatchObject({ state: 'installed' });
    expect((await readdir(toolDir)).sort()).toEqual(['1.0.0', 'installed.json']);
  });

  it('основной источник недоступен — берётся зеркало', async () => {
    const { tools } = setup();
    const status = await tools.install(
      'BG3',
      divine('1.0.0', { sources: [server.url('/gone.zip'), server.url('/divine-1.zip')] }),
    );
    expect(status.state).toBe('installed');
    expect(server.hits('/gone.zip')).toBe(1);
  });

  it('инструмент без архива (один exe)', async () => {
    const { tools } = setup();
    const tool: ToolPackage = {
      id: 'msc-loc-tool',
      name: 'MscLocTool',
      version: '1.1.0',
      sources: [server.url('/MscLocTool.exe')],
      sha256: sha(mscTool),
      sizeBytes: mscTool.length,
      archive: null,
      entry: 'MscLocTool.exe',
    };
    const status = await tools.install('MSC', tool);
    expect(status.state).toBe('installed');
    expect(await readFile(status.entryPath ?? '', 'utf8')).toBe('MscLocTool single-file exe');
  });

  it('в архиве нет нужного exe — INTEGRITY, ничего не установлено', async () => {
    const { tools, toolDir } = setup();
    await expect(
      tools.install('BG3', divine('1.0.0', { entry: 'Missing.exe' })),
    ).rejects.toMatchObject({
      code: 'INTEGRITY',
    });
    expect(await readdir(toolDir)).toEqual([]);
  });

  it('отмена — ABORTED, без временных файлов', async () => {
    const { tools, toolDir } = setup();
    const controller = new AbortController();
    controller.abort();
    await expect(
      tools.install('BG3', divine('1.0.0'), { signal: controller.signal }),
    ).rejects.toMatchObject({
      code: 'ABORTED',
    });
    expect(await readdir(toolDir).catch(() => [])).toEqual([]);
  });

  it('параллельные установки одного инструмента скачивают его один раз', async () => {
    const { tools } = setup();
    await Promise.all([
      tools.install('BG3', divine('1.0.0')),
      tools.install('BG3', divine('1.0.0')),
    ]);
    expect(server.hits('/divine-1.zip')).toBe(1);
  });

  it('опасные id, entry и папка в архиве отклоняются', async () => {
    const { tools } = setup();
    await expect(tools.install('BG3', divine('1.0.0', { id: '../evil' }))).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    await expect(
      tools.install('BG3', divine('1.0.0', { entry: '../../evil.exe' })),
    ).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    await expect(tools.install('../BG3', divine('1.0.0'))).rejects.toMatchObject({
      code: 'VALIDATION',
    });
  });
});
