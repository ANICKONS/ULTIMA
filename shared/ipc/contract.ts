// IPC-контракт: единственный источник правды о том, что frontend может спросить у backend
// и какие события получает. Backend проверяет каждый вызов схемой `input`, типы на обеих
// сторонах выводятся из этих же схем. Заглушка frontend (platform/mock) реализует тот же контракт.
import { z } from 'zod';
import { AccountStatusSchema } from '../account';
import { AiStatusSchema, LOCAL_MODELS } from '../ai';
import { CloudKeySchema, CloudProviderIdSchema, CloudStatusSchema } from '../cloud';
import {
  DictionaryEntrySchema,
  DictionaryImportResultSchema,
  DictionaryStatusSchema,
  TermMatchSchema,
  UserTermInputSchema,
  UserTermSchema,
} from '../dictionary';
import {
  GameDescriptorSchema,
  GameIdSchema,
  IntegrationStatusSchema,
  PackModeSchema,
} from '../games';
import {
  InstallResultSchema,
  PackResultSchema,
  ProjectChangesSchema,
  ProjectDocumentSchema,
  ProjectSummarySchema,
  SourceStringSchema,
} from '../projects';
import { findLanguage } from '../languages';
import { MenuAuthorRequestSchema } from '../mod-menu';
import {
  ModpackChangeKindSchema,
  ModpackDecisionSchema,
  ModpackChangePageSchema,
  ModpackFilterSchema,
  ModpackInstallSchema,
  ModpackJobEventSchema,
  ModpackModSchema,
  ModpackPackReportSchema,
  ModpackPackSettingsSchema,
  ModpackQueueSchema,
  ModpackRedoSchema,
  ModpackRevisionSchema,
  ModpackRowSchema,
  ModpackRowsSchema,
  ModpackScopeSchema,
  ModpackStatusSchema,
  ModpackSummarySchema,
  ModpackTargetSchema,
} from '../modpacks';
import { SettingsPatchSchema, SettingsSchema } from '../settings';
import { UpdateStatusSchema } from '../updates';
import {
  MAX_TRANSLATION_UNITS,
  TranslationEngineIdSchema,
  TranslationMemoryUnitSchema,
  TranslationProgressSchema,
  TranslationResultSchema,
  TranslationUnitSchema,
  TranslationUnitsEventSchema,
} from '../translation';
import type { CommandChannel, EventChannel } from './channels';

export const OpId = z.uuid();

export const OpProgress = z.strictObject({
  opId: OpId,
  phase: z.string().max(64),
  done: z.number().nonnegative(),
  total: z.number().nonnegative(),
});

export const AppInfo = z.strictObject({
  name: z.string(),
  version: z.string(),
  electron: z.string(),
  chrome: z.string(),
  node: z.string(),
  platform: z.string(),
  packaged: z.boolean(),
});

export const WindowState = z.strictObject({
  maximized: z.boolean(),
  focused: z.boolean(),
});

const Empty = z.strictObject({});
const GameInput = z.strictObject({ gameId: GameIdSchema });
/** Словарь игры для языка перевода. */
const DictionaryInput = z.strictObject({
  gameId: GameIdSchema,
  language: z.string().refine((code) => findLanguage(code) !== undefined, 'Unknown language'),
});
const ToolId = z.string().regex(/^[a-z0-9][a-z0-9-]{1,40}$/);
const ProjectId = z.uuid();
/** Текста в одной задаче перевода — не больше 20 млн символов (крупные моды — около 2 млн). */
const MAX_TRANSLATION_CHARS = 20_000_000;

interface CommandSpec {
  readonly input: z.ZodType;
  readonly output: z.ZodType;
}

