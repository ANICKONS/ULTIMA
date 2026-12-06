# Ревью бэкенда ULTIMA (Electron main, CommonJS)

Объект: `C:\VS Projects\DIQ - RU PROJECT\ULTIMA`, HEAD `f47cb00` (NEW VERSION: 1.2.3). Просмотрены весь `Backend/`, `scripts/`, `package.json` (секция `build`), `.github/workflows/`, `vite.config.js`, `build/installer.nsh`. Репозиторий не изменялся.

Что проверено запуском (в старом клоне `external/ULTIMA`, код совпадает с HEAD, все эксперименты во временных папках `%TEMP%`):
- `npm test` проходит полностью (код выхода 0, интеграционные тесты с Divine тоже).
- Путь из renderer в `id` проекта и `gameId` словаря выводит запись и удаление за пределы папок данных (подробно в разделе 2.1).
- `findModFiles` выбирает `meta.lsx` перевода, а не оригинала (раздел 2.3).
- `tools/BG3/Divine` побайтно совпадает с `Packed/Tools/` из `ExportTool-v1.20.4.zip` Norbyte/lslib (49 файлов, 10 030 645 байт, хэш `LSLib.dll` одинаковый). SHA-256 архива совпадает с полем `digest` в GitHub API.
- Тег и тело релизов v1.2.0 … v1.2.3 получены через GitHub API, `latest.yml` скачан (раздел 2.7).

Пометка «не проверено» стоит там, где вывод сделан только по коду.

---

## 1. Карта бэкенда

### 1.1 Модули

| Область | Файлы | Ответственность |
|---|---|---|
| Оболочка | `main.js` (177 строк), `preload.js`, `ipcChannels.js`, `handlers/*.js` (14 файлов) | Окно, порядок инициализации, мост `window.electronAPI`, регистрация IPC |
| Реестр игр | `games/index.js` (модули), `games/gameRegistry.js` (id, папка) | Два реестра, плюс третий во фронтенде (`Frontend/Games/registry.js`), синхронизируются вручную |
| BG3 | `games/bg3/index.js`, `projectModule.js`, `handlers/{modHandlers,xmlHandlers,archiveUtils}.js`, `manager/bg3Manager.js` (синглтон), `manager/bg3_utils/*`, `manager/xmlManager.js`, `modpack/*` (11 файлов) | Распаковка/упаковка `.pak` через Divine, meta.lsx, XML-импорт/экспорт, «Перевод сборок» (пока только CLI `scripts/modpack-cli.js`) |
| MSC | `games/mysummercar/index.js`, `mscManager.js`, `packManager.js`, `gameIntegration.js`, `toolConfig.js`, `dll_utils/*` (10 файлов) | Извлечение/внедрение строк через скачиваемый `MscLocTool.exe`, патчер `MSCLocAPI.dll`, интеграция с папкой игры |
| Перевод | `manager/aiManager.js` + `ai_utils/*`, `smartManager.js` + `smart_utils/*`, `proxyManager.js`, `ollamaManager.js` + `ollama_utils/*`, `stringClassifier/*` | Локальный ИИ (Ollama), «Smart» (Google Translate через прокси), разметка LSTag, классификатор технических строк (используется только MSC) |
| Данные | `projectManager.js` + `project_utils/*`, `dictionaryManager.js`, `onboardingHandlers.js` (своё хранилище), `firstRunManager.js` | JSON-проекты в `<userData>/workspace/<GAME>/<id>.json`, словари по играм, onboarding |
| Платформа | `updateManager.js` (electron-updater), `dotnetManager.js`, `auth/*` (Discord PKCE + Supabase) | Обновления, проверка/установка .NET 8, авторизация и уровни доступа |

### 1.2 Фактический контракт игрового модуля

Явного описания и проверки контракта нет. По коду (`games/bg3/index.js`, `games/mysummercar/index.js`) модуль экспортирует:

- обязательно: `id`, `initialize(userDataPath, appPath)`, `registerHandlers({ mainWindow, app })`;
- проектный конвейер: `ingest(filePath, ext)`, `loadProject(record)`, `deleteProjectArtifacts(record)`, `pack(input, ctx)`, `getWorkspaceFolder()`;
- необязательно: `checkDependencies()`, `installDependencies(onProgress, toolId)` (есть только у MSC);
- необязательно, интеграция с игрой: `getGameIntegration`, `detectGamePath`, `setGamePath`, `clearGamePath`, `installPatcherToGame`, `uninstallPatcherFromGame` (только MSC).

Роутеры, которые дёргают контракт: `handlers/{projectHandlers,ingestHandlers,repackHandlers,dependencyHandlers,gameIntegrationHandlers}.js`. Они проверяют наличие метода через `?.` и возвращают «не поддерживается».

### 1.3 IPC

79 констант в `ipcChannels.js`. По доменам: окно 6, mod/BG3 7 (4 из них мёртвые), ingest 2, зависимости 3, интеграция с игрой 7, перевод 3, проекты 4, XML 3, auth 5, словарь 8, настройки 6, onboarding 2, .NET 3, updater 6, Ollama 14.

Регистрация: `handlers/index.js:47-69`. Сначала окно, затем `game.registerHandlers()` для каждой игры (BG3 регистрирует `TRANSLATE_*` и `XML_*`, MSC ничего), затем общие роутеры. Обёртка `wrapHandler` (`handlers/handlerUtils.js:1-12`) превращает исключение в `{ success:false, error: message }`.

### 1.4 Что уже сделано хорошо (стоит сохранить)

- `ModpackService` (`games/bg3/modpack/modpackService.js:45-54`) получает зависимости через конструктор (`dataRoot`, `divine`), не зависит от Electron и не держит глобального состояния. Это образец для остальных менеджеров.
- `repackHandlers.js:33-49` передаёт игре `ctx` с `promptOutputPath`/`onProgress`, игра не знает про диалоги. Тот же приём подходит для всех роутеров.
- Внешние инструменты запускаются через `execFile` без shell (`divineCliUtils.js:18`, `mscToolCli.js:63,78`), аргументы не склеиваются в строку.
- `contextIsolation: true`, `nodeIntegration: false` (`main.js:88-92`). Токены Discord хранятся через `safeStorage` (`auth/authStore.js:39-47`).

---

## 2. Находки

Формат: **ID. [серьёзность] файл:строки.** Что не так. → Исправление.

### 2.1 Безопасность и граница IPC

**S1. [высокая] `manager/project_utils/fileIO.js:9-11`, `project_utils/normalizer.js:55`, `handlers/projectHandlers.js:10-42`.** `id` проекта приходит из renderer и без проверки становится частью пути: ``path.join(dir, `${projectId}.json`)``. Проверено: `saveProject(ud, { id: '..\\..\\..\\ESCAPED', … })` создал `ESCAPED.json` вне `userData`, `deleteProjectRecord(ud, тот же id)` его удалил. Через `PROJECT_SAVE`/`PROJECT_DELETE` renderer может писать и удалять любой `*.json`, до которого дотянется относительный путь.
→ В main принимать только UUID (`/^[0-9a-f-]{36}$/i`), генерировать `id` на стороне main, а для всех путей использовать общий `resolveInside(root, segment)`, который бросает ошибку, если результат вне `root`.

