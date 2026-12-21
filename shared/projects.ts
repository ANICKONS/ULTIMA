// Проекты перевода. Запись проекта — schema 4 (`workspace\<GAME>\<id>.json`); записи 1.x
// (schema 3) читаются и переводятся в schema 4 при первом сохранении, с бэкапом.
import { z } from 'zod';
import { MenuPlaceSchema } from './mod-menu';
import { GameIdSchema } from './games';

export const PROJECT_SCHEMA_VERSION = 4;

const Sha256 = z.string().regex(/^[0-9a-f]{64}$/);

/** Форматы исходника мода: сам файл мода или архив с ним. */
export const SourceFormatSchema = z.enum(['pak', 'zip', 'rar', 'dll']);
export type SourceFormat = z.infer<typeof SourceFormatSchema>;

export const ProjectSourceSchema = z.strictObject({
  /** Абсолютный путь к исходнику (pak, архив, dll). */
  path: z.string().min(1),
  format: SourceFormatSchema,
  /** Хэш исходника на момент последнего чтения; `null` — ещё не читали (проект из 1.x). */
  sha256: Sha256.nullable(),
  size: z.number().int().nonnegative().nullable(),
  /** Файл мода внутри архива (`Mods/X.pak`); `null` — исходник и есть файл мода. */
  entry: z.string().nullable(),
});
export type ProjectSource = z.infer<typeof ProjectSourceSchema>;

/** Данные самого перевода как мода: имя, автор, описание, UUID (BG3). */
export const ProjectMetaSchema = z.strictObject({
  name: z.string().max(200),
  author: z.string().max(200),
  description: z.string().max(4000),
  /** UUID мода-перевода. Создаётся один раз и не меняется между сборками (BG3-6). */
  uuid: z.string().max(64),
});
export type ProjectMeta = z.infer<typeof ProjectMetaSchema>;

