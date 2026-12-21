// Контракт игрового модуля backend. Общий код (сервисы, IPC) работает с играми только
// через этот интерфейс и никогда не сравнивает id игры. Новая игра — новая папка
// `games/<id>/` и одна строка в `registry.ts`.
//
// Профиль перевода (разметка, промпт, проверки) добавится на этапе «Перевод» (docs/plan.md).
import type { ModpackPassport } from './shared/passport';
import type { GameDescriptor, PackMode, ToolStatus } from '@shared/games';
import type {
  InstallOrder,
  PackReport,
  Project,
  ProjectMeta,
  SourceStringKind,
} from '@shared/projects';
import type { ToolPackage } from '../services/tools/tool-manager';
import type { Mo2Instance } from './shared/mo2';
import type { OfficialDictionary } from '@shared/dictionary';
import type { MenuAuthorRequest, MenuPlace } from '@shared/mod-menu';
import type { ModpackScanSummary } from '@shared/modpacks';
import type { TaggedSpan } from '../translation/glossary';
import type { TranslationProfile } from '../translation/types';

/** Просьба к автору мода и исправленный файл меню (`MCM_blueprint.json` у BG3). */
export interface MenuAuthorFile extends MenuAuthorRequest {
  /** Содержимое исправленного файла меню. */
  file: string;
  /** Имя файла для диалога сохранения. */
  fileName: string;
}

/** Среда в системе (.NET): ставится в Windows, а не в папку приложения. */
export interface RuntimeRequirement {
  readonly id: string;
  check(): Promise<Pick<ToolStatus, 'state' | 'installedVersion'>>;
  /** Поставить среду (winget); нет — только вручную со страницы загрузки. */
  install?(options: { signal: AbortSignal }): Promise<void>;
}

/** Где в игре лежит компонент, или почему его туда не поставить. */
export type ComponentLocation =
  { ok: true; dir: string } | { ok: false; reason: 'loader-missing' | 'loader-unsupported' };

/**
 * Компонент, который ULTIMA ставит в папку игры (MSC: патчер MSCLoc API в папку модов
 * MSCLoader). Файл скачивает и проверяет менеджер инструментов; своя копия в игре узнаётся
 * по SHA-256. Перед заменой и удалением — бэкап, пока игра запущена — ничего не трогаем.
 */
export interface GameComponent {
  readonly id: string;
  /** Файл компонента (`archive: null`, `entry` — имя файла). */
  readonly package: ToolPackage;
  /** Имя файла в папке игры. */
  readonly fileName: string;
  /** Прежние выпуски по SHA-256 → версия: такую копию предлагается обновить. */
  readonly knownVersions: Readonly<Record<string, string>>;
  /** Файлы рядом, которые оставляли прежние версии ULTIMA: удаляются вместе с компонентом. */
  readonly leftovers: readonly string[];
  /** Процессы игры: пока игра запущена, файлы не трогаем. */
  readonly processes: readonly string[];
  locate(gamePath: string, dirs: { documents: string; home: string }): Promise<ComponentLocation>;
}

/** Строка исходника мода: ключ (BG3 — contentuid, MSC — id литерала) и текст. */
export interface SourceString {
  key: string;
  text: string;
  /** Оценка классификатора (MSC); нет — текст. */
  kind?: SourceStringKind;
  /** Строка меню настроек мода (BG3: MCM) и где она в меню; нет — текст мода. */
  menu?: MenuPlace;
}

/**
 * Прочитанный исходник мода. Лежит в кэше проекта (`ultima-cache\<GAME>\<id>\<sha256>\`), поэтому
 * проект открывается и собирается без повторной распаковки, а новая версия мода с тем же
 * именем файла не показывает старые строки (BG3-3).
 */
export interface SourceSnapshot {
  /** Сведения об оригинальном моде для подписи и значений по умолчанию. */
  mod: { name: string; author: string; description: string; version: string };
  strings: SourceString[];
  /** Данные игры для сборки (BG3: файлы локализации и meta.lsx оригинала). */
  data: unknown;
}

export interface PipelineContext {
  /** Пустая временная папка операции; её удаляет вызывающий. */
  tempDir: string;
  /** Путь к исполняемому файлу установленного инструмента. */
  resolveTool(toolId: string): Promise<string>;
  signal?: AbortSignal;
  progress(phase: string, done: number, total: number): void;
  /** Версия ULTIMA: пишется в собранный перевод (MSC). */
  appVersion?: string;
}

/** Обмен строками с внешними инструментами (BG3 — XML локализации Larian, как в 1.x). */
export interface StringExchange {
  readonly filter: { name: string; extensions: string[] };
  build(strings: readonly SourceString[]): string;
  parse(text: string): SourceString[];
}

