import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GameModule } from '../../games/contract';
import { createTempDir } from '../../../tests/helpers/temp';
import { createSamples } from './samples';

const game = (sampleMod?: string) => ({ sampleMod }) as unknown as GameModule;

describe('пробные моды', () => {
  it('путь из комплекта; пробный ли исходник — по папке, без учёта регистра и слэшей', async () => {
    const dir = await createTempDir();
    await mkdir(join(dir.dir, 'bg3'), { recursive: true });
    await writeFile(join(dir.dir, 'bg3', 'UltimaSample.pak'), 'pak');
    const samples = createSamples(dir.dir);
    const path = await samples.pathOf(game('bg3/UltimaSample.pak'));
    expect(path).toBe(join(dir.dir, 'bg3', 'UltimaSample.pak'));
    expect(samples.isSample(path)).toBe(true);
    expect(samples.isSample(path.toUpperCase().replace(/\\/g, '/'))).toBe(true);
    expect(samples.isSample(join(`${dir.dir}-other`, 'bg3', 'UltimaSample.pak'))).toBe(false);
    expect(samples.isSample('D:\\Mods\\UltimaSample.pak')).toBe(false);
    await dir.cleanup();
  });

  it('нет у игры — NOT_SUPPORTED, нет файла — NOT_FOUND, без папки — ничего не пробное', async () => {
    const dir = await createTempDir();
    const samples = createSamples(dir.dir);
    await expect(samples.pathOf(game())).rejects.toMatchObject({
      code: 'NOT_SUPPORTED',
      details: { reason: 'no-sample' },
    });
    await expect(samples.pathOf(game('bg3/Missing.pak'))).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(createSamples(null).isSample(join(dir.dir, 'bg3', 'UltimaSample.pak'))).toBe(false);
    await dir.cleanup();
  });
});
