// Текст одного пака сборки: файлы локализации, meta.lsx, blueprint меню модов MCM и паспорт
// перевода сборки (`shared/passport.ts`). Divine распаковывает только их во
// временную папку, `.loca` читается без Divine (`loca-binary.ts`). Итог кэшируется по имени
// файла, размеру и времени изменения, а не по пути: повторный скан после обновления сборки
// трогает только изменившиеся паки, даже если новую ревизию положили в другую папку. Пак с
// ошибкой не кэшируется (1.x кэшировал и пустой итог неудачного чтения). Исходные паки не
// меняются.
import { createHash } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { basename, join, relative, sep } from 'node:path';
import { z } from 'zod';
import { writeFileAtomic } from '../../../core/atomic';
import { hasCode, isAbortLike } from '../../../core/errors';
import type { ModpackPak } from '../../contract';
import type { Divine } from '../divine';
import { isLocalizationFile, languageOf } from '../layout';
import { parseLocaBinary } from '../loca-binary';
import { parseLocaXml } from '../loca-xml';
import { MCM_BLUEPRINT_RE } from '../mcm';
import { parseMetaLsx } from '../meta-lsx';
import { ModpackPassportSchema, parsePassport } from '../../shared/passport';

/**
 * Новая версия — все паки перечитываются. Паспорт добавлен без новой версии: паков с ним до
 * этого не было, поэтому старый кэш верен. Версия 2 — blueprint меню модов MCM: он есть у
 * паков, прочитанных раньше.
 */
export const PAK_SCAN_VERSION = 2;

/** Что распаковывать (регулярное выражение .NET по пути в паке). */
const EXPRESSION =
  '(?i)((^|/)Localization/[^/]+/.+\\.(loca|xml)$|^Mods/[^/]+/meta\\.lsx$|^Mods/[^/]+/ULTIMA/translation\\.json$|^Mods/[^/]+/MCM_blueprint\\.json$)';
const META_RE = /^Mods\/([^/]+)\/meta\.lsx$/i;
const PASSPORT_RE = /^Mods\/[^/]+\/ULTIMA\/translation\.json$/i;

const PakFileSchema = z.strictObject({
  path: z.string(),
  /** Папка языка в нижнем регистре: `english`, `russian`. */
  language: z.string(),
  /** Записи по порядку: contentuid, текст, версия. */
  entries: z.array(z.tuple([z.string(), z.string(), z.string()])),
});
export type PakFile = z.infer<typeof PakFileSchema>;

const PakScanSchema = z.strictObject({
  version: z.literal(PAK_SCAN_VERSION),
  pak: z.string(),
  size: z.number(),
  mtimeMs: z.number(),
  meta: z
    .strictObject({
      uuid: z.string(),
      folder: z.string(),
      name: z.string(),
      author: z.string(),
      description: z.string(),
    })
    .nullable(),
  /** Все файлы локализации пака, на всех языках. */
  files: z.array(PakFileSchema),
  /** Папки модулей (`Mods/<папка>/meta.lsx`). */
  folders: z.array(z.string()),
  /** Blueprint меню модов MCM (`Mods/<папка>/MCM_blueprint.json`) как есть. */
  blueprints: z.array(z.strictObject({ path: z.string(), text: z.string() })),
  /** Паспорт перевода сборки, если это пак перевода ULTIMA. */
  passport: ModpackPassportSchema.nullable().default(null),
  errors: z.array(z.string()),
});
export type PakScan = z.infer<typeof PakScanSchema>;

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

const firstLine = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).split(/\r?\n/)[0] ?? '';

