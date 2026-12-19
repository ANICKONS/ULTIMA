// Тексты самой игры по contentuid: английский и язык проекта. По ним скан пропускает строки
// модов, совпадающие с игрой (перевод даёт игра), отмечает строки, которые перекрывают текст
// игры, а сборка берёт официальный перевод. Папка игры только читается; итог — в кэше по
// размеру и времени изменения языкового пака (≈ 230 тыс. строк, Patch 8).
import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { z } from 'zod';
import { writeFileAtomic } from '../../../core/atomic';
import { AppError } from '../../../core/errors';
import type { Divine } from '../divine';
import { SOURCE_LANGUAGE_FOLDER } from '../languages';
import { parseLocaBinary } from '../loca-binary';

export const VANILLA_VERSION = 1;

export interface VanillaTexts {
  english: ReadonlyMap<string, string>;
  /** Пусто, если языкового пака проекта в игре нет. */
  target: ReadonlyMap<string, string>;
  /** Файлы локализации игры: перевод сборки не должен их перекрывать. */
  paths: string[];
}

const CacheSchema = z.strictObject({
  version: z.literal(VANILLA_VERSION),
  pak: z.string(),
  size: z.number(),
  mtimeMs: z.number(),
  paths: z.array(z.string()),
  entries: z.array(z.tuple([z.string(), z.string()])),
});
type LanguageCache = z.infer<typeof CacheSchema>;

/** Варианты строк по полу говорящего: дополняют основной файл, а не заменяют. */
const VARIANT_RE = /Gender\/|_to_|_M_|_F_/i;

async function firstFile(paths: readonly string[]): Promise<string | null> {
  for (const path of paths) {
    try {
      if ((await stat(path)).isFile()) return path;
    } catch {
      // Следующий кандидат.
    }
  }
  return null;
}

async function walk(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const nested = await Promise.all(
    entries.map((entry) => {
      const path = join(dir, entry.name);
      return entry.isDirectory() ? walk(path) : Promise.resolve([path]);
    }),
  );
  return nested.flat();
}

export function languagePakCandidates(gamePath: string, folder: string): string[] {
  const dir = join(gamePath, 'Data', 'Localization');
  return folder === SOURCE_LANGUAGE_FOLDER
    ? [join(dir, `${folder}.pak`), join(dir, folder, `${folder}.pak`)]
    : [join(dir, folder, `${folder}.pak`), join(dir, `${folder}.pak`)];
}

async function readLanguage(
  divine: Divine,
  pak: string,
  folder: string,
  tempRoot: string,
  signal?: AbortSignal,
): Promise<Pick<LanguageCache, 'paths' | 'entries'>> {
  const dir = await mkdtemp(join(tempRoot, 'vanilla-'));
  try {
    await divine.extract(pak, dir, `(?i)^Localization/${folder}/.+\\.loca$`, signal);
    const files = (await walk(dir)).map((file) => ({
      file,
      rel: relative(dir, file).split(sep).join('/'),
    }));
    // Основные файлы первыми; варианты по полу только дополняют то, чего в них нет.
    files.sort(
      (a, b) =>
        Number(VARIANT_RE.test(a.rel)) - Number(VARIANT_RE.test(b.rel)) ||
        a.rel.localeCompare(b.rel),
    );
    const texts = new Map<string, string>();
    for (const { file, rel } of files) {
      const variant = VARIANT_RE.test(rel);
      for (const entry of parseLocaBinary(await readFile(file))) {
        if (!variant || !texts.has(entry.uid)) texts.set(entry.uid, entry.text);
      }
    }
    return { paths: files.map((item) => item.rel), entries: [...texts] };
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
  }
}

async function loadLanguage(
  divine: Divine,
  gamePath: string,
  folder: string,
  dirs: { cacheDir: string; tempDir: string },
  signal?: AbortSignal,
): Promise<LanguageCache | null> {
  const pak = await firstFile(languagePakCandidates(gamePath, folder));
  if (pak === null) return null;
  const info = await stat(pak);
  const file = join(dirs.cacheDir, `vanilla-${folder.toLowerCase()}.json`);
  try {
    const parsed = CacheSchema.safeParse(JSON.parse(await readFile(file, 'utf8')));
    if (
      parsed.success &&
      parsed.data.pak === pak &&
      parsed.data.size === info.size &&
      parsed.data.mtimeMs === Math.floor(info.mtimeMs)
    ) {
      return parsed.data;
    }
  } catch {
    // Кэша нет или он испорчен — читаем пак.
  }
  const read = await readLanguage(divine, pak, folder, dirs.tempDir, signal);
  const cache: LanguageCache = {
    version: VANILLA_VERSION,
    pak,
    size: info.size,
    mtimeMs: Math.floor(info.mtimeMs),
    ...read,
  };
  await writeFileAtomic(file, JSON.stringify(cache));
  return cache;
}

export async function loadVanilla(
  divine: Divine,
  input: { gamePath: string; folder: string; cacheDir: string; tempDir: string },
  signal?: AbortSignal,
): Promise<VanillaTexts> {
  const dirs = { cacheDir: input.cacheDir, tempDir: input.tempDir };
  const english = await loadLanguage(divine, input.gamePath, SOURCE_LANGUAGE_FOLDER, dirs, signal);
  if (english === null || english.entries.length === 0) {
    throw new AppError('NOT_FOUND', 'Official localization of the game is not found', {
      reason: 'no-localization',
    });
  }
  const target = await loadLanguage(divine, input.gamePath, input.folder, dirs, signal);
  return {
    english: new Map(english.entries),
    target: new Map(target?.entries ?? []),
    paths: [...english.paths, ...(target?.paths ?? [])],
  };
}
