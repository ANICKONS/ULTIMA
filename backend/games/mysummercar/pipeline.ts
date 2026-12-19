// Моды My Summer Car — DLL для MSCLoader. Строки — литералы `ldstr` (MscLocTool `extract`), их
// id — `u` + SHA-256 текста. Классификатор отмечает технические строки (имена объектов, ключи
// настроек): их перевод ломает мод, поэтому по умолчанию они скрыты и в сборку не идут.
//
// Сборка — два способа:
// - `patch` (основной): таблица `Mods\Config\MSCLocAPI\<мод>.json` для патчера MSCLoc API, мод не
//   меняется. Патчер 1.1.1 читает только `entries` (id → перевод), поэтому варианты регистра
//   считаются здесь; `templates` — для патчеров новее.
// - `replace`: копия DLL с переводом внутри — только текстовые строки (в 1.x заменялись все
//   литералы, вместе с идентификаторами, — MSC-2).
import { copyFile, readFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { z } from 'zod';
import { withLanguageSuffix } from '@shared/languages';
import { isTechnical, type PackReport, type Project, type ProjectMeta } from '@shared/projects';
import { writeFileAtomic } from '../../core/atomic';
import { AppError, throwIfAborted } from '../../core/errors';
import { sanitizeFileName } from '../../core/fs-safe';
import { buildZip } from '../../core/zip-write';
import type { ModPipeline, SourceSnapshot, SourceString } from '../contract';
import { readAssemblyInfo } from './assembly';
import { classifyStrings } from './classifier';
import { installTable } from './install';
import { extractStrings, injectStrings } from './mscloc-tool';
import { MSCLOC_TOOL } from './tools';
import { buildTranslationTable, injectEntries } from './translation-table';

/** Копия DLL мода в кэше проекта: собрать перевод можно и без исходника. */
const ORIGINAL = 'original.dll';
/** Папка таблиц патчера внутри папки модов. */
export const TABLES_DIR = ['Config', 'MSCLocAPI'] as const;

const DataSchema = z.strictObject({
  assembly: z.string().nullable(),
  version: z.string().nullable(),
  dll: z.literal(ORIGINAL),
});

/** Имя таблицы — как в 1.x, чтобы новая сборка заменяла таблицу, поставленную 1.x. */
export function tableName(assembly: string): string {
  return `${assembly.replace(/[^a-zA-Z0-9_-]/g, '_').toLowerCase() || 'mod'}.json`;
}

/** Что не попадает в перевод: технические (с ручной пометкой) и скрытые строки. */
function excluded(project: Project, strings: readonly SourceString[]): Set<string> {
  const hidden = new Set(project.rows.hidden);
  return new Set(
    strings
      .filter((item) => hidden.has(item.key) || isTechnical(item, project.rows.technical))
      .map((item) => item.key),
  );
}

/** Имя DLL мода: файл внутри архива или сам исходник. */
function dllName(project: Project): string {
  const path = (project.source.entry ?? project.source.path).replace(/\\/g, '/');
  const name = path.slice(path.lastIndexOf('/') + 1);
  const safe = sanitizeFileName(name, 'mod.dll');
  return extname(safe).toLowerCase() === '.dll' ? safe : `${safe}.dll`;
}

const README = (mod: string) =>
  [
    `Перевод мода «${mod}» для My Summer Car (сделан в ULTIMA).`,
    '',
    'Нужен мод MSCLoc API: его ставит ULTIMA (Интеграция с игрой → В игре) или берите его',
    'на Nexus Mods. Скопируйте папку Mods из архива в папку игры (или в папку модов MSCLoader)',
    'с заменой файлов.',
    '',
    `Translation of the "${mod}" mod for My Summer Car (made with ULTIMA).`,
    'Requires the MSCLoc API mod. Copy the Mods folder from this archive into the game folder',
    '(or the MSCLoader mods folder), replacing files.',
    '',
  ].join('\r\n');

export const mscPipeline: ModPipeline = {
  installer: { install: installTable },
  modFileExtensions: ['.dll'],

  async ingest(modFile, cacheDir, context): Promise<SourceSnapshot> {
    throwIfAborted(context.signal);
    const tool = await context.resolveTool(MSCLOC_TOOL.id);
    const dll = join(cacheDir, ORIGINAL);
    await copyFile(modFile, dll);
    context.progress('extract', 0, 1);
    const extracted = await extractStrings(tool, dll, context.signal);
    // Один литерал может встречаться много раз: в таблице id один.
    const unique = new Map<string, (typeof extracted)[number]>();
    for (const item of extracted) {
      if (item.text.trim() !== '' && !unique.has(item.id)) unique.set(item.id, item);
    }
    if (unique.size === 0) {
      throw new AppError('NO_STRINGS', 'Mod has no text strings', { reason: 'empty' });
    }
    const classes = classifyStrings(
      [...unique.values()].map((item) => ({
        key: item.id,
        text: item.text,
        ...(item.context === undefined ? {} : { context: item.context }),
      })),
    );
    const info = await readAssemblyInfo(dll);
    context.progress('extract', 1, 1);
    const strings: SourceString[] = [...unique.values()].map((item) => {
      const category = classes.get(item.id)?.category ?? 'text';
      return category === 'text'
        ? { key: item.id, text: item.text }
        : { key: item.id, text: item.text, kind: category };
    });
    return {
      mod: {
        name: info.name ?? basename(modFile, extname(modFile)),
        author: '',
        description: info.description ?? '',
        version: info.version ?? '',
      },
      strings,
      data: { assembly: info.name, version: info.version, dll: ORIGINAL },
    };
  },

  defaultMeta(snapshot, language, uuid): ProjectMeta {
    return {
      name: withLanguageSuffix(snapshot.mod.name, language),
      author: snapshot.mod.author,
      description: '',
      uuid,
    };
  },

  outputFileName(project, mode) {
    const name = sanitizeFileName(project.meta.name, 'translation');
    return mode === 'replace' ? `${name}_DLL.zip` : `${name}.zip`;
  },

  outputFilter: { name: 'ZIP', extensions: ['zip'] },

  async pack({ project, snapshot, cacheDir, outputPath, mode }, context): Promise<PackReport> {
    const data = DataSchema.parse(snapshot.data);
    const sources = new Map(snapshot.strings.map((item) => [item.key, item.text]));
    const exclude = excluded(project, snapshot.strings);
    const countable = snapshot.strings.filter((item) => !exclude.has(item.key));
    const translated = countable.filter(
      (item) => (project.translations[item.key] ?? '').trim() !== '',
    ).length;
    const stale = Object.keys(project.translations).filter((key) => !sources.has(key)).length;
    const assembly = data.assembly ?? snapshot.mod.name;

    let files: { name: string; data: Buffer | string }[];
    if (mode === 'replace') {
      const tool = await context.resolveTool(MSCLOC_TOOL.id);
      const name = dllName(project);
      const output = join(context.tempDir, name);
      context.progress('pack', 0, 1);
      const replaced = await injectStrings(
        tool,
        {
          dll: join(cacheDir, data.dll),
          translations: injectEntries({ sources, translations: project.translations, exclude }),
          output,
          tempDir: context.tempDir,
        },
        context.signal,
      );
      // Готовая DLL должна остаться той же сборкой .NET.
      const check = await readAssemblyInfo(output);
      if (data.assembly !== null && check.name !== data.assembly) {
        throw new AppError('PACK_VERIFY_FAILED', 'Built DLL is not the same assembly', {
          expected: data.assembly,
          actual: check.name,
        });
      }
      const info = {
        schema: 1,
        mode: 'replace',
        originalModName: snapshot.mod.name,
        language: project.target.language,
        translator: project.meta.author,
        appVersion: context.appVersion ?? '',
        replacedStrings: replaced,
        dll: name,
      };
      files = [
        { name, data: await readFile(output) },
        { name: 'info.json', data: `${JSON.stringify(info, null, 2)}\n` },
      ];
    } else {
      const table = buildTranslationTable({
        targetAssembly: assembly,
        originalModName: snapshot.mod.name,
        language: project.target.language,
        translator: project.meta.author,
        appVersion: context.appVersion ?? '',
        sources,
        translations: project.translations,
        exclude,
        custom: project.custom,
      });
      files = [
        {
          name: ['Mods', ...TABLES_DIR, tableName(assembly)].join('/'),
          data: `${JSON.stringify(table, null, 2)}\n`,
        },
        { name: 'info.txt', data: README(snapshot.mod.name) },
      ];
    }
    throwIfAborted(context.signal);
    await writeFileAtomic(outputPath, buildZip(files));
    context.progress('pack', 1, 1);
    return {
      outputPath,
      name: project.meta.name,
      folder: '',
      uuid: '',
      files: files.length - 1,
      strings: countable.length,
      translated,
      stale,
      sanitized: 0,
    };
  },
};