**S2. [высокая] `games/bg3/projectModule.js:158-161`, `bg3_utils/workspaceUtils.js:16-32`, `bg3Manager.js:135-146`.** `workspaceDirName` из записи проекта (тоже приходит из renderer через `PROJECT_SAVE`) передаётся как `exactWorkspaceDir` «без санитизации» и склеивается с `workspaceDir`. Дальше `ensureWorkspaceDirectory` удаляет путь через `fs.rmSync(..., { recursive:true, force:true })`, если там лежит файл, а Divine распаковывает мод туда же. Итого: удаление произвольного файла и запись в произвольную папку при открытии проекта (по коду, не запускалось).
→ Хранить в записи только санитизированный тег, проверять `resolveInside(workspaceDir, tag)`, `rmSync` из `ensureWorkspaceDirectory` убрать (лучше бросить ошибку).

**S3. [средняя] `handlers/dictionaryHandlers.js:8-11`, `manager/dictionaryManager.js:47-49,83-90`.** `DICT_SET_GAME` не проверяет `gameId`, имя файла строится как `glossary_${gameId}_user.json`. Проверено: `setActiveGame('../../../DICT')` + `addEntry` записали `DICT_user.json` за пределами папки `glossary`. Кроме того, кэш `_games` растёт на любой строке.
→ `isValidGameId(gameId)` в обработчике (как уже сделано в `onboardingHandlers.js:51`), имя файла брать из реестра игр.

**S4. [средняя] `main.js:83-108`, `handlers/index.js:28-44`.** У главного окна нет `setWindowOpenHandler` и обработчика `will-navigate`. Если окно когда-либо перейдёт на внешнюю страницу, эта страница получит весь `window.electronAPI` (запись проектов, установка инструментов, запуск загрузок). `WIN_OPEN_EXTERNAL` открывает `BrowserWindow` для любой строки из renderer без проверки схемы и хоста (можно открыть `file:///…`), у дочернего окна тоже нет запрета `window.open`. CSP в `index.html` нет, предупреждения Electron отключены во всех сборках (`main.js:20`).
→ `mainWindow.webContents.on('will-navigate', e => e.preventDefault())` для всего, кроме своего origin; `setWindowOpenHandler(() => ({ action: 'deny' }))`; `WIN_OPEN_EXTERNAL` заменить на `shell.openExternal(url)` с allowlist `https:` + хосты из `Frontend/Config/media.config.js`. Добавить CSP-мету, `ELECTRON_DISABLE_SECURITY_WARNINGS` ставить только при `VITE_DEV_SERVER_URL`. `sandbox: true` задать явно: сейчас он включён только по умолчанию Electron ≥ 20 (preload собирается vite в один файл, поэтому sandbox ему не мешает).

**S5. [средняя] Нет валидации аргументов почти во всех обработчиках.** Примеры: `ingestHandlers.js:28` доверяет `ext` из renderer вместо `path.extname(filePath)`; `repackHandlers.js:21` разбирает `payload` без проверки типов; `onboardingHandlers.js:48-57` сохраняет любые ключи патча; `gameIntegrationHandlers.js:22-28` принимает любую папку с `mysummercar.exe` и потом пишет туда DLL.
→ Один слой регистрации с маленькими схемами (см. раздел 3.3): тип и формат каждого аргумента проверяются до вызова игрового модуля.

**S6. [средняя, зависит от настроек Supabase, не проверено] `auth/supabaseClient.js:39-64`, `auth/authManager.js:105-117`.** Клиент с publishable-ключом сам выбирает `discord_id` в `POST /users` и `PATCH /users?discord_id=eq.…`. Сервер не получает доказательства, что запрос шлёт владелец этого Discord-аккаунта. Безопасность целиком держится на RLS-политиках Supabase. `supabaseClient.js:35,46` пишет в консоль тела ответов (discord_id, имена).
→ Проверить RLS (запрет anon UPDATE/INSERT чужих строк). Правильнее перенести upsert в Supabase Edge Function, которая сама проверяет Discord access token. Логи тел убрать.

**S7. [низкая] `auth/authStore.js:16-36`, `authManager.js:40-52`.** Если `safeStorage` не расшифровал файл, принимается открытый JSON и перешифровывается. Значит, можно положить свой `auth-cache.json` с ролью разработчика; без сети `refreshSession` уходит в офлайн-таймер и держит уровень до 24 часов (`auth/constants.js:9`). Проверка уровня в Electron-клиенте обходится в любом случае, поэтому серьёзность низкая.
→ Принимать открытый JSON только как одноразовую миграцию со старого формата (метка версии), роли не восстанавливать из кэша без подтверждения сервером.

**S8. [низкая] `auth/authManager.js:7-17,31,86`.** Конфигурация Discord/Supabase зашита в код (это публичные идентификаторы, не секреты), а сообщение об ошибке и `Backend/config/auth.config.example.json` всё ещё ссылаются на `auth.config.json`, которого код не читает. `proRoleId` из примера не используется.
→ Убрать пример и устаревшее сообщение, либо вынести идентификаторы в один модуль `auth/config.js`.

### 2.2 Границы модулей и контракт игр

**M1. [высокая] `games/bg3/handlers/modHandlers.js:9-47`, `bg3Manager.js:201-233`.** Каналы `TRANSLATE_STRINGS`/`TRANSLATE_ABORT` общие для всех игр (MSC тоже переводит через них), но регистрируются BG3-модулем и вызывают `bg3Manager.translateBatch`. В `translateBatch` нет ничего про BG3: это выбор движка smart/local и перевод ошибок 429/Ollama. Если убрать или переписать BG3-модуль, перевод в MSC перестанет работать.
→ Перенести в `services/translation/translationService.js` + `handlers/translationHandlers.js`, передавать `gameId` в запросе, чтобы сервис брал профиль разметки и промпт игры (M2).

**M2. [средняя] `manager/aiManager.js:15,202`, `ai_utils/prompt.js:25-31`, `ai_utils/translationPipeline.js:41-60,309-316`, `smart_utils/constantsSmart.js:4-8`, `smart_utils/markupParserSmart.js:10-29`.** «Общие» переводчики содержат BG3-специфику: системный промпт «Ты — переводчик Baldur's Gate 3 (D&D 5e)» применяется и к строкам MSC; конвейер защищает только `<LSTag>`, а у MSC другая разметка (Unity rich text, `{0}`); разделитель `__BG3_TRANSLATOR_SEGMENT_…`. Словарь подставляется по «активной игре» (M5), а не по игре запроса.
→ Ввести в контракт игры `translationProfile: { promptPreamble, markup: 'lstag' | 'unity-rich', fewShot }`, а пайплайн разметки сделать стратегией. BG3-реализацию (`LSTag`) перенести в `games/bg3/translation/`.

**M3. [средняя] `manager/dotnetManager.js`, `handlers/dotnetHandlers.js`, `ipcChannels.js:86-89`, `firstRunManager.js:27`.** .NET нужен только Divine (BG3; `MscLocTool.exe` self-contained), но проверка и установка живут в общих менеджерах, отдельных каналах и общем onboarding (`dotnetInstallLater`), мимо уже существующего контракта зависимостей `DEPS_*`. Фронтенд канал `DOTNET_CHECK` не вызывает вообще (`Frontend/API/dotnet.js:11` экспортирует `check`, вызовов нет), а `DotNetInstallModal` ни разу не открывается (нет `setDotnetInstallModalOpen(true)`). Отсутствие .NET обнаруживается только постфактум, по тексту ошибки (E1).
→ .NET становится «runtime-зависимостью» BG3 в `checkDependencies()` (раздел 4). Каналы `DOTNET_*` удалить после переноса.