export const ProjectSchema = z.strictObject({
  schemaVersion: z.literal(PROJECT_SCHEMA_VERSION),
  id: z.uuid(),
  gameId: GameIdSchema,
  /** Растёт с каждым сохранением; сохранение со старой ревизией отклоняется. */
  revision: z.number().int().positive(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  source: ProjectSourceSchema,
  target: z.strictObject({ language: z.string().min(2).max(8) }),
  meta: ProjectMetaSchema,
  /** Только переводы строк: ключ строки → текст. Пустой текст = оставить оригинал. */
  translations: z.record(z.string(), z.string()),
  rows: z.strictObject({
    bookmarked: z.array(z.string()),
    hidden: z.array(z.string()),
    /** Ручная пометка «техническая / текст» поверх классификатора (MSC). */
    technical: z.record(z.string(), z.boolean()),
    /**
     * Перевод вставил авто-перевод, человек его ещё не правил и не отметил проверенным.
     * Записи до этой пометки поля не имеют — считаются проверенными.
     */
    machine: z.array(z.string()).default([]),
  }),
  /** Свои строки, которых нет в исходнике (MSC). */
  custom: z.array(z.strictObject({ id: z.uuid(), source: z.string(), target: z.string() })),
  stats: z.strictObject({
    /** Строк в исходнике при последнем чтении. */
    total: z.number().int().nonnegative(),
    /**
     * Сколько из них переведено. Считается по снимку исходника при каждом сохранении;
     * `null` — снимка ещё не было (проект из 1.x), тогда счёт идёт по самим переводам.
     */
    translated: z.number().int().nonnegative().nullable(),
  }),
});
export type Project = z.infer<typeof ProjectSchema>;

export const ProjectSummarySchema = z.strictObject({
  id: z.string(),
  gameId: GameIdSchema,
  name: z.string(),
  /** Имя исходного файла мода: `FountOfMoonlight.pak`. */
  sourceName: z.string(),
  targetLanguage: z.string(),
  translated: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
  updatedAt: z.iso.datetime(),
  /** Исходный файл больше не найден по сохранённому пути. */
  sourceMissing: z.boolean(),
  /** Пробный мод из комплекта программы (обучение): в игру не ставится. */
  sample: z.boolean().optional(),
});
export type ProjectSummary = z.infer<typeof ProjectSummarySchema>;

/** Итог сборки перевода. */
export const PackReportSchema = z.strictObject({
  /** Готовый файл (zip для BG3 Mod Manager). */
  outputPath: z.string(),
  /** Имя мода-перевода и его папка внутри пака. */
  name: z.string(),
  folder: z.string(),
  uuid: z.string(),
  /** Файлов локализации в паке. */
  files: z.number().int().nonnegative(),
  /** Строк в исходнике и сколько из них переведено (остальные остались оригиналом). */
  strings: z.number().int().nonnegative(),
  translated: z.number().int().nonnegative(),
  /** Переводов из проекта, строк для которых в исходнике уже нет. */
  stale: z.number().int().nonnegative(),
  /** Строк, из которых пришлось убрать недопустимые в XML символы. */
  sanitized: z.number().int().nonnegative(),
  /**
   * В пак лёг свой файл меню мода (BG3: `MCM_blueprint.json`) — переведены строки меню без
   * хэндла: игра не покажет перевод в списке модов.
   */
  menuFile: z.boolean().optional(),
});
export type PackReport = z.infer<typeof PackReportSchema>;

/** Переведённые строки исходника: непустой перевод для ключа из снимка. */
export function countTranslated(
  translations: Readonly<Record<string, string>>,
  keys: Iterable<string>,
): number {
  let count = 0;
  for (const key of keys) if ((translations[key] ?? '').trim() !== '') count += 1;
  return count;
}

/**
 * Запись перевода в порядке загрузки игры после установки: добавлена после оригинала,
 * перенесена к нему, обновлена на месте, уже была такой же, или не добавлена, потому что
 * оригинала в порядке загрузки нет.
 */
export const InstallOrderSchema = z.enum([
  'added',
  'moved',
  'updated',
  'unchanged',
  'not-listed',
  /** У игры нет порядка загрузки (MSC: таблица в папке модов). */
  'none',
]);
export type InstallOrder = z.infer<typeof InstallOrderSchema>;

/** Итог сборки для интерфейса: отчёт и ревизия записи после сборки (сборка могла её обновить). */
export const PackResultSchema = PackReportSchema.extend({
  revision: z.number().int().positive(),
});
export type PackResult = z.infer<typeof PackResultSchema>;

/** Итог «Установить в игру»: сборка с проверкой и установка. */
export const InstallResultSchema = PackResultSchema.pick({
  name: true,
  folder: true,
  uuid: true,
  strings: true,
  translated: true,
  sanitized: true,
  menuFile: true,
  revision: true,
}).extend({
  pakPath: z.string(),
  order: InstallOrderSchema,
  originalName: z.string(),
  backupPath: z.string().nullable(),
});
export type InstallResult = z.infer<typeof InstallResultSchema>;

/**
 * Строка исходника: ключ (contentuid у BG3, id литерала у MSC) и оригинальный текст. `kind` —
 * оценка классификатора (MSC): `technical` — похоже на идентификатор, по умолчанию скрыта;
 * `uncertain` — стоит проверить; нет поля — текст.
 */
export const SourceStringKindSchema = z.enum(['technical', 'uncertain']);
export type SourceStringKind = z.infer<typeof SourceStringKindSchema>;
export const SourceStringSchema = z.strictObject({
  key: z.string(),
  text: z.string(),
  kind: SourceStringKindSchema.optional(),
  /** Строка меню настроек мода (BG3: MCM) и где она в меню; нет — текст мода. */
  menu: MenuPlaceSchema.optional(),
});

/**
 * Техническая ли строка с учётом ручной пометки: пометка (`rows.technical`) главнее оценки
 * классификатора.
 */
export function isTechnical(
  string: { key: string; kind?: SourceStringKind | undefined },
  overrides: Readonly<Record<string, boolean>>,
): boolean {
  return overrides[string.key] ?? string.kind === 'technical';
}

/** Всё, что нужно редактору: запись проекта, строки исходника и данные оригинального мода. */
export const ProjectDocumentSchema = z.strictObject({
  project: ProjectSchema,
  strings: z.array(SourceStringSchema),
  original: z.strictObject({
    name: z.string(),
    author: z.string(),
    description: z.string(),
    version: z.string(),
  }),
  /** Исходник не найден, строки взяты из кэша: собрать перевод можно, обновить мод — нет. */
  sourceMissing: z.boolean(),
  /** Пробный мод из комплекта программы: в игру не ставится. */
  sample: z.boolean().optional(),
});
export type ProjectDocument = z.infer<typeof ProjectDocumentSchema>;

/** Что редактор сохраняет. Сохранение заменяет эти части записи целиком, без слияния. */
export const ProjectChangesSchema = ProjectSchema.pick({
  target: true,
  meta: true,
  translations: true,
  rows: true,
  custom: true,
});
export type ProjectChanges = z.infer<typeof ProjectChangesSchema>;

/** Сводка проекта для списка. */
export function summarizeProject(project: Project, sourceMissing: boolean): ProjectSummary {
  const path = project.source.path.replace(/\\/g, '/');
  // Переводы строк, которых в моде нет (или уже нет), прогресс не увеличивают.
  const translated =
    project.stats.translated ??
    Object.values(project.translations).filter((text) => text.trim() !== '').length;
  return {
    id: project.id,
    gameId: project.gameId,
    name: project.meta.name,
    sourceName: path.slice(path.lastIndexOf('/') + 1),
    targetLanguage: project.target.language,
    translated: project.stats.total > 0 ? Math.min(translated, project.stats.total) : translated,
    total: project.stats.total,
    updatedAt: project.updatedAt,
    sourceMissing,
  };
}
