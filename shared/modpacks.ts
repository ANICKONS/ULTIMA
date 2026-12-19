// Перевод сборок (BG3): экземпляр Mod Organizer 2 и его профили, как их видит frontend.
import { z } from 'zod';
import { GameIdSchema } from './games';
import { TranslationFailureSchema } from './translation';

export const ModpackProfileSummarySchema = z.strictObject({
  name: z.string(),
  /** Профиль выбран сейчас в MO2. */
  active: z.boolean(),
  /** Включённые моды (без разделителей). */
  mods: z.number().int().nonnegative(),
  paks: z.number().int().nonnegative(),
  bytes: z.number().nonnegative(),
});
export type ModpackProfileSummary = z.infer<typeof ModpackProfileSummarySchema>;

/**
 * Почему экземпляр не читается: `missing` — нет папки или `ModOrganizer.ini`, `wrong-game` —
 * экземпляр другой игры, `unreadable` — файлы MO2 не разобрать.
 */
export const ModpackSourceProblemSchema = z.enum(['missing', 'wrong-game', 'unreadable']);
export type ModpackSourceProblem = z.infer<typeof ModpackSourceProblemSchema>;

export const ModpackSourceSchema = z.strictObject({
  /** Папка экземпляра MO2 (с `ModOrganizer.ini`). */
  path: z.string(),
  problem: ModpackSourceProblemSchema.nullable(),
  /** Версия MO2. */
  version: z.string().nullable(),
  /** Игра экземпляра, как её называет MO2. */
  gameName: z.string().nullable(),
  profiles: z.array(ModpackProfileSummarySchema),
});
export type ModpackSource = z.infer<typeof ModpackSourceSchema>;

const Count = z.number().int().nonnegative();

/** Что изменилось в сборке с прошлого скана (по английскому тексту строк). */
export const ModpackChangesSchema = z.strictObject({
  added: Count,
  changed: Count,
  removed: Count,
});
export type ModpackChanges = z.infer<typeof ModpackChangesSchema>;

/** Итог скана сборки. */
export const ModpackScanSummarySchema = z.strictObject({
  scannedAt: z.iso.datetime(),
  /** Паков прочитано (без своего перевода). */
  paks: Count,
  /** Паков с английским текстом. */
  paksWithText: Count,
  /** Паков с meta.lsx, которых нет в порядке загрузки профиля. */
  notInLoadOrder: Count,
  /** Есть порядок загрузки (`modsettings.lsx`); нет — паки по имени файла. */
  loadOrder: z.boolean().default(true),
  /**
   * Файлов локализации, которые лежат в нескольких паках по одному пути: в игре действует
   * последний загруженный, поэтому без порядка загрузки текст может быть не тот.
   */
  conflicts: Count.default(0),
  /** Строк сборки для перевода (английский текст, который действует в игре). */
  strings: Count,
  /** Строк, совпадающих с текстом самой игры: перевод берётся из игры. */
  vanillaSame: Count,
  /** Строк, для которых в модах сборки уже есть перевод на язык проекта. */
  native: Count,
  /** Английских файлов локализации; у скольких уже есть файл перевода на том же пути. */
  sourceFiles: Count,
  nativeFiles: Count,
  /** Моды с прежним переводом сборки (свой или из ULTIMA 1.x): не читаются, убираются при установке. */
  previous: z.array(z.string()),
  /** Паки, которые не прочитались (первые 50). */
  errors: z.array(z.strictObject({ pak: z.string(), message: z.string() })).max(50),
  errorCount: Count,
  /** `null` — первый скан. */
  changes: ModpackChangesSchema.nullable(),
  /**
   * Строк, где слова английского те же, а разметка новая: прежний перевод получил её при
   * этом скане.
   */
  transferred: Count.default(0),
  /** Перевод из паспорта пака в сборке, который продолжил этот скан; `null` — не было. */
  continued: z
    .strictObject({
      name: z.string(),
      version: z.string(),
      author: z.string(),
      /** Строк взято из паспорта. */
      imported: Count,
      /** Проект принял имя, папку и UUID этого перевода (новый проект). */
      adopted: z.boolean(),
    })
    .nullable()
    .default(null),
});
export type ModpackScanSummary = z.infer<typeof ModpackScanSummarySchema>;