**M4. [средняя] `games/index.js:10-13`, `games/gameRegistry.js:8-11`, `Frontend/Games/registry.js`.** Три реестра игр синхронизируются руками. Контракт нигде не проверяется: опечатка в имени метода тихо превращается в «не поддерживается». `main.js:132-134` передаёт всем играм `app.getAppPath()`, нужный только BG3 для хака с `app.asar.unpacked` (`bg3Manager.js:77-82`).
→ Модуль игры экспортирует `meta = { id, folder, name }`, `gameRegistry` строится из модулей. При старте `assertGameModule(module)` проверяет типы обязательных методов. `initialize(ctx)` получает объект `{ paths, tools, log }` вместо позиционных аргументов.

**M5. [средняя] `manager/dictionaryManager.js:28,83-94`.** Активная игра словаря — скрытое глобальное состояние, его переключает renderer (`DICT_SET_GAME`). `aiManager.translateBatchWithRetry` (`aiManager.js:381-383`) и `smartManager.translateBatchWithRetry` (`smartManager.js:127`) берут словарь «текущей игры», а не игры запроса. Переключил игру во время долгого перевода, и глоссарий сменился посреди пакета.
→ Все методы словаря принимают `gameId` явно, `setActiveGame` удалить.

**M6. [низкая] `manager/smartManager.js:13-119`, `handlers/translatorHandlers.js:11-22`.** `smartManager` одновременно хранит общие настройки приложения (`general`), метод Google, прокси и словарный флаг. Обработчик раскладывает патч по менеджерам угадыванием по полям.
→ Разделить `settingsService` (персистентность всех настроек) и движки перевода.

**M7. [низкая] `games/bg3/modpack/*`.** Модуль «Перевод сборок» подключён только к CLI (`scripts/modpack-cli.js`), в контракт игры и IPC не входит. Путь к Divine в CLI вычисляется третьим способом (`modpack-cli.js:62`, см. раздел 4).
→ При подключении к UI регистрировать через `bg3.registerHandlers` и получать `divine` из менеджера инструментов, а не из пути к репозиторию.

### 2.3 Состояние, синглтоны и корректность BG3

**B1. [средняя] `bg3Manager.js:53-66,178-198,235-236`, `games/bg3/index.js:35-37`.** Всё состояние открытого мода лежит в одном `cachedData`: `pack()` упаковывает то, что было загружено последним, без проверки, к какому проекту это относится. `getWorkspaceFolder()` тоже читает этот слот. `clearCachedDataForWorkspace(workspaceRoot)` вызывается с корнем (`projectModule.js:189`), а все рабочие папки лежат под корнем, поэтому проверка `startsWith` всегда истинна: удаление любого проекта сбрасывает состояние открытого. После этого упаковка падает с «No XML structure loaded.» (по коду).
→ Сессии по ключу: `ingest/loadProject` возвращают `sessionId`, `pack(input)` получает его в `input`; `Map<sessionId, Bg3Session>` с очисткой при закрытии проекта. Удаление проекта сбрасывает только его сессию.

**B2. [средняя] `bg3_utils/fileSystemUtils.js:53-55`, `bg3_utils/metaInfoUtils.js:181-198`, `bg3Manager.js:283-307`.** Повторное открытие того же мода выбирает `meta.lsx` перевода. Цепочка: `buildTranslationMetaLsx` переносит `Mods/<Orig>` в `Mods/<Orig>_RU` прямо в рабочей папке и пишет туда новый `meta.lsx`; повторный `loadProject`/`ingest` распаковывает пак в ту же папку без очистки (`workspaceUtils.js:18-22` возвращает существующую папку); `findModFiles` берёт последний найденный `meta.lsx`, а `_RU` идёт после оригинала. Проверено на временной папке: выбран `Mods\HomebrewSpells_RU\meta.lsx`. Последствия: `modInfo` берётся из перевода, `alreadyRenamed` = true, зависимость добавляется на сам перевод (`bg3Manager.js:243,278`). Если `createPackage` упал, `_pak_staging` остаётся в рабочей папке (удаление на строке 307 не в `finally`) и тоже попадает в поиск.
→ Распаковывать каждый раз в чистую папку (или очищать её перед `extractPackage`); `meta.lsx` перевода строить в temp, а не в рабочей папке; `findModFiles` брать `meta.lsx` по пути из листинга пака (`Mods/<Folder>/meta.lsx` оригинала) и пропускать `_pak_staging`; удаление staging перенести в `finally`.

**B3. [низкая] `bg3_utils/metaInfoUtils.js:160-161`.** `uuid` и `version` подставляются в XML без `escapeXmlAttr`, при том что `uuid` может прийти из `updatedData` renderer.
→ Экранировать все атрибуты, `uuid` проверять по `UUID_RE` (уже есть в `modpack/metaLsx.js:8`).

**B4. [средняя, не проверено запуском] `games/bg3/manager/xmlManager.js:8-13`, `package.json:104-107`.** В упакованной сборке папка XML — `dirname(exe)/xml`, а установка `perMachine: true` кладёт приложение в Program Files. Обычный пользователь туда писать не может, `ensureXmlDir` получит EPERM при экспорте, импорте и «открыть папку XML».
→ `<userData>/xml` (или `Documents/ULTIMA/xml`) во всех сборках, с одноразовой миграцией старой папки.

**B5. [низкая] `bg3Manager.js:55-57`.** Значения по умолчанию в конструкторе (`__dirname/../workspace`, `__dirname/../tools/BG3/Divine`) верны только потому, что vite собирает main в `dist-electron/main.js`. Из исходников или тестов это другие, несуществующие пути. Реальные пути задаёт только `initialize`.
→ Не создавать `DivineCliUtils` в конструкторе. Путь к инструменту получать из менеджера инструментов (раздел 4).

### 2.4 Загрузка инструментов и целостность

Как сейчас работает загрузка для MSC:
1. Версии. `MscLocTool` закреплён в `games/mysummercar/toolConfig.js:31-39` (1.1.0, URL на тег `msc-tools-v1.1.0`). Для патчера закреплён минимум 1.1.1 (`toolConfig.js:43-51`), а актуальная версия каждый раз ищется в GitHub API: максимальный semver среди тегов `MSCLoc-API-v*` с ассетом `MSCLocAPI.dll`, кэш 15 минут, при ошибке используется закреплённая (`dll_utils/patcherRelease.js:88-146`).
2. Хранение. `<userData>/Tools/MSC/` (`mysummercar/index.js:31`): `MscLocTool.exe`, `MscLocTool.version`, `MSCLocAPI.dll`, `MSCLocAPI.version`, `integration.json` (путь к игре). Патчер дополнительно копируется в `<игра>/Mods/MSCLocAPI.dll` с файлом версии рядом, таблицы перевода пишутся в `<игра>/Mods/Config/MSCLocAPI/<modId>.json` (`gameIntegration.js:87-96,176-188`).
3. Запуск. Фронтенд вызывает `DEPS_CHECK` при входе в игру, `MOD_INGEST` сам вызывает `checkDependencies()` и блокирует импорт, если нет `MscLocTool` (`ingestHandlers.js:34-41`). `DEPS_INSTALL(gameId, toolId)` → `installDependencies` → `downloadToolById` → `fetchTo` (`mscToolDownloader.js:13-66`): https, до 5 редиректов, прогресс, `.part`, удаление старого файла, переименование, запись файла версии.
4. Обновления. Версия сравнивается с текстом в файле `.version`, который пишет сам загрузчик. Устаревший `MscLocTool` не блокирует работу. Патчер в игре обновляется через `GAME_INSTALL_PATCHER`.
5. Целостность. Нет ни хэша, ни подписи, ни сверки длины.
6. Выпуск. `scripts/release-tool.js` синхронизирует исходники в клон `ULTIMA_TOOLS`, пушит тег, CI собирает ассет как prerelease, скрипт поднимает версию в `toolConfig.js`.

