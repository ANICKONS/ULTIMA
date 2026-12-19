import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildLocaBinary } from '../../../../tests/helpers/loca';
import { createTempDir } from '../../../../tests/helpers/temp';
import type { Divine } from '../divine';
import { loadVanilla } from './vanilla';

let temp: Awaited<ReturnType<typeof createTempDir>>;
beforeEach(async () => {
  temp = await createTempDir();
});
afterEach(() => temp.cleanup());

const LANGUAGE_FILES: Record<string, Record<string, Buffer>> = {
  'English.pak': {
    'Localization/English/english.loca': buildLocaBinary([
      { uid: 'h1', text: 'Fireball' },
      { uid: 'h2', text: 'Hello' },
    ]),
  },
  'Russian.pak': {
    'Localization/Russian/russian.loca': buildLocaBinary([{ uid: 'h1', text: 'Огненный шар' }]),
    'Localization/Russian/Gender/Female/russian.loca': buildLocaBinary([
      { uid: 'h1', text: 'Огненный шар (она)' },
      { uid: 'h2', text: 'Привет (она)' },
    ]),
  },
};

function fakeDivine(): Divine & { calls: string[] } {
  const divine = {
    calls: [] as string[],
    list: () => Promise.resolve([]),
    async extract(pak: string, destination: string) {
      const name = pak.split(/[\\/]/).pop() ?? '';
      divine.calls.push(name);
      for (const [path, content] of Object.entries(LANGUAGE_FILES[name] ?? {})) {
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

async function game(withRussian = true): Promise<string> {
  const localization = join(temp.dir, 'game', 'Data', 'Localization');
  await mkdir(join(localization, 'Russian'), { recursive: true });
  await writeFile(join(localization, 'English.pak'), 'pak');
  if (withRussian) await writeFile(join(localization, 'Russian', 'Russian.pak'), 'pak');
  return join(temp.dir, 'game');
}

describe('тексты игры', () => {
  it('английский и язык проекта; варианты по полу только дополняют; повтор — из кэша', async () => {
    const divine = fakeDivine();
    const input = {
      gamePath: await game(),
      folder: 'Russian',
      cacheDir: join(temp.dir, 'cache'),
      tempDir: temp.dir,
    };
    const texts = await loadVanilla(divine, input);
    expect([...texts.english]).toEqual([
      ['h1', 'Fireball'],
      ['h2', 'Hello'],
    ]);
    expect(texts.target.get('h1')).toBe('Огненный шар');
    expect(texts.target.get('h2')).toBe('Привет (она)');
    expect(texts.paths).toContain('Localization/Russian/russian.loca');

    const again = await loadVanilla(divine, input);
    expect([...again.target]).toEqual([...texts.target]);
    expect(divine.calls).toEqual(['English.pak', 'Russian.pak']);
  });

  it('нет пака языка — перевода игры нет; нет английского — NOT_FOUND', async () => {
    const divine = fakeDivine();
    const gamePath = await game(false);
    const input = {
      gamePath,
      folder: 'Russian',
      cacheDir: join(temp.dir, 'cache'),
      tempDir: temp.dir,
    };
    expect((await loadVanilla(divine, input)).target.size).toBe(0);
    await expect(
      loadVanilla(divine, { ...input, gamePath: join(temp.dir, 'nope') }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', details: { reason: 'no-localization' } });
  });
});