/** Номер ревизии сборки в версии пака (поле Version64 на 16 бит). */
export const MODPACK_REVISION_MAX = 0xffff;
export const ModpackPackSettingsSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  revision: z.number().int().min(0).max(MODPACK_REVISION_MAX).nullable(),
});
export type ModpackPackSettings = z.infer<typeof ModpackPackSettingsSchema>;

/** Версия пака: `1.0.<ревизия>.<сборка>`. */
export const modpackVersion = (revision: number | null, build: number): string =>
  `1.0.${revision ?? 0}.${build}`;

/**
 * Состояние строк сборки (анализатор сверки):
 * - `translated` — есть перевод под нынешний английский (из игры, памяти, ИИ или правка);
 * - `native` — перевод из модов сборки, проверка его не нашла ошибок;
 * - `changed` — перевод был, но английский с тех пор изменился (новая ревизия сборки);
 * - `stale` — перевод из модов сделан под старый английский или с ошибками;
 * - `failed` — перевести не удалось (разметка не сошлась);
 * - `todo` — перевода нет.
 * В очередь перевода идут `changed`, `stale`, `failed` и `todo`.
 */
export const ModpackProgressSchema = z.strictObject({
  strings: Count,
  translated: Count,
  /** Из них — машинный перевод, который человек ещё не проверял. */
  machine: Count,
  native: Count,
  changed: Count,
  stale: Count,
  failed: Count,
  todo: Count,
});
export type ModpackProgress = z.infer<typeof ModpackProgressSchema>;

export const UnitStateSchema = z.enum([
  'translated',
  'native',
  'changed',
  'stale',
  'failed',
  'todo',
]);
export type UnitState = z.infer<typeof UnitStateSchema>;

/**
 * Что анализатор нашёл в готовом переводе: `outdated` — перевод мода под старую версию
 * английского, `markup` — разметка не та, `untranslated` — совпадает с оригиналом, `script` —
 * нет букв языка перевода.
 */
export const TranslationIssueSchema = z.enum(['outdated', 'markup', 'untranslated', 'script']);
export type TranslationIssue = z.infer<typeof TranslationIssueSchema>;

/** Фильтр таблицы строк сборки. */
export const ModpackFilterSchema = z.enum([
  'all',
  'queued',
  'changed',
  'stale',
  'failed',
  'machine',
  'native',
]);
export type ModpackFilter = z.infer<typeof ModpackFilterSchema>;
export const MODPACK_FILTERS = ModpackFilterSchema.options;

/** Какие строки: вся сборка, категория (разделитель MO2; `null` — без категории) или мод. */
export const ModpackScopeSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('all') }),
  z.strictObject({ kind: z.literal('category'), name: z.string().max(260).nullable() }),
  z.strictObject({ kind: z.literal('mod'), mod: Count }),
]);
export type ModpackScope = z.infer<typeof ModpackScopeSchema>;

/** Мод сборки со строками. */
export const ModpackModSchema = z.strictObject({
  /** Индекс в списке модов скана: им строки ссылаются на мод. */
  index: Count,
  name: z.string(),
  category: z.string().nullable(),
  strings: Count,
  /** Переведено (наш перевод и перевод мода без ошибок). */
  done: Count,
  queued: Count,
});
export type ModpackMod = z.infer<typeof ModpackModSchema>;

/**
 * Откуда перевод строки: игра, память, ИИ, правка человека, машинный перевод, который человек
 * проверил (`reviewed`), или сам мод.
 */
export const ModpackOriginSchema = z.enum([
  'official',
  'memory',
  'ai',
  'manual',
  'reviewed',
  'native',
]);
export type ModpackOrigin = z.infer<typeof ModpackOriginSchema>;