**T1. [высокая] `dll_utils/mscToolDownloader.js:13-85`.** Загружаемый `MscLocTool.exe` потом запускается (`mscToolCli.js:63`), а целостность не проверяется. В загрузчике нет таймаута (`https.get` без `timeout`), нет обработчиков `error`/`aborted` у ответа (`res.pipe(out)` не передаёт ошибку источника), длина не сверяется с `content-length`. При обрыве соединения промис, вероятнее всего, не завершится никогда, и модалка установки зависнет; файл версии пишется по факту окончания потока. Нет блокировки от двух одновременных установок в один `.part`. Относительный `Location` при редиректе не обрабатывается.
→ Один загрузчик в ядре (раздел 3.2): таймаут и `AbortSignal`, только `https:` на каждом шаге редиректа, `new URL(location, base)`, сверка длины и потоковый SHA-256 со значением из манифеста, удаление `.part` при любой ошибке, блокировка на инструмент. Добавить `sha256` в `MSC_TOOL` и `MSC_PATCHER`.

**T2. [высокая] `dll_utils/patcherRelease.js:88-109`, `mysummercar/index.js:189-207`.** Выбирается любой не-draft релиз с подходящим тегом, в том числе prerelease (флаг `prerelease` не проверяется, а CI в `ULTIMA_TOOLS`, по `.serena/memories/architecture/multi-game.md`, публикует именно prerelease). Новый DLL без проверки хэша копируется в папку игры, где его исполняет MSCLoader. Любой новый релиз в репозитории инструментов сразу уходит всем пользователям без выпуска приложения. Компрометация токена или репозитория `ULTIMA_TOOLS` даёт исполнение кода у всех пользователей MSC.
→ Либо закрепить версию и SHA-256 в `toolConfig.js` (обновление только через выпуск приложения), либо при «живом» поиске хотя бы сверять SHA-256 скачанного файла с полем `digest` ассета из того же ответа API (GitHub отдаёт его, видно на релизах lslib) и игнорировать prerelease. Первое безопаснее.

**T3. [средняя] `ollama_utils/ollamaInstaller.js:22-164,228,264-268`.** `OllamaSetup.exe` скачивается с `ollama.com` (версия не закреплена) и запускается после единственной проверки «больше 1 МБ». Редирект может увести на `http:` (`ollamaInstaller.js:55` выбирает модуль по схеме). Комментарий на строке 16 обещает «integrity verification», которой нет.
→ Только https; перед запуском `Get-AuthenticodeSignature` (статус `Valid`, ожидаемый издатель), отказ при несовпадении.

**T4. [средняя] `mysummercar/index.js:61-103`, `ingestHandlers.js:36-41`.** `checkDependencies()` MSC ходит в GitHub API (`patcherRelease.resolveTarget()`, таймаут 8 с), и вызывается он на каждое открытие мода. Открытие мода зависит от доступности GitHub, хотя для блокировки нужен только локальный `MscLocTool`.
→ Разделить: `checkDependencies({ offline: true })` для гейта импорта, сетевое «есть ли обновление» отдельно и в фоне.

**T5. [средняя] `mysummercar/gameIntegration.js:193-207`, `dll_utils/gamePath.js:46-61`.** `getStatus()` при отсутствии сохранённого пути каждый раз запускает автопоиск: три синхронных `execFileSync('reg', …)` с таймаутом 4 с каждый, в главном процессе. Это блокирует цикл событий Electron, интерфейс подвисает.
→ Асинхронный `execFile`, результат кэшировать; `detected` считать только по явному запросу `GAME_DETECT_PATH`.

**T6. [низкая] Подпись установщика.** В `package.json` нет настроек подписи кода, electron-updater проверяет только `sha512` из `latest.yml` того же релиза. Это защищает от порчи при передаче, но не от подмены релиза. Отмечено для полноты, решение организационное (сертификат).

### 2.5 Обработка ошибок и поверхность IPC

**E1. [средняя] `bg3_utils/divineCliUtils.js:23-37`, `handlers/handlerUtils.js:1-4`, `Frontend/Core/Services/ProjectService.js:29-31,140`.** Хак с определением отсутствия .NET. `DivineCliUtils` ставит `error.code = 'DOTNET_RUNTIME_MISSING'`, но `wrapHandler` передаёт только `message`, код теряется. В `message` склеены stdout и stderr, поэтому фронтенд ищет в тексте подстроки `.NET`/`dotnet`/`hostfxr.dll`. Любая ошибка, где упоминается `.NET` (например, имя пака или текст из stdout Divine), откроет модалку .NET. У `runCommand` нет таймаута: зависший Divine вешает операцию навсегда.
→ Единый формат ошибки `{ ok:false, error:{ code, message, details? } }`, `wrapHandler` передаёт `code`. Коды: `TOOL_MISSING`, `RUNTIME_MISSING`, `TOOL_FAILED`, `ABORTED`, `GAME_PATH_MISSING` и т.д. Фронтенд ветвится по `code`. Таймаут и `AbortSignal` в общем `runTool()`.

**E2. [средняя] Несогласованные ответы.** `{ success, data }`, `{ success, state }`, `{ success, status }`, `{ success, project }`, «голые» значения (`APP_GET_VERSION` → строка, `DOTNET_CHECK` → boolean, `dotnetHandlers.js:12-25` вообще без `wrapHandler` и с `reject(error.message)`, что на стороне renderer превращается в исключение «Error invoking remote method»). Ошибки то русским текстом, то кодом (`GAME_PATH_MISSING`, `PATCHER_MISSING`, `ABORTED`). Методы игр иногда возвращают `{ success:false }`, иногда бросают (BG3 `pack` бросает, MSC `pack` возвращает).
→ Один `Result`-тип, игры всегда бросают типизированные ошибки, роутер переводит их в `Result`.

**E3. [низкая] Имена и форма каналов.** Смешаны «глагол-сущность» (`save-project`, `open-external`) и «сущность-глагол» (`dictionary-add`, `mod-ingest`); позиционные аргументы (`exportXml(translations, modInfo, targetLanguage)`, `depsInstall(gameId, toolId)`) рядом с объектами (`ingestMod(payload)`). `GAME_INSTALL_PATCHER` шлёт прогресс в чужой канал `DEPS_INSTALL_PROGRESS` (`gameIntegrationHandlers.js:55-58`). `updateManager.js:119` шлёт строку `'updater-event'` мимо `CH.UPDATER_EVENT`. Комментарий `preload.js:19` «BG3 Workflow» стоит над общими методами.
→ Схема `домен:действие` (`project:save`, `deps:install`, `deps:progress`), один объектный аргумент, все имена только из контракта.

**E4. [низкая] `handlers/dotnetHandlers.js`, `manager/dotnetManager.js:23,47,61,103-117`.** Помимо M3: результат проверки кэшируется навсегда, в том числе `false` (после ручной установки нужен перезапуск); проверка по каталогу ищет папку `8.0`, а реальные папки называются `8.0.x`, так что эта ветка никогда не срабатывает; проверяется `Microsoft.WindowsDesktop.App`, хотя `tools/BG3/Divine/Divine.runtimeconfig.json` требует `Microsoft.NETCore.App 8.0.0`; `Start-Process … -Wait` не возвращает код выхода winget, поэтому неудачная установка считается успешной и `_isInstalled = true`.
→ Новая проверка в разделе 4 (шаг 5).

### 2.6 Дубли, мёртвый код, хаки, устаревшие комментарии

Дубли (каждый стоит свести в одну функцию ядра):