/** Прочитать пак: Divine распаковывает файлы локализации и meta.lsx во временную папку. */
export async function scanPak(
  divine: Divine,
  pak: ModpackPak,
  tempRoot: string,
  signal?: AbortSignal,
): Promise<PakScan> {
  const result: PakScan = {
    version: PAK_SCAN_VERSION,
    pak: pak.path,
    size: pak.size,
    mtimeMs: pak.mtimeMs,
    meta: null,
    files: [],
    folders: [],
    blueprints: [],
    passport: null,
    errors: [],
  };
  const dir = await mkdtemp(join(tempRoot, 'pak-'));
  try {
    await divine.extract(pak.path, dir, EXPRESSION, signal);
    const paths = (await walk(dir))
      .map((file) => ({ file, rel: relative(dir, file).split(sep).join('/') }))
      .sort((a, b) => a.rel.localeCompare(b.rel));
    for (const { file, rel } of paths) {
      try {
        const meta = META_RE.exec(rel);
        if (meta !== null) {
          result.folders.push(meta[1] ?? '');
          const info = result.meta === null ? parseMetaLsx(await readFile(file, 'utf8')) : null;
          if (info !== null && info.uuid !== '') {
            result.meta = {
              uuid: info.uuid.toLowerCase(),
              folder: info.folder,
              name: info.name,
              author: info.author,
              description: info.description,
            };
          }
          continue;
        }
        if (PASSPORT_RE.test(rel)) {
          result.passport ??= parsePassport(await readFile(file, 'utf8'));
          continue;
        }
        if (MCM_BLUEPRINT_RE.test(rel)) {
          result.blueprints.push({ path: rel, text: await readFile(file, 'utf8') });
          continue;
        }
        const language = languageOf(rel);
        if (!isLocalizationFile(rel) || language === null) continue;
        const data = await readFile(file);
        const entries = /\.loca$/i.test(rel)
          ? parseLocaBinary(data)
          : parseLocaXml(data.toString('utf8'));
        result.files.push({
          path: rel,
          language: language.toLowerCase(),
          entries: entries.map((entry) => [entry.uid, entry.text, entry.version]),
        });
      } catch (error) {
        result.errors.push(`${rel}: ${firstLine(error)}`);
      }
    }
  } catch (error) {
    // Без .NET не прочитается ни один пак: это ошибка скана, а не пака.
    if (isAbortLike(error) || hasCode(error, 'RUNTIME_MISSING')) throw error;
    result.errors.push(firstLine(error));
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
  }
  return result;
}

/** Папка кэша паков внутри кэша игры. */
export const PAK_CACHE_DIR = 'modpack-paks';

const nameOf = (pak: string): string => basename(pak).toLowerCase();

/** Файл кэша пака: имя файла без учёта регистра, размер и время изменения. */
const cacheFile = (cacheDir: string, pak: ModpackPak): string =>
  join(
    cacheDir,
    `${createHash('sha256')
      .update(`${nameOf(pak.path)}|${pak.size}|${pak.mtimeMs}`)
      .digest('hex')
      .slice(0, 32)}.json`,
  );

async function readCached(file: string, pak: ModpackPak): Promise<PakScan | null> {
  try {
    const parsed = PakScanSchema.safeParse(JSON.parse(await readFile(file, 'utf8')));
    if (!parsed.success) return null;
    const cached = parsed.data;
    const same =
      nameOf(cached.pak) === nameOf(pak.path) &&
      cached.size === pak.size &&
      cached.mtimeMs === pak.mtimeMs;
    // Тот же пак по другому пути (новая папка ревизии): путь — нынешний.
    return same ? { ...cached, pak: pak.path } : null;
  } catch {
    return null;
  }
}

/** Пак из кэша или прочитанный заново (и записанный в кэш, если прочитался без ошибок). */
export async function scanPakCached(
  divine: Divine,
  pak: ModpackPak,
  dirs: { cacheDir: string; tempDir: string },
  signal?: AbortSignal,
): Promise<{ scan: PakScan; cached: boolean }> {
  const file = cacheFile(dirs.cacheDir, pak);
  const cached = await readCached(file, pak);
  if (cached !== null) return { scan: cached, cached: true };
  const scan = await scanPak(divine, pak, dirs.tempDir, signal);
  if (scan.errors.length === 0) await writeFileAtomic(file, JSON.stringify(scan));
  return { scan, cached: false };
}