export interface InstallContext extends PipelineContext {
  /** `%LOCALAPPDATA%`: там данные игры (BG3 — `Larian Studios\Baldur's Gate 3`). */
  localAppData: string;
  /** Папка бэкапов игры в данных приложения (`backups\<GAME>`). */
  backupsDir: string;
  /** Запущен ли процесс с одним из имён (`bg3.exe`): игра перезаписывает свои файлы при выходе. */
  isRunning(images: readonly string[]): Promise<boolean>;
  now(): Date;
  /** Проверенная папка игры; `null` — не указана. */
  gamePath: string | null;
  /** «Документы» и папка пользователя (MSCLoader может держать моды там). */
  userDirs: { documents: string; home: string };
}

/** Итог установки перевода в игру. */
export interface InstallOutcome {
  /** Куда лёг файл перевода (пак BG3, таблица MSC). */
  pakPath: string;
  /** Что стало с записью в порядке загрузки. */
  order: InstallOrder;
  /** Оригинальный мод, после которого стоит перевод. */
  originalName: string;
  /** Копия порядка загрузки до изменения; `null` — порядок не менялся. */
  backupPath: string | null;
}

/** Установка собранного перевода в игру (BG3: пак в `Mods` и запись в порядке загрузки). */
export interface ModInstaller {
  install(
    input: { zipPath: string; report: PackReport; snapshot: SourceSnapshot },
    context: InstallContext,
  ): Promise<InstallOutcome>;
}

export interface ModPipeline {
  /** Экспорт и импорт строк файлом; нет — у игры такого обмена нет. */
  readonly exchange?: StringExchange;
  /** Установка в игру одной кнопкой; нет — перевод ставят вручную или менеджером модов. */
  readonly installer?: ModInstaller;
  /** Расширения файла мода внутри архивов: `.pak` у BG3, `.dll` у MSC. */
  readonly modFileExtensions: readonly string[];
  /**
   * Снимок из кэша прочитан нынешней версией чтения; `false` — мод читается заново (новая
   * версия знает больше строк). Нет — любой снимок годится.
   */
  isCurrent?(snapshot: SourceSnapshot): boolean;
  /**
   * Просьбы к автору мода: строки меню настроек без хэндла (BG3: MCM) и исправленный файл
   * меню. Нет — у игры такого меню нет.
   */
  menuRequests?(input: {
    snapshot: SourceSnapshot;
    cacheDir: string;
    /** Язык перевода (`ru`): для письма. */
    language: string;
  }): Promise<MenuAuthorFile[]>;
  /** Читает файл мода. Всё, что понадобится при сборке, кладёт в `cacheDir` (пустая папка). */
  ingest(modFile: string, cacheDir: string, context: PipelineContext): Promise<SourceSnapshot>;
  /** Данные нового перевода по умолчанию: имя с суффиксом языка, автор, описание. */
  defaultMeta(snapshot: SourceSnapshot, language: string, uuid: string): ProjectMeta;
  /** Имя готового файла по умолчанию для диалога сохранения. */
  outputFileName(project: Project, mode: PackMode | null): string;
  readonly outputFilter: { name: string; extensions: string[] };
  /**
   * Сборка перевода: всё пишется во временную папку, результат проверяется (каждая строка
   * перечитывается из готового файла) и только потом атомарно кладётся в `outputPath`.
   */
  pack(
    input: {
      project: Project;
      snapshot: SourceSnapshot;
      cacheDir: string;
      outputPath: string;
      /** Способ сборки из `descriptor.packModes`; `null` — единственный. */
      mode: PackMode | null;
    },
    context: PipelineContext,
  ): Promise<PackReport>;
}

/**
 * Официальный словарь из файлов установленной игры (этап 7, вторая часть). Папка игры только
 * читается: нужные файлы распаковываются во временную папку операции.
 */
export interface OfficialDictionarySource {
  /** Языки перевода, для которых сборка проверена на настоящей игре. */
  readonly languages: readonly string[];
  /** Отпечаток файлов игры, из которых строится словарь: изменился — словарь устарел. */
  fingerprint(gamePath: string, language: string): Promise<string>;
  build(gamePath: string, language: string, context: PipelineContext): Promise<OfficialDictionary>;
  /** Слова внутри тегов игры и ключ тега: перевод такого слова берётся из того же тега. */
  taggedSpans(text: string): TaggedSpan[];
}

/** Пак мода в сборке. Размер и время изменения — по ним кэш скана узнаёт, что пак тот же. */
export interface ModpackPak {
  path: string;
  size: number;
  mtimeMs: number;
}