export const commands = {
  'app:info': { input: Empty, output: AppInfo },
  /** Открывает ссылку в браузере. Только https и только адреса из списка разрешённых. */
  'app:openExternal': {
    input: z.strictObject({ url: z.string().min(1).max(2048) }),
    output: Empty,
  },
  /** Ошибки и предупреждения frontend в общий лог. Частота ограничена. */
  'log:write': {
    input: z.strictObject({
      level: z.enum(['info', 'warn', 'error']),
      message: z.string().min(1).max(2000),
      details: z.string().max(8000).optional(),
    }),
    output: z.strictObject({ accepted: z.boolean() }),
  },
  /** Отмена долгой операции по её opId. */
  'op:cancel': {
    input: z.strictObject({ opId: OpId }),
    output: z.strictObject({ cancelled: z.boolean() }),
  },

  'window:minimize': { input: Empty, output: Empty },
  'window:toggleMaximize': { input: Empty, output: WindowState },
  /** Закрытие окна. Несохранённые изменения frontend проверяет до вызова. */
  'window:close': { input: Empty, output: Empty },
  'window:getState': { input: Empty, output: WindowState },
  /** Инструменты разработчика: в сборке — только уровню «разработчик» (FORBIDDEN, `tier`). */
  'window:devTools': { input: Empty, output: Empty },

  'settings:get': { input: Empty, output: SettingsSchema },
  /** Частичное обновление; итог проверяется полной схемой, ответ — новые настройки целиком. */
  'settings:update': {
    input: z.strictObject({ patch: SettingsPatchSchema }),
    output: SettingsSchema,
  },

  'games:list': { input: Empty, output: z.array(GameDescriptorSchema) },

  'integration:status': { input: GameInput, output: IntegrationStatusSchema },
  /** Поиск игры в библиотеках Steam. NOT_FOUND, если не нашлась. */
  'integration:detectGamePath': { input: GameInput, output: IntegrationStatusSchema },
  /** Выбор папки игры в системном диалоге. ABORTED, если пользователь закрыл диалог. */
  'integration:pickGamePath': { input: GameInput, output: IntegrationStatusSchema },
  'integration:clearGamePath': { input: GameInput, output: IntegrationStatusSchema },

  /** Установка инструмента; прогресс идёт событием `op:progress` с этим opId. */
  'tools:install': {
    input: z.strictObject({ gameId: GameIdSchema, toolId: ToolId, opId: OpId }),
    output: IntegrationStatusSchema,
  },
  'tools:remove': {
    input: z.strictObject({ gameId: GameIdSchema, toolId: ToolId }),
    output: IntegrationStatusSchema,
  },
  /**
   * Компонент в папке игры (MSC: MSCLoc API): скачать (прогресс — `op:progress`) и положить в
   * папку модов с бэкапом. Игра запущена — FILE_LOCKED (`game-running`), загрузчика нет —
   * NOT_FOUND (`loader-missing` / `loader-unsupported`).
   */
  'components:install': {
    input: z.strictObject({ gameId: GameIdSchema, componentId: ToolId, opId: OpId }),
    output: IntegrationStatusSchema,
  },
  /** Убрать компонент из папки игры (с бэкапом); таблицы перевода остаются. */
  'components:remove': {
    input: z.strictObject({ gameId: GameIdSchema, componentId: ToolId }),
    output: IntegrationStatusSchema,
  },

  /** Перевод сборок: выбранный экземпляр Mod Organizer 2 и сводка его профилей. */
  'modpacks:status': { input: GameInput, output: ModpackStatusSchema },
  /**
   * Выбрать папку экземпляра MO2 в системном диалоге. Закрыли диалог — ABORTED, нет
   * `ModOrganizer.ini` — NOT_FOUND (`not-mo2`), экземпляр другой игры — NOT_SUPPORTED
   * (`wrong-game`, `gameName`).
   */
  'modpacks:pickSource': { input: GameInput, output: ModpackStatusSchema },
  'modpacks:clearSource': { input: GameInput, output: ModpackStatusSchema },
  /** Проекты перевода сборок игры (все экземпляры). */
  'modpacks:list': { input: GameInput, output: z.array(ModpackSummarySchema) },
  /**
   * Проект для профиля выбранного экземпляра MO2 и языка; такой уже есть — возвращается он.
   * Профиля нет — NOT_FOUND (`no-profile`), папка MO2 не выбрана — NOT_FOUND (`no-source`).
   */
  /**
   * Сборка из папки с паками: диалог выбора папки, проект на папку и язык. Нет паков — NOT_FOUND
   * (`no-paks`); закрыли диалог — ABORTED.
   */
  'modpacks:addFolder': {
    input: z.strictObject({
      gameId: GameIdSchema,
      language: z.string().refine((code) => findLanguage(code) !== undefined, 'Unknown language'),
    }),
    output: ModpackSummarySchema,
  },
  /** Удалить проект сборки из ULTIMA (моды, MO2 и паки не трогаются). Занят — CONFLICT. */
  'modpacks:remove': {
    input: z.strictObject({ gameId: GameIdSchema, modpackId: z.uuid() }),
    output: Empty,
  },
  /** Другая папка того же проекта сборки (новая ревизия в новой папке): диалог выбора папки. */
  'modpacks:relocate': {
    input: z.strictObject({ gameId: GameIdSchema, modpackId: z.uuid() }),
    output: ModpackSummarySchema,
  },
  'modpacks:create': {
    input: z.strictObject({
      gameId: GameIdSchema,
      profile: z.string().min(1).max(260),
      language: z.string().refine((code) => findLanguage(code) !== undefined, 'Unknown language'),
    }),
    output: ModpackSummarySchema,
  },
  /**
   * Прочитать сборку: паки профиля (кэш по пакам), тексты игры, строки. Прогресс —
   * `op:progress` (фазы `paks`, `vanilla`, `collect`), отмена — `op:cancel`. Нужны
   * инструменты (TOOL_MISSING) и папка игры (GAME_PATH_MISSING); идёт скан — CONFLICT.
   */
  'modpacks:scan': {
    input: z.strictObject({ gameId: GameIdSchema, modpackId: z.uuid(), opId: OpId }),
    output: ModpackSummarySchema,
  },
  /**
   * Авто-перевод сборки в main движком из настроек «Перевод»: очередь анализатора, журнал
   * пачка за пачкой. Ход — `modpacks:progress`, отмена — `op:cancel` с `jobId`. Пока только
   * уровню «разработчик» (TIER_REQUIRED). Сборка не сканировалась — NOT_FOUND (`no-scan`), идёт
   * скан или перевод — CONFLICT (`busy`).
   */
  /** Моды сборки со строками и готовностью (экран сборки). Не сканировалась — NOT_FOUND. */
  'modpacks:mods': {
    input: z.strictObject({ gameId: GameIdSchema, modpackId: z.uuid() }),
    output: z.array(ModpackModSchema),
  },
  /** Строки сборки страницей: область (вся, категория, мод), фильтр, поиск. */
  'modpacks:rows': {
    input: z.strictObject({
      gameId: GameIdSchema,
      modpackId: z.uuid(),
      scope: ModpackScopeSchema,
      filter: ModpackFilterSchema,
      query: z.string().max(200),
      offset: z.number().int().nonnegative(),
      limit: z.number().int().min(1).max(500),
    }),
    output: ModpackRowsSchema,
  },
  /** Ревизии сборки: что изменилось между сканами (последние пять), новые первыми. */
  'modpacks:revisions': {
    input: z.strictObject({ gameId: GameIdSchema, modpackId: z.uuid() }),
    output: z.array(ModpackRevisionSchema),
  },
  /** Изменения строк ревизии страницей: область, вид (новые, изменённые, удалённые), поиск. */
  'modpacks:changes': {
    input: z.strictObject({
      gameId: GameIdSchema,
      modpackId: z.uuid(),
      revision: z.iso.datetime(),
      scope: ModpackScopeSchema,
      kind: z.union([ModpackChangeKindSchema, z.literal('all')]),
      query: z.string().max(200),
      offset: z.number().int().nonnegative(),
      limit: z.number().int().min(1).max(500),
    }),
    output: ModpackChangePageSchema,
  },
  /**
   * Решение по сверке: оставить перевод мода, вернуть в очередь, оставить черновик ИИ — для
   * строк по ключам или всей выборки; `unreview` (только с `batch`) — вернуть черновики, которые
   * оставило решение с этим `batch`. Во время скана — CONFLICT (`busy`).
   */
  'modpacks:decide': {
    input: z.strictObject({
      gameId: GameIdSchema,
      modpackId: z.uuid(),
      decision: ModpackDecisionSchema,
      target: ModpackTargetSchema,
    }),
    output: z.strictObject({
      changed: z.number().int().nonnegative(),
      /** Из них у `fix` — черновики на проверку (перевод мода, который, похоже, ещё верен). */
      drafts: z.number().int().nonnegative(),
      /** Метка записей этого решения (для `unreview`); `null` — ничего не изменилось. */
      batch: z.number().int().nonnegative().nullable(),
      project: ModpackSummarySchema,
    }),
  },
  /** Правка перевода строки сборки; пустая — строка снова в очереди. Во время скана — CONFLICT. */
  'modpacks:edit': {
    input: z.strictObject({
      gameId: GameIdSchema,
      modpackId: z.uuid(),
      key: z.string().min(1).max(200),
      text: z.string().max(20_000),
    }),
    output: z.strictObject({ row: ModpackRowSchema, project: ModpackSummarySchema }),
  },
  /** Имя пака и ревизия сборки; UUID не меняется. Во время скана или сборки — CONFLICT. */
  'modpacks:configure': {
    input: z.strictObject({
      gameId: GameIdSchema,
      modpackId: z.uuid(),
      settings: ModpackPackSettingsSchema,
    }),
    output: ModpackSummarySchema,
  },
  /**
   * Собрать пак перевода сборки: диалог сохранения (zip для MO2: пак и info.json), сборка с
   * проверкой, прогресс — `op:progress` (фазы `vanilla`, `write`, `pack`, `verify`, `save`).
   * Ничего не переведено — NO_STRINGS; во время скана — CONFLICT.
   */
  'modpacks:pack': {
    input: z.strictObject({ gameId: GameIdSchema, modpackId: z.uuid(), opId: OpId }),
    output: z.strictObject({ report: ModpackPackReportSchema, project: ModpackSummarySchema }),
  },
  /**
   * Собрать пак и поставить модом в экземпляр MO2: первой строкой `modlist.txt` профиля
   * (грузится последним), прежние переводы сборки выключаются, перед записью — бэкап. Фазы — как
   * у `modpacks:pack` и `mo2`. Запущен MO2 или игра — FILE_LOCKED (`mo2-running`,
   * `game-running`).
   */
  'modpacks:install': {
    input: z.strictObject({ gameId: GameIdSchema, modpackId: z.uuid(), opId: OpId }),
    output: z.strictObject({
      report: ModpackPackReportSchema,
      install: ModpackInstallSchema,
      project: ModpackSummarySchema,
    }),
  },
  /**
   * Просьбы к авторам модов сборки: у строк меню настроек нет хэндла в файле меню мода (BG3:
   * MCM). Письмо и число строк; сам файл — `modpacks:saveMenuFile`.
   */
  'modpacks:menuRequests': {
    input: z.strictObject({ gameId: GameIdSchema, modpackId: z.uuid() }),
    output: z.strictObject({ requests: z.array(MenuAuthorRequestSchema) }),
  },
  /** Сохранить исправленный файл меню мода `owner`: диалог сохранения. */
  'modpacks:saveMenuFile': {
    input: z.strictObject({
      gameId: GameIdSchema,
      modpackId: z.uuid(),
      owner: z.string().min(1).max(512),
    }),
    output: z.strictObject({ path: z.string() }),
  },
  /** Показать собранный или установленный в этом сеансе пак перевода сборки в проводнике. */
  'modpacks:revealOutput': {
    input: z.strictObject({ path: z.string().min(1).max(4096) }),
    output: Empty,
  },
  'modpacks:translate': {
    input: z.strictObject({
      gameId: GameIdSchema,
      modpackId: z.uuid(),
      jobId: OpId,
      engine: TranslationEngineIdSchema,
      model: z.string().min(1).max(200).optional(),
      provider: CloudProviderIdSchema.optional(),
      /** Что переводить: вся очередь, категория или мод. */
      scope: ModpackScopeSchema,
      /**
       * Строки меню без хэндла в файле меню мода (`MenuPlace.noHandle`) тоже. Нет — пропускаются:
       * с их переводом пак не виден в списке модов игры (выбор в панели авто-перевода).
       */
      noHandle: z.boolean().optional(),
      /**
       * Открыта вкладка «Нужен перевод»: из очереди `scope` — только строки вкладки или её
       * уточнения, найденные поиском. Нет — вся очередь `scope`. С `redo` и `repair` не нужна.
       */
      queue: ModpackQueueSchema.optional(),
      /**
       * «Перевести заново»: вместо очереди — черновики ИИ и неудачи этих строк (`scope` не
       * нужен). Новый перевод заменяет черновик, пока человек его не оставил и не поправил; не
       * вышло — строка остаётся как была.
       */
      redo: ModpackRedoSchema.optional(),
      /**
       * «Исправить с ИИ»: вместо очереди — строки с ошибкой «Проверки» и изменившимся оригиналом;
       * ИИ переводит их заново с опорой на прежний перевод. Итог — черновики на проверку; не
       * вышло — строка остаётся как была. Вместе с `redo` — VALIDATION.
       */
      repair: ModpackRedoSchema.optional(),
    }),
    output: z.strictObject({ result: TranslationResultSchema, project: ModpackSummarySchema }),
  },
  'modpacks:pause': {
    input: z.strictObject({ gameId: GameIdSchema, modpackId: z.uuid() }),
    output: Empty,
  },
  'modpacks:resume': {
    input: z.strictObject({ gameId: GameIdSchema, modpackId: z.uuid() }),
    output: Empty,
  },

  'projects:list': { input: GameInput, output: z.array(ProjectSummarySchema) },
  /** Пробный мод игры из комплекта программы (обучение). NOT_SUPPORTED — у игры его нет. */
  'projects:sample': { input: GameInput, output: z.strictObject({ path: z.string() }) },
  /**
   * Открыть мод: без `path` — системный диалог выбора файла. Проект с тем же исходником
   * не дублируется, а обновляется (`created: false`). ARCHIVE_AMBIGUOUS с `details.entries`
   * и `details.path` — в архиве несколько модов: повторить вызов с выбранным `entry`.
   */
  'projects:open': {
    input: z.strictObject({
      gameId: GameIdSchema,
      path: z.string().min(1).max(4096).optional(),
      entry: z.string().min(1).max(1024).optional(),
      opId: OpId,
    }),
    output: z.strictObject({ project: ProjectSummarySchema, created: z.boolean() }),
  },
  /**
   * Открыть проект в редакторе: запись и строки исходника. Мод перечитывается, только
   * если файл изменился (снимок по SHA-256); прогресс по opId.
   */
  'projects:load': {
    input: z.strictObject({ gameId: GameIdSchema, projectId: ProjectId, opId: OpId }),
    output: ProjectDocumentSchema,
  },
  /**
   * Сохранить правки редактора: полная замена переводов, пометок и меты. `revision` — та,
   * с которой редактор начал; если запись с тех пор менялась — REVISION_CONFLICT.
   */
  'projects:save': {
    input: z.strictObject({
      gameId: GameIdSchema,
      projectId: ProjectId,
      revision: z.number().int().positive(),
      changes: ProjectChangesSchema,
    }),
    output: z.strictObject({
      revision: z.number().int().positive(),
      updatedAt: z.iso.datetime(),
      project: ProjectSummarySchema,
    }),
  },
  /** Собрать перевод: диалог сохранения, сборка с проверкой, прогресс по opId. */
  'projects:pack': {
    input: z.strictObject({
      gameId: GameIdSchema,
      projectId: ProjectId,
      opId: OpId,
      /** Способ сборки, если у игры их несколько (`packModes`). */
      mode: PackModeSchema.nullable(),
    }),
    output: PackResultSchema,
  },
  /**
   * Экспорт строк в файл обмена игры (BG3 — XML Larian): диалог сохранения, запись
   * атомарно. Строки присылает редактор: так в файл попадают и несохранённые правки.
   */
  'projects:exportStrings': {
    input: z.strictObject({
      gameId: GameIdSchema,
      projectId: ProjectId,
      strings: z.array(SourceStringSchema).max(500_000),
    }),
    output: z.strictObject({ path: z.string() }),
  },
  /**
   * Просьбы к автору мода: у строк меню настроек нет хэндла в файле меню мода (BG3: MCM),
   * перевести их можно только заменой этого файла. Письмо и число строк по снимку проекта;
   * сам исправленный файл — `projects:saveMenuFile`.
   */
  'projects:menuRequests': {
    input: z.strictObject({ gameId: GameIdSchema, projectId: ProjectId }),
    output: z.strictObject({ requests: z.array(MenuAuthorRequestSchema) }),
  },
  /** Сохранить исправленный файл меню мода `owner` (с хэндлами): диалог сохранения. */
  'projects:saveMenuFile': {
    input: z.strictObject({
      gameId: GameIdSchema,
      projectId: ProjectId,
      owner: z.string().min(1).max(512),
    }),
    output: z.strictObject({ path: z.string() }),
  },
  /** Импорт строк из файла обмена: диалог открытия, разбор. Применяет редактор. */
  'projects:importStrings': {
    input: z.strictObject({ gameId: GameIdSchema, projectId: ProjectId }),
    output: z.strictObject({ fileName: z.string(), strings: z.array(SourceStringSchema) }),
  },
  /**
   * Собрать перевод с проверкой и установить в игру: у BG3 — пак в `Mods` и запись в порядке
   * загрузки сразу после оригинала, с бэкапом `modsettings.lsx`. Пока игра запущена —
   * FILE_LOCKED (`reason: game-running`): при выходе она перезаписывает порядок загрузки.
   */
  'projects:install': {
    input: z.strictObject({ gameId: GameIdSchema, projectId: ProjectId, opId: OpId }),
    output: InstallResultSchema,
  },
  /** Показать исходный файл мода в проводнике. Путь берётся из записи проекта. */
  'projects:revealSource': {
    input: z.strictObject({ gameId: GameIdSchema, projectId: ProjectId }),
    output: Empty,
  },
  /** Удалить проект и его кэш. Исходник мода и собранные переводы не трогаются. */
  'projects:delete': {
    input: z.strictObject({ gameId: GameIdSchema, projectId: ProjectId }),
    output: Empty,
  },
  /** Показать собранный в этом сеансе файл в проводнике. */
  'projects:revealOutput': {
    input: z.strictObject({ path: z.string().min(1).max(4096) }),
    output: Empty,
  },
  /**
   * Авто-перевод строк: строки присылает редактор, готовые — события `translation:units`,
   * прогресс — `translation:progress`. Отмена — `op:cancel` с `jobId`. Остановка из-за
   * сервиса — итог stopped с причиной, а не ошибка: переведённое уже у редактора.
   */
  'translation:start': {
    input: z.strictObject({
      jobId: OpId,
      gameId: GameIdSchema,
      engine: TranslationEngineIdSchema,
      /** Модель: имя в Ollama у `ollama`, имя модели сервиса у `cloud`. */
      model: z.string().min(1).max(200).optional(),
      /** Сервис облачной модели — у движка `cloud`. Ключ и адрес backend берёт сам. */
      provider: CloudProviderIdSchema.optional(),
      target: z.string().refine((code) => findLanguage(code) !== undefined, 'Unknown language'),
      units: z
        .array(TranslationUnitSchema)
        .min(1)
        .max(MAX_TRANSLATION_UNITS)
        .refine(
          (units) =>
            units.reduce((sum, unit) => sum + unit.text.length, 0) <= MAX_TRANSLATION_CHARS,
          'Too much text',
        ),
      /** Проект задачи: его строки приходят в `memory`, из других проектов память — backend. */
      projectId: ProjectId.optional(),
      /**
       * Уже переведённые строки проекта — память переводов: похожие предложения переводятся
       * так же. Нет — память только из этой задачи, других проектов и текстов игры.
       */
      memory: z
        .array(TranslationMemoryUnitSchema)
        .max(MAX_TRANSLATION_UNITS)
        .refine(
          (items) =>
            items.reduce((sum, item) => sum + item.text.length + item.translation.length, 0) <=
            2 * MAX_TRANSLATION_CHARS,
          'Too much text',
        )
        .optional(),
    }),
    output: TranslationResultSchema,
  },
  /** Пауза: новые пачки не уходят, начатые доходят до конца. */
  'translation:pause': { input: z.strictObject({ jobId: OpId }), output: Empty },
  'translation:resume': { input: z.strictObject({ jobId: OpId }), output: Empty },
  /** Локальный ИИ: Ollama (отвечает, установлена или нет), видеокарта, скачанные модели. */
  'ai:status': { input: Empty, output: AiStatusSchema },
  /** Запустить установленную Ollama; при выходе ULTIMA остановит только этот процесс. */
  'ai:start': { input: Empty, output: AiStatusSchema },
  /** Скачать официальный установщик (SHA-256 и подпись) и поставить Ollama в папку данных. */
  'ai:install': { input: z.strictObject({ opId: OpId }), output: AiStatusSchema },
  /** Скачать модель из каталога; прогресс — `op:progress`, отмена — `op:cancel`. */
  'ai:pull': {
    input: z.strictObject({
      opId: OpId,
      modelId: z.enum(LOCAL_MODELS.map((model) => model.id) as [string, ...string[]]),
    }),
    output: AiStatusSchema,
  },
  /** Словарь игры для языка: официальный (собран ли из файлов игры) и термины пользователя. */
  'dictionary:status': { input: DictionaryInput, output: DictionaryStatusSchema },
  /**
   * Собрать официальный словарь из файлов игры (только чтение папки игры); прогресс —
   * `op:progress`, отмена — `op:cancel`.
   */
  'dictionary:build': {
    input: DictionaryInput.extend({ opId: OpId }),
    output: DictionaryStatusSchema,
  },
  /** Поиск по словарю: сначала термины пользователя, затем официальные (до `limit`). */
  'dictionary:search': {
    input: DictionaryInput.extend({
      query: z.string().max(200),
      limit: z.number().int().min(1).max(500),
    }),
    output: z.strictObject({
      items: z.array(DictionaryEntrySchema),
      /** Сколько нашлось всего (список может быть обрезан до `limit`). */
      total: z.number().int().nonnegative(),
    }),
  },
  /** Добавить или изменить термин пользователя. */
  'dictionary:save': {
    input: DictionaryInput.extend({ term: UserTermInputSchema }),
    output: UserTermSchema,
  },
  'dictionary:delete': { input: DictionaryInput.extend({ id: z.uuid() }), output: Empty },
  /**
   * Сохранить словарь в файл, чтобы поделиться им (диалог сохранения): термины и официальные
   * названия, без текстов описаний игры.
   */
  'dictionary:export': {
    input: DictionaryInput,
    output: z.strictObject({
      path: z.string(),
      terms: z.number().int().nonnegative(),
      names: z.number().int().nonnegative(),
    }),
  },
  /** Импорт словаря из файла (диалог открытия); `status` — состояние после импорта. */
  'dictionary:import': {
    input: DictionaryInput,
    output: DictionaryImportResultSchema.extend({
      fileName: z.string(),
      status: DictionaryStatusSchema,
    }),
  },
  /** Термины строки (панель «Словарь» в редакторе). */
  'dictionary:match': {
    input: DictionaryInput.extend({ text: z.string().max(20_000) }),
    output: z.array(TermMatchSchema),
  },
  /** Удалить скачанную модель (любую из списка Ollama). */
  'ai:remove': {
    input: z.strictObject({ name: z.string().min(1).max(200) }),
    output: AiStatusSchema,
  },
  /**
   * Удалить Ollama, которую поставила ULTIMA (её штатным деинсталлятором), и по желанию все
   * скачанные модели. Чужая установка — NOT_FOUND.
   */
  'ai:uninstall': { input: z.strictObject({ models: z.boolean() }), output: AiStatusSchema },
  /** Облачные модели: есть ли ключ у каждого сервиса (сами ключи из main не выходят). */
  'cloud:status': { input: Empty, output: CloudStatusSchema },
  /** Сохранить ключ сервиса (зашифрованным) или удалить (`null`). */
  'cloud:setKey': {
    input: z.strictObject({ provider: CloudProviderIdSchema, key: CloudKeySchema.nullable() }),
    output: CloudStatusSchema,
  },
  /**
   * Модели сервиса (`GET /models` с ключом): заодно проверка ключа. Ключ не подошёл —
   * FORBIDDEN (`reason: auth`), нет связи — NETWORK.
   */
  'cloud:models': {
    input: z.strictObject({ provider: CloudProviderIdSchema }),
    output: z.strictObject({ models: z.array(z.string()) }),
  },
  /** Аккаунт: уровень (гость, участник, разработчик), пользователь Discord, последняя проверка. */
  'account:status': { input: Empty, output: AccountStatusSchema },
  /**
   * Вход через Discord: в приложении Discord, если оно запущено, иначе в системном браузере;
   * ждёт подтверждения до 5 минут. Отмена — `op:cancel` (ABORTED), отказ в Discord —
   * FORBIDDEN (`denied`), нет связи — NETWORK.
   */
  'account:login': { input: z.strictObject({ opId: OpId }), output: AccountStatusSchema },
  /** Вход ждёт подтверждения в приложении Discord — перейти на браузер в том же входе. */
  'account:useBrowser': { input: Empty, output: Empty },
  'account:logout': { input: Empty, output: AccountStatusSchema },
  /** Проверить вход и роли в Discord сейчас. */
  'account:refresh': { input: Empty, output: AccountStatusSchema },
  /** Обновления ULTIMA: состояние, проверка, скачивание (прогресс — `updates:changed`). */
  'updates:status': { input: Empty, output: UpdateStatusSchema },
  'updates:check': { input: Empty, output: UpdateStatusSchema },
  'updates:download': { input: Empty, output: UpdateStatusSchema },
  /** Установить скачанное обновление: ULTIMA закроется, установщик откроет её снова. */
  'updates:install': { input: Empty, output: Empty },
} as const satisfies Record<CommandChannel, CommandSpec>;

export const events = {
  'op:progress': OpProgress,
  'window:state': WindowState,
  'settings:changed': SettingsSchema,
  'translation:progress': TranslationProgressSchema,
  'translation:units': TranslationUnitsEventSchema,
  'account:changed': AccountStatusSchema,
  'updates:changed': UpdateStatusSchema,
  'modpacks:progress': ModpackJobEventSchema,
} as const satisfies Record<EventChannel, z.ZodType>;

export type Commands = typeof commands;
export type Events = typeof events;

/** Что frontend передаёт в вызов (поля со значением по умолчанию необязательны). */
export type CommandInput<C extends CommandChannel> = z.input<Commands[C]['input']>;
/** Что получает обработчик в backend после проверки схемой. */
export type ParsedCommandInput<C extends CommandChannel> = z.output<Commands[C]['input']>;
export type CommandOutput<C extends CommandChannel> = z.output<Commands[C]['output']>;
export type EventPayload<E extends EventChannel> = z.output<Events[E]>;