| Что | Где |
|---|---|
| Извлечение файла из zip/rar | `games/bg3/handlers/archiveUtils.js:7-88` и `games/mysummercar/dll_utils/archiveDll.js:11-73` (одинаковый код, отличается расширение) |
| Рекурсивный обход папки | `modpack/scanner.js:26-34`, `modpack/vanilla.js:22-30` (идентичны), `fileSystemUtils.js:34-57`, `archiveUtils.js:7-18`, `archiveDll.js:11-22`, `ollamaManager.js:78,137` |
| Разбор PE (.NET) | `dll_utils/assemblyName.js:27,55` и `dll_utils/assemblyInfo.js:24,53` (`parsePe`, `rvaToOffset`) |
| Чтение loca-XML | `bg3Manager.js:17-35`, `xml_utils/xmlParser.js:3-21`, `modpack/locaXml.js:57-68` |
| Шаблон meta.lsx | `bg3_utils/metaInfoUtils.js:137-178` и `modpack/metaLsx.js:76-120` |
| Регулярка языкового суффикса | `games/bg3/index.js:17`, `metaInfoUtils.js:102`, свой вариант в `modpackService.js:42` |
| HTTP/загрузка | `mscToolDownloader.js:13`, `patcherRelease.js:51`, `ollamaInstaller.js:22`, `ollama_utils/httpUtils.js`, `auth/httpClient.js:7`; в скриптах `ghRequest`/`loadDotEnv` скопированы между `release.js:31-141` и `release-tool.js:99-271` |
| Поиск Steam-библиотек | только в `dll_utils/gamePath.js:29-109`, но код общий и понадобится BG3 |
| Значения onboarding по умолчанию | `onboardingHandlers.js:11-13` и `firstRunManager.js:18-29` (уже разошлись: нет `dotnetInstallLater`) |

Мёртвый код и файлы:
- `ipcChannels.js:15-18` — `MOD_SELECT_FILE`, `MOD_SELECT_PAK`, `MOD_UNPACK_PAK`, `MOD_UNPACK_ARCHIVE` без обработчиков (0 ссылок).
- `Backend/config/*` — ни один файл не читается кодом (`glossary.default.json` побайтно совпадает с `Glossary/glossary_default.json`), но упаковывается дважды: в asar (`package.json:65`) и в `resources/config` (`package.json:73-79`).
- `fileSystemUtils.js:74-81` `findLocalizationRoot`, `gamePath.js:112-113` `getModsFolder`/`getReferencesFolder`, `mscToolDownloader.js:92-94` `downloadTool`, `toolConfig.js:71-76` «legacy»-экспорты (`SIZE_MB` не используется), `aiManager.js:163-175` `setOllamaModel`/`setUseDictionary` — нигде не вызываются.
- `DOTNET_CHECK` и `DotNetInstallModal` (см. M3).

Хаки:
- `bg3Manager.js:77-82` — путь к инструментам через `appPath.replace(/app\.asar$/, 'app.asar.unpacked')`.
- `main.js:20,26-31` — глобальное отключение предупреждений безопасности и deprecation, подмена `process.emitWarning`.
- `main.js:140-145` — `render-process-gone` всегда перезагружает окно; если renderer падает при загрузке, получится бесконечный цикл.
- E1 (определение .NET по тексту ошибки).

Устаревшие комментарии и документы (вводят в заблуждение при доработке):
- «bundled MscLocTool» в `mysummercar/index.js:4`, `mscManager.js:4`, `mscToolCli.js:2`; `toolConfig.js:10-13` пишет, что патчер кладётся в каждый zip, хотя теперь он ставится в игру один раз; `packManager.js:7` — «patch (added later)».
- `firstRunManager.js:4,62` — `%APPDATA%\BG3 ULTIMA`; `updateManager.js:209` и `release.js:345-347` — `BG3-ULTIMA-Setup`, реальное имя `ULTIMA-Setup-${version}.exe`.
- `packManager.js:27,84,172` — в таблицу перевода пишется `appVersion: TOOL_VERSION`, то есть версия MscLocTool, а не ULTIMA.
- `.kiro/rules/project.md` — структура (`bg3Manager` в `manager/`), цель публикации `ANICKON-PRO/BG3-ULTIMA`, «npm test → markup.test.js» устарели. `.serena/memories/architecture/multi-game.md` всё ещё пишет `<userData>/projects/<FOLDER>`, а код хранит проекты в `workspace/<FOLDER>` (`project_utils/fileIO.js:7`).

### 2.7 Релизный конвейер

Разбор четырёх наблюдений владельца.

**R1. «Тег указывает на коммит до поднятия версии» — подтверждено, [высокая].**
Доказательства:
- `v1.2.3` → `db02f22`, в его `package.json` версия `1.2.2`. `v1.2.2` → `4e98d00` с `1.2.1`. `v1.2.1` → `e98e19c` с `1.2.0`.
- В релиз v1.2.3 вошли два коммита, которых нет в теге: `cfeba11` и `38c73c6` (между тегом и `f47cb00 NEW VERSION: 1.2.3`). Текст релиза описывает исправление из `cfeba11` («Если у мода есть одинаковые файлы .loca и .xml, переводятся оба»), то есть исходники под тегом не соответствуют опубликованному установщику.
- GitHub API для v1.2.3: `created_at` = 2026-06-30T19:16:19Z (дата коммита, на который указывает тег, это время `db02f22`), `published_at` = 2026-12-06T16:41:38Z, коммит бампа сделан в 19:42:11 +03:00, через 33 секунды после публикации.

Механизм: `electron-publish` 26.8.1 создаёт релиз запросом только с `tag_name`, `name`, `draft`, `prerelease` (`node_modules/electron-publish/out/gitHubPublisher.js:171-177`), без `target_commitish`. При `releaseType: "release"` релиз сразу публикуется, а GitHub создаёт тег на HEAD ветки по умолчанию на сервере. `release.js` коммитит и пушит `package.json` только после этого (`release.js:349-358`, `214-257`), а сборку делает из рабочей копии как есть (локальные непушнутые коммиты и незакоммиченные правки попадают в установщик).

**R2. «Discord уведомляет и на `published`, и на `edited`» — подтверждено с уточнением, [средняя].**
`electron-publish` создаёт релиз с пустым телом (см. выше), поэтому событие `published` отсеивается условием `body != ''` (`discord-release.yml:9-12`). Уведомление уходит на `edited`, которое порождает PATCH из `release.js:330-337`: у всех четырёх последних релизов (v1.2.0 … v1.2.3) `updated_at` позже `published_at` на 32–38 с. Итог: на нормальный выпуск одно сообщение, но любое последующее редактирование релиза (опечатка в тексте) снова шлёт embed и `@everyone` (`discord-release.yml:50-65`).
Связанная проблема: `published` срабатывает до загрузки ассетов (релиз публикуется в момент создания). `publish-nexus.yml:20-22,44-53` на `published` сразу делает `gh release download --pattern "*.exe"` и может не найти установщик (сейчас выключено переменными). Пока грузятся 126 МБ, electron-updater у пользователей видит «последний» релиз без `latest.yml` и выдаёт ошибку проверки обновлений.

**R3. «`npm run dist` падает без `build/release-notes.md`» — подтверждено, [средняя].**
`package.json:132-134` задаёт `releaseInfo.releaseNotesFile`. `app-builder-lib/out/publish/updateInfoBuilder.js:17` вызывает `getResource(custom, …)`, а `platformPackager.getResource` для явно указанного, но отсутствующего файла бросает `InvalidConfigurationError` («cannot find specified resource …»). `.gitignore` исключает `build/*` кроме перечисленных файлов, поэтому в свежем клоне файла нет. Если ключ не задан, тот же код ищет `release-notes.md` в `buildResources` (`build/`) и молча продолжает, если файла нет. Значит, достаточно удалить `releaseInfo` из `package.json`: `release.js` продолжит писать `build/release-notes.md`, и он подхватится автоматически.