/** Включённый мод сборки с паками. Больший приоритет перекрывает меньший. */
export interface ModpackMod {
  name: string;
  priority: number;
  /** Разделитель MO2, под которым мод стоит в списке (категория автора сборки). */
  category: string | null;
  paks: ModpackPak[];
  /** Имя мода — из meta.lsx его пака, когда оно есть (сборка из папки с паками). */
  nameFromMeta?: boolean;
}

/** Профиль сборки: что включено и в каком порядке игра загружает модули. */
export interface ModpackProfile {
  name: string;
  dir: string;
  /** Включённые моды без разделителей, с паками и без. */
  enabledMods: number;
  /** Включённые моды с паками по возрастанию приоритета. */
  mods: ModpackMod[];
  /** Порядок загрузки модулей; первый — сама игра. */
  loadOrder: { uuid: string; folder: string; name: string }[];
}

/** Экземпляр менеджера модов, из которого берётся сборка (Mod Organizer 2). */
export type ModpackInstance = Mo2Instance;

/**
 * Строка сборки: английский текст, который действует в игре (последний загруженный мод
 * перекрывает предыдущие), и что о ней известно для перевода и сверки.
 */
export interface ModpackUnit {
  /** contentuid. */
  key: string;
  text: string;
  /** Хэш английского текста: перевод относится к нему, изменился текст — перевод устарел. */
  hash: string;
  version: string;
  /** Моды (индексы в `ModpackScan.mods`), где встречается строка; последний — действующий. */
  mods: number[];
  /** Строка перекрывает текст самой игры (тот же contentuid, другой текст). */
  vanilla: boolean;
  /** Перевод на язык проекта, который уже есть в модах сборки (последний загруженный). */
  native: { text: string; version: string; mod: number } | null;
  /** Перевод самой игры для того же английского текста (под другим contentuid). */
  official: string | null;
  /** Строка меню настроек мода (BG3: MCM) и где она в меню; нет — текст мода. */
  menu?: MenuPlace;
}

export interface ModpackScan {
  /** Моды со строками; `ModpackUnit.mods` — индексы в этом списке. */
  mods: {
    name: string;
    category: string | null;
    /** Отпечаток паков мода (имя, размер, время изменения): изменился — мод обновили. */
    fingerprint: string;
  }[];
  units: ModpackUnit[];
  summary: Omit<ModpackScanSummary, 'scannedAt' | 'changes' | 'continued' | 'transferred'>;
  /** Данные игры для сборки перевода (BG3: файлы для зеркал и пути всех паков). */
  data: unknown;
  /** Паспорта переводов сборки на язык проекта, найденные в модах (не хранятся в скане). */
  passports: { mod: string; passport: ModpackPassport }[];
}

export interface ModpackScanInput {
  profile: ModpackProfile;
  /** Проверенная папка игры: тексты самой игры. */
  gamePath: string;
  language: string;
  /** Свой перевод в сборке не читается как мод. */
  own: { uuid: string; folder: string };
  /** Кэш игры (`ultima-cache\<GAME>`): прочитанные паки и тексты игры между сканами. */
  cacheDir: string;
}

/** Пак перевода сборки: что в нём и как называется. */
export interface ModpackPackInput {
  scan: { units: readonly ModpackUnit[]; data: unknown };
  /**
   * Перевод записи файла локализации: по contentuid и английскому тексту записи. `null` — нашего
   * перевода нет (игра решит сама: текст игры или английский).
   */
  resolve(key: string, text: string): string | null;
  pack: {
    name: string;
    folder: string;
    uuid: string;
    author: string;
    description: string;
    build: number;
    /** Ревизия сборки: Version64 = `1.0.<ревизия>.<сборка>`; `null` — 0. */
    revision: number | null;
  };
  /** Паспорт перевода: кладётся в пак, по нему перевод продолжается на другой сборке. */
  passport: ModpackPassport;
  /** Проверенная папка игры: тексты самой игры для записей, совпадающих с игрой. */
  gamePath: string;
  language: string;
  cacheDir: string;
  /** Куда положить готовый архив (zip: пак и info.json). */
  outputPath: string;
}

export interface ModpackPackReport {
  outputPath: string;
  pakName: string;
  version: string;
  files: number;
  entries: number;
  /** Записей с нашим переводом, с переводом игры, с переводом модов и оставшихся английскими. */
  translated: number;
  fromGame: number;
  native: number;
  english: number;
  /** Файлов перевода из модов, которые наш пак перекрывает (тот же путь). */
  overridden: number;
  sanitized: number;
  /**
   * Файлов меню модов (BG3: `MCM_blueprint.json`), которые пришлось положить в пак ради строк
   * без хэндла: с ними игра пак в списке модов не показывает.
   */
  menuFiles: number;
}

