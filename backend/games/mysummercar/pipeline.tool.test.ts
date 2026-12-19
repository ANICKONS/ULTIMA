// Настоящий MscLocTool и настоящий мод: тест идёт, только если оба есть на машине (инструмент —
// в папке инструментов разработки, мод — тестовый файл 1.x; в репозиторий 2.0 он не копируется).
import { existsSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Project } from '@shared/projects';
import { createTempDir } from '../../../tests/helpers/temp';
import { extractZip } from '../../core/archive';
import { hashFile } from '../../core/hash';
import type { PipelineContext, SourceSnapshot } from '../contract';
import { extractStrings } from './mscloc-tool';
import { mscPipeline } from './pipeline';
import { stringId } from './string-id';

const TOOL = [
  process.env.APPDATA === undefined
    ? undefined
    : join(
        process.env.APPDATA,
        'ULTIMA-dev',
        'Tools',
        'MSC',
        'mscloc-tool',
        '1.1.0',
        'MscLocTool.exe',
      ),
].find((path) => path !== undefined && existsSync(path));
const MOD = [
  join(
    import.meta.dirname,
    '..',
    '..',
    '..',
    '..',
    'ULTIMA',
    'Backend',
    'tests',
    'MSCQualityTweaks.dll',
  ),
].find((path) => existsSync(path));

describe.skipIf(process.platform !== 'win32' || TOOL === undefined || MOD === undefined)(
  'MSC: чтение и сборка настоящего мода',
  () => {
    let temp: Awaited<ReturnType<typeof createTempDir>>;
    let step = 0;
    const context = async (): Promise<PipelineContext> => {
      const tempDir = join(temp.dir, `tmp-${(step += 1)}`);
      await mkdir(tempDir, { recursive: true });
      return {
        tempDir,
        resolveTool: () => Promise.resolve(TOOL ?? ''),
        progress: () => undefined,
        appVersion: '2.0.0-test',
      };
    };
    const project = (snapshot: SourceSnapshot, translations: Record<string, string>): Project => ({
      schemaVersion: 4,
      id: '00000000-0000-4000-8000-000000000001',
      gameId: 'mysummercar',
      revision: 1,
      createdAt: '2026-12-15T10:00:00.000Z',
      updatedAt: '2026-12-15T10:00:00.000Z',
      source: {
        path: 'D:\\Mods\\MSCQualityTweaks.dll',
        format: 'dll',
        sha256: null,
        size: null,
        entry: null,
      },
      target: { language: 'ru' },
      meta: { name: 'MSCQualityTweaks_RU', author: 'Anickon', description: '', uuid: '' },
      translations,
      rows: { bookmarked: [], hidden: [], technical: {}, machine: [] },
      custom: [
        { id: '00000000-0000-4000-8000-000000000002', source: 'Extra line', target: 'Своя строка' },
      ],
      stats: { total: snapshot.strings.length, translated: 0 },
    });

    beforeEach(async () => {
      temp = await createTempDir();
    });
    afterEach(() => temp.cleanup());

    it('чтение: id литералов, классификатор, имя и версия сборки; сборка таблицей и копией DLL', async () => {
      const cache = join(temp.dir, 'cache');
      await mkdir(cache, { recursive: true });
      const snapshot = await mscPipeline.ingest(MOD ?? '', cache, await context());
      expect(snapshot.mod).toMatchObject({ name: 'MSCQualityTweaks', version: '1.0.1.0' });
      for (const item of snapshot.strings.slice(0, 50)) expect(item.key).toBe(stringId(item.text));
      const identifier = snapshot.strings.find(
        (item) => item.text === 'MSCQualityTweaks_JackAttach',
      );
      expect(identifier?.kind).toBe('technical');
      const text = snapshot.strings.find((item) => item.kind === undefined && /\s/.test(item.text));
      expect(text).toBeDefined();
      const original = await hashFile(join(cache, 'original.dll'));

      const translations = {
        [text?.key ?? '']: 'Перевод строки',
        [identifier?.key ?? '']: 'Не переводить',
      };
      const proj = project(snapshot, translations);

      // patch: таблица для MSCLoc API, техническая строка в неё не попала.
      const patchZip = join(temp.dir, 'patch.zip');
      const patch = await mscPipeline.pack(
        { project: proj, snapshot, cacheDir: cache, outputPath: patchZip, mode: 'patch' },
        await context(),
      );
      expect(patch).toMatchObject({ translated: 1, files: 1 });
      const patchDir = join(temp.dir, 'patch');
      await extractZip(patchZip, patchDir);
      const table = JSON.parse(
        await readFile(
          join(patchDir, 'Mods', 'Config', 'MSCLocAPI', 'mscqualitytweaks.json'),
          'utf8',
        ),
      ) as { targetAssembly: string; appVersion: string; entries: Record<string, string> };
      expect(table.targetAssembly).toBe('MSCQualityTweaks');
      expect(table.appVersion).toBe('2.0.0-test');
      expect(table.entries[text?.key ?? '']).toBe('Перевод строки');
      expect(table.entries[identifier?.key ?? '']).toBeUndefined();
      expect(table.entries[stringId('Extra line')]).toBe('Своя строка');

      // replace: копия DLL с переводом, оригинал в кэше не тронут.
      const replaceZip = join(temp.dir, 'replace.zip');
      await mscPipeline.pack(
        { project: proj, snapshot, cacheDir: cache, outputPath: replaceZip, mode: 'replace' },
        await context(),
      );
      const replaceDir = join(temp.dir, 'replace');
      await extractZip(replaceZip, replaceDir);
      const strings = await extractStrings(TOOL ?? '', join(replaceDir, 'MSCQualityTweaks.dll'));
      expect(strings.some((item) => item.text === 'Перевод строки')).toBe(true);
      expect(strings.some((item) => item.text === 'Не переводить')).toBe(false);
      expect((await hashFile(join(cache, 'original.dll'))).sha256).toBe(original.sha256);
    }, 120_000);
  },
);