**R4. «Пустая строка в многострочных заметках теряется» — для данных не подтверждено.**
- `release.js:61-76` сохраняет пустые строки (`lines.push(line)` для любой строки, `trim()` только по краям).
- Тело релиза v1.2.3 в GitHub содержит `\n\n` перед абзацем «Переводы, собранные прежними версиями…» (проверено через API с экранированием переводов строк, также для v1.2.0 и v1.2.2).
- `latest.yml` v1.2.3 тоже содержит пустую строку внутри блока `releaseNotes: |` (проверено побайтно).
- `discord-release.yml:19,27` передаёт тело через `env` и `jq --arg`, переводы строк сохраняются.

Значит, если абзац «приклеился» к списку, это поведение того, кто рендерит. Кандидаты: markdown Discord в embed (не проверено, проверить отправкой того же payload в тестовый webhook) и экран обновления в приложении. Во втором найдена другая реальная ошибка: `Frontend/Shared/helpers/strings.js:34-43` (`stripHtml`) обрабатывает markdown как HTML и вырезает всё в угловых скобках. В заметках v1.2.3 пользователи увидели `Mods//Localization/Russian/` вместо `Mods/<папка мода>/Localization/Russian/<имя оригинала>`.
→ Для Discord явно разделять блоки (например, заменять `\n\n` на `\n\u200b\n` или превращать `- ` в `• `). Для приложения рендерить markdown безопасным рендерером или хотя бы не удалять `<…>`, если строка не HTML.

Прочие проблемы конвейера:

- **R5. [средняя] `release.js:306-315`, `release-tool.js:273-292,434-439`.** При «none» скрипты удаляют уже опубликованный релиз и тег той же версии и публикуют заново (`git tag -f`, `push -f`). Пользователи, уже обновлённые до этой версии, не получат новую сборку (номер тот же), а закреплённые в приложении URL инструментов на несколько минут отдают 404 и потом другой файл под тем же номером.
  → Запрещать повторный выпуск опубликованной версии, удалять разрешить только draft.
- **R6. [средняя] `release.js:291-295`.** Версия пишется в `package.json` до сборки и не откатывается при ошибке. Повторный запуск с `patch` поднимет версию ещё раз.
- **R7. [средняя] `release-tool.js:355-365,403-404,429-438`.** Токен вставляется в URL remote (`https://x-access-token:${token}@github.com/…`). При `git clone` такой URL сохраняется в `.ultima_tools_clone/.git/config` открытым текстом и виден в списке процессов.
  → `git -c http.extraHeader="Authorization: Bearer …"` через переменную окружения (`GIT_CONFIG_*`) или credential helper, клонировать по чистому URL.
- **R8. [низкая] `publish-nexus.yml:69,80`.** `Nexus-Mods/upload-action@main` не закреплён на SHA, при этом шагу передаётся `NEXUSMODS_API_KEY`.
  → Закрепить на коммит.
- **R9. [низкая] `release-tool.js:163-179`.** `toolConfig.js` правится регулярками по тексту. SHA-256 нового ассета никуда не записывается, хотя `waitForAsset` уже получает объект ассета с полем `digest`.
  → Записывать `sha256` из `digest` в `toolConfig.js` вместе с версией (раздел 4).

### 2.8 Тесты (`Backend/tests`)

`npm test` — девять скриптов через `&&` (`package.json:16`), свой мини-раннер в каждом файле. Первый упавший файл останавливает остальные.

Покрыто:
- разметка ИИ и глоссарий: `markup.test.js` (`markupParserAI`, `glossaryResolver`);
- `shared_utils/translationData` (фильтр мета-ключей);
- MSC: `translationTable`, `stringId`, `assemblyName`, разбор `libraryfolders.vdf` (`mscGamePath`), `packManager` replace/patch на заглушке инструмента и, по желанию, на реальном `MscLocTool` с фикстурой `MSCQualityTweaks.dll`;
- modpack: `locaXml`, `metaLsx`, `checks`, `memory`, `mo2`, `store` (`modpackCore`), сборка и проверка пака с Divine (`modpackPack`);
- BG3: путь перевода в паке, сквозной `unpackAndLoadStrings` → `saveAndRepack` с Divine (`bg3TranslationLayout`), но всегда в свежей рабочей папке (`freshSessionWorkspace: true`), поэтому B2 тест не ловит.

Не покрыто:
- все IPC-обработчики и роутеры игр, в том числе валидация аргументов (S1–S5);
- `projectManager` (слияние при сохранении, миграции, поиск по id), `normalizer`, `dictionaryManager`;
- `games/bg3/projectModule.js` (`loadProject`, `buildWorkspaceDeletionTargets`), `metaInfoUtils` (`buildTranslationMetaLsx`, `addDependencyToMetaLsx`, экранирование), повторное открытие проекта;
- распаковка zip/rar (`archiveUtils`, `archiveDll`);
- загрузчики и версии: `mscToolDownloader`, `patcherRelease.pickBest` (минимальная версия, prerelease), `gameIntegration`;
- `stringClassifier` целиком (`rules.js`, `context.js`, `language.js`), хотя по памяти проекта тесты к нему делались и были удалены;
- `translationPipeline` вне разметки, `smartManager`/`googleEngine`, `proxy_utils/proxyParser`;
- `dotnetManager`, `updateManager`, `authManager` (вывод уровня, офлайн-таймер);
- оркестрация `ModpackService` (`scan`/`prefill`/`translate`/`status`);
- скрипты релиза (`bumpVersion`, правка `toolConfig.js`).

`llm_live.js` требует живой Ollama и в `npm test` не входит; в его шапке путь `electron/tests/…` устарел. Предложение: перейти на встроенный `node --test` (без новых зависимостей), добавить тесты на S1–S3, B1–B2, загрузчик (локальный https-сервер с самоподписанным сертификатом или подмена `https.get`) и `pickBest`.

---

## 3. Целевая структура

### 3.1 Раскладка

```
Backend/
  main.js                 окно, жизненный цикл, сборка зависимостей (composition root)
  preload.js              мост; список методов берётся из core/ipc/contract.js
  core/
    ipc/contract.js       каналы + схема аргументов каждого канала
    ipc/register.js       handle(channel, schema, fn): проверка аргументов, Result, коды ошибок
    errors.js             AppError { code, message, details }
    paths.js              раскладка userData: workspace/<GAME>, Tools/<GAME>, xml/, cache/
    fsSafe.js             resolveInside(root, segment), isUuid(), atomicWriteJson()
    net/download.js       единственный загрузчик (таймаут, abort, https-only, длина, sha256, lock)
    net/github.js         releases API (включая digest ассетов)
    archive.js            extractFirst(archive, predicate), extractSubtree(zip, prefix, dest)
    process.js            runTool(exe, args, { cwd, env, timeout, signal, maxBuffer })
    steam.js              поиск библиотек Steam (из mysummercar/dll_utils/gamePath.js)
    tools/toolManager.js  манифест → status/install/verify/remove, версии по папкам
    tools/runtimes/dotnet.js  проверка фреймворка по имени и major, установка через winget
  services/               игро-независимые сервисы, без глобального «активного» состояния
    projects/  dictionary/  translation/ (router smart|local + профили игр)
    ai/  smart/  ollama/  auth/  updater/  settings/  onboarding/
  games/
    registry.js           собирает модули, проверяет контракт, отдаёт meta
    contract.js           JSDoc-типы + assertGameModule()
    bg3/
      index.js            meta, tools, translationProfile, ingest/loadProject/pack/…
      toolConfig.js       манифест Divine
      divine/cli.js       бывший DivineCliUtils (путь даёт toolManager)
      session.js          Map<sessionId, Bg3Session> вместо cachedData
      localization/ meta/ xml/ modpack/ translation/ (LSTag)
      integration.js      путь к игре (Steam 1086940), папка Mods, статус инструментов
    mysummercar/
      index.js  toolConfig.js  msclocTool/  patcher/  integration.js  translation/
```