export const ModpackRowSchema = z.strictObject({
  key: z.string(),
  text: z.string(),
  /** Версия английской записи (Larian поднимает её при правке текста). */
  version: z.string(),
  state: UnitStateSchema,
  /** Мод, чей текст действует в игре. */
  mod: Count,
  /** Строка перекрывает текст самой игры. */
  vanilla: z.boolean(),
  /** Действующий перевод; `null` — нет (или он устарел: см. `previous`). */
  translation: z.string().nullable(),
  origin: ModpackOriginSchema.nullable(),
  /** Движок машинного перевода (модель или `google`). */
  engine: z.string().nullable(),
  /** Английский изменился: под какой текст был наш перевод и сам перевод. */
  previous: z.strictObject({ text: z.string(), translation: z.string() }).nullable(),
  /** Перевод из модов сборки и что с ним не так. */
  native: z
    .strictObject({
      text: z.string(),
      version: z.string(),
      mod: Count,
      issues: z.array(TranslationIssueSchema),
    })
    .nullable(),
  failure: TranslationFailureSchema.nullable(),
  /** Замечания к нашему переводу (правка человека могла сломать разметку). */
  issues: z.array(TranslationIssueSchema),
});
export type ModpackRow = z.infer<typeof ModpackRowSchema>;

export const ModpackRowsSchema = z.strictObject({
  /** Строк в выборке (с фильтром и поиском). */
  total: Count,
  /** Строк по каждому фильтру в той же области и с тем же поиском. */
  counts: z.strictObject({
    all: Count,
    queued: Count,
    changed: Count,
    stale: Count,
    failed: Count,
    machine: Count,
    native: Count,
  }),
  rows: z.array(ModpackRowSchema),
});
export type ModpackRows = z.infer<typeof ModpackRowsSchema>;

/**
 * Решение по сверке: `keep-native` — оставить перевод мода (даже если анализатор нашёл
 * замечания), `retranslate` — вернуть строку в очередь перевода, `review` — машинный перевод
 * проверен человеком.
 */
export const ModpackDecisionSchema = z.enum(['keep-native', 'retranslate', 'review']);
export type ModpackDecision = z.infer<typeof ModpackDecisionSchema>;

/** К чему применить решение: к строкам по ключам или ко всей выборке экрана. */
export const ModpackTargetSchema = z.union([
  z.strictObject({ keys: z.array(z.string().min(1).max(512)).min(1).max(500) }),
  z.strictObject({
    scope: ModpackScopeSchema,
    filter: ModpackFilterSchema,
    query: z.string().max(200),
  }),
]);
export type ModpackTarget = z.infer<typeof ModpackTargetSchema>;

/** Сколько строк ждёт перевода. */
export const queuedOf = (progress: ModpackProgress): number =>
  progress.changed + progress.stale + progress.failed + progress.todo;

/** Итог сборки пака перевода сборки. */
export const ModpackPackReportSchema = z.strictObject({
  outputPath: z.string(),
  pakName: z.string(),
  version: z.string(),
  files: Count,
  entries: Count,
  translated: Count,
  fromGame: Count,
  native: Count,
  english: Count,
  overridden: Count,
  sanitized: Count,
});
export type ModpackPackReport = z.infer<typeof ModpackPackReportSchema>;

/** Откуда сборка: экземпляр MO2 или папка с паками. */
export const ModpackKindSchema = z.enum(['mo2', 'folder']);
export type ModpackKind = z.infer<typeof ModpackKindSchema>;

/** Итог установки пака в MO2. */
export const ModpackInstallSchema = z.strictObject({
  mod: z.string(),
  modDir: z.string(),
  pakPath: z.string(),
  order: z.enum(['added', 'moved', 'unchanged']),
  disabled: z.array(z.string()),
  backupPath: z.string(),
});
export type ModpackInstall = z.infer<typeof ModpackInstallSchema>;

/** Последняя установка в MO2: какая сборка и каким модом. */
export const ModpackInstalledSchema = z.strictObject({
  at: z.iso.datetime(),
  version: z.string(),
  mod: z.string(),
});
export type ModpackInstalled = z.infer<typeof ModpackInstalledSchema>;

