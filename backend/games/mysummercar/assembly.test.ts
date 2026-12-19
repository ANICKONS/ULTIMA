import { existsSync, readdirSync } from 'node:fs';
import { copyFile, mkdir, readFile, truncate, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTempDir } from '../../../tests/helpers/temp';
import { parseAssemblyInfo, readAssemblyInfo, type AssemblyInfo } from './assembly';

const NULLS: AssemblyInfo = { name: null, version: null, description: null };

// Настоящие сборки .NET 8 с этой машины; без .NET 8 тесты на них пропускаются.
const NETCORE = 'C:/Program Files/dotnet/shared/Microsoft.NETCore.App';
const NET8 = (() => {
  try {
    return readdirSync(NETCORE)
      .filter((version) => version.startsWith('8.'))
      .map((version) => join(NETCORE, version))
      .find((dir) => existsSync(join(dir, 'System.Runtime.dll')));
  } catch {
    return undefined;
  }
})();
const SYSTEM_RUNTIME = join(NET8 ?? '', 'System.Runtime.dll'); // PE32
const COMPONENT_MODEL = join(NET8 ?? '', 'System.ComponentModel.dll'); // PE32+

// Мод из тестов 1.x: читается на месте, в репозиторий 2.0 не копируется.
const QUALITY_TWEAKS = 'C:/VS Projects/DIQ - RU PROJECT/ULTIMA/Backend/tests/MSCQualityTweaks.dll';

/** Простой ГПСЧ (mulberry32): порча байтов одинакова от запуска к запуску. */
function prng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Заголовок MZ с e_lfanew → 0x40 и подписью PE, дальше файл обрывается. */
function truncatedPe(extra = 0): Uint8Array {
  const bytes = new Uint8Array(0x44 + extra);
  const view = new DataView(bytes.buffer);
  view.setUint16(0, 0x5a4d, true);
  view.setUint32(0x3c, 0x40, true);
  view.setUint32(0x40, 0x00004550, true);
  return bytes;
}

const expectShape = (info: AssemblyInfo) => {
  for (const value of [info.name, info.version, info.description]) {
    expect(value === null || (typeof value === 'string' && value !== '')).toBe(true);
  }
};

describe('MSC: сведения о сборке — мусор', () => {
  it('пустой буфер, не PE и обрезанный заголовок PE — все null без исключений', () => {
    const lfanewOutside = truncatedPe();
    new DataView(lfanewOutside.buffer).setUint32(0x3c, 0xffffffff, true);
    for (const bytes of [
      new Uint8Array(0),
      new TextEncoder().encode('this is not a PE file at all'),
      truncatedPe(),
      truncatedPe(10),
      lfanewOutside,
      new Uint8Array(0x400).fill(0xff),
    ]) {
      expect(parseAssemblyInfo(bytes)).toEqual(NULLS);
    }
  });

  describe('файлы', () => {
    let temp: Awaited<ReturnType<typeof createTempDir>>;
    beforeEach(async () => {
      temp = await createTempDir();
    });
    afterEach(() => temp.cleanup());

    it('нет файла, папка вместо файла, не PE — все null', async () => {
      const garbage = join(temp.dir, 'notpe.dll');
      await writeFile(garbage, 'this is not a PE file at all');
      await mkdir(join(temp.dir, 'folder.dll'));
      expect(await readAssemblyInfo(garbage)).toEqual(NULLS);
      expect(await readAssemblyInfo(join(temp.dir, 'folder.dll'))).toEqual(NULLS);
      expect(await readAssemblyInfo(join(temp.dir, 'missing.dll'))).toEqual(NULLS);
    });

    it.skipIf(NET8 === undefined)('файл больше 64 МБ не читается', async () => {
      const big = join(temp.dir, 'big.dll');
      await copyFile(SYSTEM_RUNTIME, big);
      expect((await readAssemblyInfo(big)).name).toBe('System.Runtime');
      // Те же байты в начале, дальше нули: без предела имя прочиталось бы.
      await truncate(big, 64 * 1024 * 1024 + 1);
      expect(parseAssemblyInfo(await readFile(big)).name).toBe('System.Runtime');
      expect(await readAssemblyInfo(big)).toEqual(NULLS);
    });
  });
});

describe.skipIf(NET8 === undefined)('MSC: сведения о сборке — .NET 8', () => {
  it('System.Runtime (PE32): имя и версия из таблицы Assembly', async () => {
    const info = await readAssemblyInfo(SYSTEM_RUNTIME);
    expect(info.name).toBe('System.Runtime');
    expect(info.version).toMatch(/^8\.0\.0\.0$/);
    expect(info.description).toEqual(expect.any(String));
    expect(parseAssemblyInfo(await readFile(SYSTEM_RUNTIME))).toEqual(info);
  });

  it('System.ComponentModel (PE32+)', async () => {
    const info = await readAssemblyInfo(COMPONENT_MODEL);
    expect(info.name).toBe('System.ComponentModel');
    expect(info.version).toBe('8.0.0.0');
  });

  it('обрезанная и испорченная сборка не роняет разбор', async () => {
    const bytes = await readFile(SYSTEM_RUNTIME);
    for (let length = 0; length < bytes.length; length += 97) {
      expectShape(parseAssemblyInfo(bytes.subarray(0, length)));
    }
    // Портим заголовки PE и корень метаданных: там все смещения, от которых идёт чтение.
    const metadata = bytes.indexOf('BSJB');
    expect(metadata).toBeGreaterThan(0);
    const random = prng(0xdecaf);
    const spot = (from: number, size: number) => from + Math.floor(random() * size);
    for (let i = 0; i < 400; i++) {
      const copy = Uint8Array.from(bytes);
      for (let j = 0; j < 8; j++) {
        const at = random() < 0.5 ? spot(0, 0x400) : spot(metadata, 0x200);
        copy[at] = Math.floor(random() * 256);
      }
      expectShape(parseAssemblyInfo(copy));
    }
  });
});

describe('MSC: сведения о сборке — мод MSCQualityTweaks', () => {
  it.skipIf(!existsSync(QUALITY_TWEAKS))('имя, версия и описание', async () => {
    expect(await readAssemblyInfo(QUALITY_TWEAKS)).toEqual({
      name: 'MSCQualityTweaks',
      // Сверено с System.Reflection.AssemblyName: Build ≠ Minor, порядок полей проверяется.
      version: '1.0.1.0',
      description: 'Configurable quality-of-life features for My Summer Car.',
    });
  });
});