/** Установка пака перевода сборки в экземпляр MO2. */
export interface ModpackInstallInput {
  instance: ModpackInstance;
  profile: string;
  /** Архив, собранный `pack`, и имя пака в нём. */
  zipPath: string;
  pakName: string;
  /** Имя мода в MO2 (папка в `mods`). */
  mod: string;
  version: string;
  /** Моды прежнего перевода сборки (`ModpackScanSummary.previous`): выключаются в профиле. */
  previous: readonly string[];
}

export interface ModpackInstallContext extends PipelineContext {
  /** Папка бэкапов установок этого проекта. */
  backupsDir: string;
  isRunning(images: readonly string[]): Promise<boolean>;
  now(): Date;
}

export interface ModpackInstallReport {
  mod: string;
  modDir: string;
  pakPath: string;
  /** Строка мода в `modlist.txt`: добавлена, перенесена наверх или уже была там. */
  order: 'added' | 'moved' | 'unchanged';
  /** Выключенные прежние переводы. */
  disabled: string[];
  backupPath: string;
}

/** Сборки модов в Mod Organizer 2 (BG3). Папки MO2 пишутся только установкой перевода. */
export type { ModpackPassport, PassportEntry } from './shared/passport';

export interface ModpackSource {
  /** Как игру называет плагин MO2: `gameName` в `ModOrganizer.ini`. */
  readonly mo2GameNames: readonly string[];
  /** Экземпляр в папке; нет `ModOrganizer.ini` — NOT_FOUND (`reason: not-mo2`). */
  readInstance(dir: string): Promise<ModpackInstance>;
  readProfile(instance: ModpackInstance, profile: string): Promise<ModpackProfile>;
  /**
   * Сборка из папки с паками (распакованные моды, папка `Mods` игры под Vortex). Нет папки —
   * NOT_FOUND (`no-folder`), нет паков — NOT_FOUND (`no-paks`).
   */
  readFolder(dir: string): Promise<ModpackProfile>;
  /** Прочитать текст всех паков профиля; прогресс — фазы `paks`, `vanilla`, `collect`. */
  scan(input: ModpackScanInput, context: PipelineContext): Promise<ModpackScan>;
  /** Имя и папка пака перевода сборки по умолчанию. */
  defaultPack(name: string, language: string, uuid: string): { name: string; folder: string };
  /** Папка пака под имя, которое выбрал человек. */
  folderOf(name: string, uuid: string): string;
  /** Собрать один пак перевода сборки с проверкой; фазы `vanilla`, `write`, `pack`, `verify`, `save`. */
  pack(input: ModpackPackInput, context: PipelineContext): Promise<ModpackPackReport>;
  /**
   * Просьбы к авторам модов сборки: строки меню настроек без хэндла и исправленные файлы меню
   * (по данным скана). Нет — у игры такого меню нет.
   */
  menuRequests?(input: {
    data: unknown;
    /** Моды скана: имя мода — по индексу. */
    mods: readonly { name: string }[];
    language: string;
  }): MenuAuthorFile[];
  /** Запущен MO2 или игра — FILE_LOCKED (`mo2-running`, `game-running`): до сборки пака. */
  assertCanInstall(isRunning: (images: readonly string[]) => Promise<boolean>): Promise<void>;
  /** Поставить собранный пак модом в MO2: последним в списке профиля, с бэкапом. */
  install(
    input: ModpackInstallInput,
    context: ModpackInstallContext,
  ): Promise<ModpackInstallReport>;
}

export interface GameModule {
  /** То, что видит frontend (`games:list`). */
  readonly descriptor: GameDescriptor;
  /** Папка игры в данных приложения, как в 1.x: `workspace\BG3`, `Tools\MSC`. */
  readonly folder: string;
  /** Инструменты, которые ULTIMA скачивает сама (по манифесту с SHA-256). */
  readonly packages: readonly ToolPackage[];
  readonly runtimes: readonly RuntimeRequirement[];
  /** Что ULTIMA ставит в папку игры; описание для frontend — в `descriptor.components`. */
  readonly components: readonly GameComponent[];
  /** Похожа ли папка на установленную игру. */
  validateGamePath(path: string): Promise<boolean>;
  /** Чтение и сборка модов. Нет — открытие модов этой игры пока не поддерживается. */
  readonly pipeline?: ModPipeline;
  /** Профиль авто-перевода: язык исходника и разметка. Нет — авто-перевода у игры нет. */
  readonly translation?: TranslationProfile;
  /** Официальный словарь игры; нет — только термины пользователя. */
  readonly dictionary?: OfficialDictionarySource;
  /** Перевод сборок (`features.modpacks`); нет — у игры его нет. */
  readonly modpacks?: ModpackSource;
  /** Пробный мод для обучения (`features.sampleMod`): путь внутри `resources/samples`. */
  readonly sampleMod?: string;
}