### 3.2 Менеджер инструментов (общий для всех игр)

Манифест инструмента:

```js
{
  id: 'bg3-divine', name: 'LSLib Divine', version: '1.20.4',
  sources: [ /* основной и зеркала, у всех один и тот же sha256 */ ],
  sha256: '…', sizeBytes: 5792327,
  archive: { type: 'zip', subdir: 'Packed/Tools/' } | null,   // null = один файл
  entry: 'Divine.exe',
  requires: [{ runtime: 'dotnet', framework: 'Microsoft.NETCore.App', major: 8 }],
}
```

Поведение:
- хранение `<userData>/Tools/<GAME>/<toolId>/<version>/…` и `<toolId>/installed.json` (`{ version, sha256, files, installedAt }`);
- установка: загрузка в `.download/<asset>.part` → проверка длины и SHA-256 → распаковка в `<version>.partial/` → проверка `entry` → переименование в `<version>/` → запись `installed.json` → удаление старых версий;
- статус: `installed | missing | update | corrupt` (нет `entry` или `installed.json` не совпадает с манифестом);
- `checkDependencies()`/`installDependencies()` игры строятся из манифестов автоматически; MSC переводится на тот же механизм, `mscToolDownloader.js`, `patcherTool.js`, `mscToolCli.isPresent/getInstalledVersion` становятся тонкими обёртками или исчезают.

### 3.3 Слой IPC

- В `contract.js` каждый канал описан один раз: `{ channel: 'deps:install', args: { gameId: 'gameId', toolId: 'string?' } }`. По нему строятся и `preload.js` (или проверяется соответствие тестом), и регистрация.
- Простые проверщики без зависимостей: `gameId` (по реестру), `uuid`, `string`, `enum`, `absPath` (существующий файл с допустимым расширением), `object` с известными ключами.
- Ответ всегда `{ ok: true, data }` или `{ ok: false, error: { code, message } }`. Прогресс — отдельные каналы `<домен>:progress` с `{ operationId, percent }`.
- Игровые модули регистрируют собственные каналы только для действительно специфичных функций (BG3 XML, modpack), через тот же `register()`.

---

## 4. План: загрузка Divine/LSLib для BG3 по запросу

Исходные факты:
- Сейчас в установщик попадают 49 файлов, 10 030 645 байт (`package.json:66,89-91`). Это ровно `Packed/Tools/` из `ExportTool-v1.20.4.zip` (Norbyte/lslib, релиз v1.20.4 от 2026-01-24): архив 5 792 327 байт, SHA-256 `5e02368fb8acafda9b45acba37a3f3bf507fc3d65a083a159abbeab06337190e` (совпадает с `digest` в API). В сжатом виде `Packed/Tools/` занимает 3 984 716 байт.
- Установщик v1.2.3 весит 126 101 550 байт, так что выигрыш по размеру около 3–4 МБ (около 3 %). Главная польза в другом: LSLib обновляется без выпуска приложения, у BG3 и MSC один механизм, исчезает хак с `app.asar.unpacked`.
- `Divine.runtimeconfig.json` требует `Microsoft.NETCore.App 8.0.0` с правилом по умолчанию (roll forward только в пределах major), то есть .NET 9/10 без .NET 8 не подойдут.

Шаги:

1. **Манифест** `Backend/games/bg3/toolConfig.js`:
   ```js
   const DIVINE = Object.freeze({
     id: 'bg3-divine', name: 'LSLib Divine', version: '1.20.4',
     sources: [
       'https://github.com/Norbyte/lslib/releases/download/v1.20.4/ExportTool-v1.20.4.zip',
       'https://github.com/N1ko-Pro/ULTIMA_TOOLS/releases/download/divine-v1.20.4/ExportTool-v1.20.4.zip', // зеркало, тот же файл
     ],
     sha256: '5e02368fb8acafda9b45acba37a3f3bf507fc3d65a083a159abbeab06337190e',
     sizeBytes: 5792327,
     archive: { type: 'zip', subdir: 'Packed/Tools/' },
     entry: 'Divine.exe',
     requires: [{ runtime: 'dotnet', framework: 'Microsoft.NETCore.App', major: 8 }],
   });
   ```
   Источник: официальный релиз Norbyte как основной (не нужно ничего поддерживать), зеркало в `ULTIMA_TOOLS` с идентичным файлом на случай удаления ассета. Из-за закреплённого SHA-256 зеркало не может подсунуть другой файл. Поиска «последней версии» для Divine нет: формат вывода `list-package` разбирается вручную (`divineCliUtils.js:59-67`), обновление LSLib требует прогона тестов.
   Лицензию LSLib на распространение стоит перепроверить (сейчас бинарники уже распространяются внутри установщика).