/** Последняя сборка пака: когда и что вошло. */
export const ModpackLastPackSchema = z.strictObject({
  at: z.iso.datetime(),
  version: z.string(),
  files: Count,
  translated: Count,
  english: Count,
});
export type ModpackLastPack = z.infer<typeof ModpackLastPackSchema>;

/** Идущий авто-перевод сборки. */
export const ModpackJobSchema = z.strictObject({
  jobId: z.uuid(),
  done: Count,
  total: Count,
  failed: Count,
  paused: z.boolean(),
  startedAt: z.iso.datetime(),
  /** Оценка оставшегося времени, с; `null` — пока не оценить. */
  etaSec: Count.nullable(),
});
export type ModpackJob = z.infer<typeof ModpackJobSchema>;

/** Проект перевода сборки: экземпляр MO2, профиль и язык. */
export const ModpackSummarySchema = z.strictObject({
  id: z.uuid(),
  kind: ModpackKindSchema,
  name: z.string(),
  /** Папка экземпляра MO2 или папка с паками. */
  instance: z.string(),
  profile: z.string(),
  language: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  scan: ModpackScanSummarySchema.nullable(),
  /** `null` — сборка ещё не сканировалась. */
  progress: ModpackProgressSchema.nullable(),
  job: ModpackJobSchema.nullable(),
  /** Пак перевода: имя мода, папка, ревизия сборки и номер последней сборки. */
  pack: z.strictObject({
    name: z.string(),
    folder: z.string(),
    revision: z.number().int().nullable(),
    build: Count,
  }),
  lastPack: ModpackLastPackSchema.nullable(),
  installed: ModpackInstalledSchema.nullable(),
});
export type ModpackSummary = z.infer<typeof ModpackSummarySchema>;

/**
 * Ревизия сборки: что изменилось между двумя сканами. `id` — время нового скана, `previous` —
 * прошлого. Моды сравниваются по паку (имя, размер, время изменения), строки — по contentuid и
 * английскому тексту.
 */
export const ModpackRevisionSchema = z.strictObject({
  id: z.iso.datetime(),
  previous: z.iso.datetime(),
  mods: z.strictObject({
    added: z.array(z.string()),
    removed: z.array(z.string()),
    updated: z.array(z.string()),
  }),
  strings: ModpackChangesSchema,
});
export type ModpackRevision = z.infer<typeof ModpackRevisionSchema>;

export const ModpackChangeKindSchema = z.enum(['added', 'changed', 'removed']);
export type ModpackChangeKind = z.infer<typeof ModpackChangeKindSchema>;

/** Изменение строки в ревизии. */
export const ModpackChangeSchema = z.strictObject({
  kind: ModpackChangeKindSchema,
  key: z.string(),
  /** Мод (по имени: удалённого мода в нынешнем скане нет). */
  mod: z.string(),
  /** Английский до и после; у новой строки нет «до», у удалённой — «после». */
  before: z.string().nullable(),
  after: z.string().nullable(),
  /** Состояние строки сейчас; у удалённой — `null`. */
  state: UnitStateSchema.nullable(),
});
export type ModpackChange = z.infer<typeof ModpackChangeSchema>;

export const ModpackChangePageSchema = z.strictObject({
  total: Count,
  counts: z.strictObject({ all: Count, added: Count, changed: Count, removed: Count }),
  rows: z.array(ModpackChangeSchema),
});
export type ModpackChangePage = z.infer<typeof ModpackChangePageSchema>;

/** Сколько ревизий хранить у проекта (решение владельца). */
export const MODPACK_REVISIONS_KEPT = 5;

/** Событие `modpacks:progress`: ход авто-перевода сборки. */
export const ModpackJobEventSchema = z.strictObject({
  gameId: GameIdSchema,
  modpackId: z.uuid(),
  job: ModpackJobSchema,
});
export type ModpackJobEvent = z.infer<typeof ModpackJobEventSchema>;

export const ModpackStatusSchema = z.strictObject({
  gameId: GameIdSchema,
  /** `null` — папка MO2 не выбрана. */
  source: ModpackSourceSchema.nullable(),
});
export type ModpackStatus = z.infer<typeof ModpackStatusSchema>;