2. **Хранение.** `%APPDATA%\ULTIMA\Tools\BG3\divine\1.20.4\` + `Tools\BG3\divine\installed.json`. Путь в userData, а не в Program Files, как уже сделано для MSC.

3. **Установка** через общий `toolManager` (раздел 3.2): скачать архив, проверить длину и SHA-256, распаковать только `Packed/Tools/*` (adm-zip уже в зависимостях), проверить `Divine.exe`, атомарно переименовать, удалить архив. Опционально позже: урезанный набор файлов (16 файлов, около 1,3 МБ сжатыми: `Divine.*`, `LSLib.dll`, `LSLibNative.dll`, `K4os.*`, `ZstdSharp.dll`, `System.IO.*`, `CommandLineArgumentsParser.dll`, `Newtonsoft.Json.dll`, `LSLibStats.dll`, `Google.Protobuf.dll`), но только если `bg3TranslationLayout` и `modpackPack` проходят на нём; какие сборки Divine грузит для pak/loca, здесь не проверялось.

4. **Контракт BG3.** В `games/bg3/index.js` добавить `checkDependencies()` и `installDependencies(onProgress, toolId)`:
   - `tools: [divineStatus, dotnetStatus]`, `ok = divine installed && dotnet ok`, `missing` — то, чего не хватает;
   - `toolId === 'dotnet8'` → установка рантайма, иначе Divine.
   Гейт в `ingestHandlers.js:34-41` уже вызывает `checkDependencies()`, `DependencyModal` уже умеет несколько инструментов, так что фронтенд почти не меняется. Добавить вызов `DEPS_CHECK` для BG3 при входе в игру, как у MSC.

5. **.NET.** `core/tools/runtimes/dotnet.js`:
   - проверка `dotnet --list-runtimes` по строке `Microsoft.NETCore.App 8.`, затем каталоги `%ProgramFiles%\dotnet\shared\Microsoft.NETCore.App\8.*` (перебор подпапок, а не `8.0`), затем реестр;
   - кэш с ручным сбросом после установки;
   - установка `winget install Microsoft.DotNet.Runtime.8` (или `DesktopRuntime.8`, он включает NETCore) через `Start-Process -PassThru -Wait` с проверкой `ExitCode`, затем повторная проверка вместо `_isInstalled = true`;
   - вариант снизить трение (проверить тестами): запускать Divine с `env: { DOTNET_ROLL_FORWARD: 'Major' }`, тогда подойдёт и установленный .NET 9/10.
   После переноса удалить `DOTNET_*` из `ipcChannels.js`/`preload.js`, `dotnetHandlers.js`, `dotnetInstallLater` из onboarding, строковую эвристику из `ProjectService.js:29-31` (заменить на `error.code === 'RUNTIME_MISSING'`).

6. **`bg3Manager.initialize` и пути `DivineCliUtils`.**
   - `initialize({ userDataPath, tools })` без `appPath`; удалить `bg3Manager.js:55-57` и `76-82`;
   - вместо поля `divineCliUtils` метод `getDivine()`: берёт путь у `tools.resolve('bg3-divine')`, кэширует `DivineCliUtils`, при отсутствии бросает `AppError('TOOL_MISSING', { toolId: 'bg3-divine' })`;
   - `DivineCliUtils.runCommand` (`divineCliUtils.js:11-40`): таймаут, `env` (п. 5), вместо разбора текста `error.code = 'RUNTIME_MISSING'` только по признакам хоста (`hostfxr`, `You must install .NET`), полный stdout/stderr в `details`, а не в `message`;
   - `ModpackService` уже принимает `divine` через конструктор: передавать тот же экземпляр.

7. **Разработка и тесты без сети.** Общая функция `resolveDivineExe()`: переменная `ULTIMA_DIVINE_DIR` → установленная копия в userData → при `!app.isPackaged` `tools/BG3/Divine/Divine.exe` в репозитории. Её используют `bg3Manager`, `scripts/modpack-cli.js:62`, `Backend/tests/bg3TranslationLayout.test.js:23,141-142`, `modpackPack.test.js:12`. Бинарники в git можно оставить на переходный период, а затем заменить скриптом `npm run tools:fetch`, который через тот же `toolManager` скачивает Divine в `tools/BG3/Divine` по манифесту. Тогда версия указана в одном месте.

8. **`package.json` (`build`).**
   - из `files` удалить `"tools/BG3/**/*"` и `"Backend/config/**/*"`;
   - удалить `asarUnpack` целиком (в нём только `tools/BG3/**/*`);
   - из `extraResources` удалить запись `Backend/config` (`Glossary` оставить);
   - удалить `releaseInfo` (R3);
   - `appId` и `publish.repo` не менять: от них зависит авто-обновление у установленных копий.

9. **Выпуск новой версии LSLib.** В `scripts/release-tool.js` добавить инструмент-«зеркало» `bg3-divine`: по тегу Norbyte прочитать ассет и его `digest` через API, скачать, сверить, при желании загрузить в релиз `divine-v<версия>` в `ULTIMA_TOOLS`, записать `version`/`sha256`/`sizeBytes` в `games/bg3/toolConfig.js`. Сборки из исходников не нужно. Перед коммитом обязательно `npm test` (тесты с Divine).

10. **Переход у существующих пользователей.** Обновление NSIS заменяет папку установки, и старый `app.asar.unpacked/tools` исчезнет. При первом входе в BG3 появится модалка «LSLib Divine 1.20.4, 5,5 МБ» (и .NET, если его нет). Проекты и рабочие папки не затрагиваются. Нужна строка в заметках релиза.

11. **Интеграция BG3 с игрой (по образцу MSC, по желанию).** `games/bg3/integration.js`: поиск игры через общий `core/steam.js` (Steam app 1086940, папка `Baldur's Gate 3`, файл `bin/bg3.exe`) и ручной выбор, статус Divine и .NET, путь к `%LOCALAPPDATA%\Larian Studios\Baldur's Gate 3\Mods`. Путь к игре сразу пригодится modpack (`modpack/vanilla.js:14-20` берёт `gameDir` из MO2 или аргумента CLI). Установку пака в `Mods` с правкой `modsettings.lsx` лучше отложить: это затрагивает чужие файлы игрока.

12. **Выровнять MSC.** Добавить `sha256` в `MSC_TOOL`/`MSC_PATCHER`, перевести на `toolManager`, для патчера выбрать: закреплённая версия или проверка `digest` + игнор prerelease (T2).

---

## 5. Исправленный поток выпуска приложения

Корень проблем R1–R3: релиз создаёт `electron-builder` в момент публикации, на сервере, по HEAD ветки по умолчанию, из незафиксированной рабочей копии. Исправление: сначала зафиксировать и запушить коммит с версией и тег, потом собирать в draft, потом один раз опубликовать.

**Вариант A (локальный, минимальные изменения `scripts/release.js`).**

0. Предпроверки, при провале выход без изменений: ветка `main`; `git status --porcelain` пуст; `git fetch` и `HEAD` совпадает с `origin/main` (или явно опережает, тогда push на шаге 2); тег `v<next>` не существует ни локально, ни на GitHub и релиза с этим тегом нет (повторный выпуск запрещён, R5); `npm test` и `npm run lint` проходят; есть `GH_TOKEN`.
1. Заметки: из файла (`--notes path`) или во временном файле через редактор, а не построчным вводом в консоль. Записать `build/release-notes.md`.
2. Поднять версию (`npm version <kind> --no-git-tag-version`), коммит `release: v<next>` только с `package.json`, аннотированный тег `v<next>`, `git push --atomic origin main v<next>`. С этого момента тег указывает на коммит с правильной версией, и сборка идёт из чистого дерева, совпадающего с тегом.
3. `vite build` + `electron-builder --win --x64 --publish always` с `EP_DRAFT=true` (или `publish.releaseType: "draft"`). `electron-publish` найдёт существующий тег и создаст черновик, события `published` нет, electron-updater черновики не видит.
4. Проверить черновик через API: есть `ULTIMA-Setup-<v>.exe`, `.blockmap`, `latest.yml`, все в состоянии `uploaded`.
5. Один PATCH: `{ name, body, draft: false }`. GitHub публикует релиз один раз, с телом и ассетами, срабатывает `published`.
6. При ошибке на шагах 3–5 скрипт удаляет только свой черновик и печатает, что тег остался (его можно переиспользовать повторным запуском с `--resume`), опубликованные релизы не трогает.

**Вариант B (надёжнее в долгую).** Шаги 0–2 локально, а сборку и публикацию делает GitHub Actions по пушу тега `v*` (`runs-on: windows-latest`, `npm ci`, `npm test`, `electron-builder --publish always` с `GITHUB_TOKEN`, затем публикация черновика с телом из `build/release-notes.md`, закоммиченного в том же коммите). Сборка становится воспроизводимой по тегу и не зависит от машины разработчика. Divine после раздела 4 в сборке не нужен.

**Workflows.**
- `discord-release.yml`: `on: release: types: [published]`, убрать `edited` и условие на пустое тело; добавить `if: ${{ !github.event.release.prerelease }}`. Повторное редактирование больше не рассылает `@everyone`.
- `publish-nexus.yml`: на `published` ассеты уже на месте (шаг 5), гонки нет. Закрепить `Nexus-Mods/upload-action` на SHA.
- Отображение заметок: см. R4 (разделители для Discord, не вырезать `<…>` в `stripHtml`).

**`package.json`.** Удалить `releaseInfo` (R3), `npm run dist` и `dist:dir` работают в свежем клоне.

**`scripts/release-tool.js`.** Те же принципы: не удалять опубликованные релизы и не двигать теги (`-f`), токен не в URL (R7), после публикации ассета записывать `sha256` из `digest` в `toolConfig.js` и коммитить вместе с версией (R9).
