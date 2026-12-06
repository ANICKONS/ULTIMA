# Ревью фронтенда ULTIMA (под редизайн)

Объект: `C:\VS Projects\DIQ - RU PROJECT\ULTIMA`, ветка `main`, коммит `f47cb00` (v1.2.3).
Охват: всё под `Frontend/` (151 файл), `index.html`, `vite.config.js`, `tailwind.config.js`, `postcss.config.js`, `Frontend/globals.css`; для сверки правил — `.kiro/rules/project.md` и `.serena/memories/**`.
Метод: чтение кода, поиск по импортам и экспортам, сборка CSS Tailwind CLI 3.4.19 (из `external/ULTIMA/node_modules`, вывод во `%TEMP%`) для проверки, какие классы реально генерируются. В репозитории ничего не менялось. Сборку Vite и запуск приложения не делал: в клоне нет `node_modules`.

Номера строк указаны по текущему `main`. Уровни важности: **H** (высокая), **M** (средняя), **L** (низкая).

---

## 1. Текущий поток экранов и раскладка

### 1.1. Оболочка (`Frontend/App.jsx`)
- `main.jsx:12-18`: `StrictMode` → `AuthProvider` → `App`.
- В `App` (440 строк) сверху вниз: `LoadingOverlay` (z-50), `TitleBarCore` (h-9, z-[200]: слева хлебная крошка «Проекты › имя» только в редакторе, по центру логотип ULTIMA, справа индикатор загрузки обновления, кнопка «Обновить», колокольчик, кнопки окна), `OfflineBanner`, `<ActivePage>`, `NotifyToastStack` (вверху по центру в рабочем пространстве, иначе справа вверху), а также глобальные модалки: ProjectInit, Settings, EULA, DotNetInstall, UpdateAvailable, UpdateInstalling, DotNetMissing, AtpAccess, Dependency.
- Роутера нет. Страницу выбирает `ActivePage` (`App.jsx:350-440`) по флагам:
  1. `!onboardingReady || !eulaAccepted || isHomeOverlayOpen` → пустой `div` (`:357`). Поверх него показываются EULA (z 200) или `AuthPage` в оверлее `absolute inset-0 z-[100]` (`:298-306`).
  2. `(!selectedGame || isGameSelectOpen) && !isEditorView` → `HomePage` (выбор игры).
  3. `showProjects` (проект не открыт) → `StartPage` («Рабочее пространство»).
  4. `isEditorView` (`Boolean(project.originalStrings)`) → `MainPage` (редактор).
- Настройки открываются модалкой (`SettingsPage` поверх `ModalCore`, 3 вкладки: Общее / Smart / AI) с любой страницы.
- Первый запуск: EULA → `AuthPage`-оверлей с `TutorialWelcome` → «Начать» → HomePage → выбор игры → StartPage + `TutorialStartPage` (5 шагов). При следующих запусках сразу открывается StartPage сохранённой игры.
- Кнопка «О приложении» (Info) открывает тот же `AuthPage`-оверлей, и StartPage/HomePage при этом **размонтируются** (`:357`), а после закрытия монтируются заново и перечитывают проекты.

### 1.2. HomePage (`Frontend/Windows/Home/`)
- Фон `HomeBackground` (почти точная копия `PageBackground`).
- Слева вверху `StartProfilePanel` и под ним `StartLauncherRail` с одной кнопкой «О приложении» (кнопки «Сменить игру» здесь нет). Оба компонента импортируются из `Windows/Start`.
- Справа вверху `StartIconButton` «Настройки».
- По центру: заголовок, поиск игр, сетка `GameCard` (постеры 2:3, 2–4 колонки).
- Кнопки «назад в рабочее пространство» нет: после «Сменить игру» вернуться можно только выбором игры.

### 1.3. StartPage (`Frontend/Windows/Start/StartPage.jsx`)
- Фон: `PageBackground` (точечная сетка, SVG-шум, виньетка, пятно `blur-[120px]`) и `WorkspaceBackdrop` (арт игры в полосе 620 px сверху, «рваная» SVG-маска, параллакс 0.5, который пишется прямо в `style.transform`, `:101-112`).
- **Слева вверху** (`absolute top-5 left-6 z-30`): `StartProfilePanel`. В свёрнутом виде это квадрат 48 px, при раскрытии он превращается в шапку 320×64 и выдвигает под собой ящик 320 px (`ExpandedProfileContent` или редактор локального имени). Под ним `StartLauncherRail` (`absolute`, `top = 20px + измеренная высота профиля + 8px`) с двумя кнопками-квадратами 48 px: «Сменить игру» (Gamepad2) и «О приложении» (Info).
- **Справа вверху** (`absolute top-5 right-6 z-30 flex-col items-end gap-2`, `:275-292`):
  - `StartIconButton` «Настройки» (шестерёнка поворачивается при наведении);
  - под ним для `selectedGame === 'mysummercar'` — `MscIntegrationPanel`, для остальных игр — `ToolStatusWidget`.
- **По центру** (скролл, `max-w-[1100px]`): `HeroSection`, `DropZone` (520 px, чипы форматов из `game.fileTypes`), `ProjectsSeparator` («Недавние проекты» и счётчик), сетка `ProjectCard` (1–4 колонки, высота строки 220 px, `max-h-[492px]`, то есть видно 2 строки; колесо мыши перехвачено `useSmoothRowScroll`), состояния Loading и Empty.
- Внизу `Footer` (копирайт и версия). Модалки: `DeleteConfirmModal`, `ProjectEditModal`, `TutorialStartPage`.

### 1.4. Правая сторона для MSC (`MscIntegrationPanel.jsx` + `MscIntegrationCards.jsx`)
- Свёрнутая панель — квадрат 48 px с иконкой `Blocks` и точкой агрегированного статуса: красная, если нет обязательного инструмента; оранжевая, если не задан путь к игре или патчер не установлен либо устарел; зелёная, если всё готово.
- По клику квадрат превращается в шапку 340×58, справа выдвигается тело (`max-height: 660px` при открытии, `0px` при закрытии) с тремя секциями:
  1. **Папка игры**: найдена (путь, «Изменить», очистить) или не найдена («Найти автоматически» через Steam, «Выбрать»).
  2. **Патчер перевода** (`PatcherCard`): имя, версия (`v1.0.1 → v1.0.2`), кнопки установки, обновления и удаления, прогресс.
  3. **Инструменты** (`ToolRow`): MscLocTool. Патчер отфильтрован по id `msc-patcher`.
- Закрывается шевроном, Esc или кликом вне панели (если ничего не выполняется).
- Расхождение с памятью: `.serena/memories/architecture/msc-game-integration.md` («раунд 3») говорит, что панель стоит «в верхнем центре». По коду она справа вверху под кнопкой настроек.

### 1.5. Правая сторона для BG3
- `ToolStatusWidget` получает `toolStatus.tools`. У BG3-модуля в бэкенде нет `checkDependencies`, поэтому `dependencyHandlers.js:11-12` возвращает `tools: []`, а виджет рендерит `null` (`ToolStatusWidget.jsx:95`). **Справа у BG3 есть только кнопка настроек.**
- .NET для BG3 обрабатывается только модалками (`DotNetMissingModal` после ошибки распаковки). `dotnetApi.check` есть в `API/dotnet.js:11`, но во фронтенде не вызывается ни разу. Бэкенд «Перевода сборок» (`Backend/games/bg3/modpack/*`: MO2, vanilla, packValidator) уже есть, а UI и IPC для него нет.

### 1.6. MainPage (редактор, `Frontend/Windows/Main/MainPage.jsx`)
- Левая колонка — одно из трёх: `EditorProfilePanel` (350 px), `DictionaryPanel` (480 px) или `SideBar` (`min(350px,28vw)`: логотип, кнопка профиля, «Данные мода»: имя, автор, UUID только у BG3, описание). Панели меняются анимацией ширины.
- Колонка редактора:
  - `TranslationStatusBar` (оверлей во время автоперевода);
  - `TopBar` h-20: группа TOOLS (словарь, папка мода, сохранить, выйти); справа группа XML (импорт, папка, экспорт), выбор целевого языка, «Упаковать», настройки; при сужении окна подписи сворачиваются в иконки по порогам 1000/858/770 px;
  - `AutoTranslatePanel` (выезжает сверху);
  - `MainTable`: прогресс, кнопка «Автоперевод», поиск; фильтры «Все / Избранные / Скрытые» и лимит строк; для MSC вторая строка с переключателями «Технические», «Другой язык» и «Свои строки»; виртуализированные строки (`react-virtuoso`).

---

## 2. Находки по категориям

### 2.1. Архитектура, слои, god-компоненты

**H — `App.jsx` — центральный оркестратор с протаскиванием пропсов.** `App` вызывает 6 сервисных хуков (`:62-80`), держит 10 эффектов (`:55-175`) и вручную раздаёт пропсы: StartPage получает 19 пропсов (`:378-398`), MainPage — 30 (`:404-435`). `ActivePage` получает весь `appState` целиком. Комментарий `:345-348` («lazy page… Suspense boundary») устарел: импорты прямые (`:32-36`), Suspense нет. Правило в `project.md` («App.jsx… with lazy-loaded pages») тоже устарело.
*Исправление:* `App` = провайдеры + `AppShell`. Состояние разнести по контекстам с селекторами: `NavigationContext` (reducer), `ProjectSessionContext`, `GameContext`, `SettingsContext`, `UpdaterContext`. Страницы читают нужное сами, а не через пропсы.

**H — `Core/Services/AppStateService.js:17-342` — свалка состояния.** 24 `useState` в одном хуке: оверлеи, онбординг, EULA, .NET, зависимости, интеграция с игрой, панели редактора (`isDictionaryOpen`/`isProfileOpen`, `:20-21`), BG3-флаг `packAttemptWithOriginalUuid` (`:32`). Хук возвращает новый объект на каждый рендер (`:282-342`). Поэтому эффект в `App.jsx:91-95`, где `appState` стоит в deps, срабатывает на каждом рендере, а `ActivePage` и все дочерние компоненты не могут мемоизироваться.
*Исправление:* разделить на `useBootFlow` (onboarding/EULA/welcome), `useNavigation`, `useGameTools(gameId)` (deps + integration, в игровой плагин), `useEditorPanels` (локально в редакторе). Возвращать стабильные объекты (`useMemo`) или перейти на reducer.

**H — `Core/Services/ProjectService.js:42-372` — сервис проекта смешан с игровыми ветками и UI.** Он одновременно хранит строки и переводы, вычисляет dirty-флаг, ведёт модалку Init по схеме «промис + resolver», сохраняет, загружает, упаковывает, распознаёт ошибки .NET (`:29-31`, BG3-специфика) и вешает глобальный Ctrl+S (`:345`).
*Исправление:* `useProjectSession` (данные и dirty-флаг), `useProjectActions` (save/load/pack, ошибки через `game.classifyError`), шорткаты — в слое оболочки.

**H — нарушения правил импорта из `project.md` (раздел «Frontend Import Rules»):**
- Windows → другая Windows: `Windows/Home/HomePage.jsx:5-7` (три компонента из `Windows/Start/components`), `Windows/Main/MainPage.jsx:7` (`@Windows/Auth/components/AuthOverlay`), `App.jsx:13` (`@Windows/Main/components/OfflineBanner`).
- Core-примитивы → Services/UI/API/Locales: `Core/TitleBar/TitleBarCore.jsx:4-8` (NotifyCenter, `UI/Modal/UnsavedChangesModal`, `@API/appWindow`); `Core/Profile/ExpandedProfileContent.jsx:4-9` (AuthService, UI, API); `Core/Profile/ExpandedProfileEditor.jsx:3`; `Core/Update/UpdateStatusCard.jsx:3`. Папки `Core/Profile/` и `Core/Update/` в правилах вообще не описаны.
- UI → API/Services: `UI/Modal/PackModal.jsx:9-10` (`@API/gameIntegration`, `@API/deps`), `UI/Modal/ProjectInitModal.jsx:8`, `UI/Modal/UpdateAvailableModal.jsx:3`, `UI/Modal/UpdateInstallingModal.jsx:2`.
- Shared → Core/API: `Shared/hooks/useDiscordLogin.js:2` (AuthService), `Shared/hooks/useAppVersion.js:2-3` (API и `../../../package.json`).
*Исправление:* включить `eslint-plugin-boundaries` или `import/no-restricted-paths` с зонами из правил. Без автоматической проверки правило уже нарушено в 15+ местах.

**M — `UI/Modal/` смешивает примитивы и фичи.** Рядом лежат примитивы (`ModalConfirm`, `ModalField`) и фичевые модалки с бизнес-логикой: `PackModal` (433 строки, сам ходит в IPC), `DependencyModal`, `DotNet*`, `ProjectInit/Edit`, `Update*`. Правило «UI не импортирует Services» из-за этого не выполняется в принципе.
*Исправление:* фичевые модалки переложить к своим фичам (`features/projects`, `features/updates`, `games/mysummercar/pack`); в `design/` оставить только `Modal`, `ConfirmDialog`, `Field`.

**M — три реализации профиля.** `Windows/Start/components/StartProfilePanel.jsx` (220 строк), `Windows/Main/components/EditorProfilePanel.jsx` (127), `Windows/Auth/components/AuthProfilePanel.jsx` (46), плюс `UserStatusCard`. Логика переключения «main ↔ settings» и разметка аватара повторяются. Импорт `@Frontend/Core/Profile/CopyChip` (`StartProfilePanel.jsx:3`, `EditorProfilePanel.jsx:7`, `AuthProfilePanel.jsx:4`) идёт через другой алиас, чем соседние `@Core/Profile/...`.
*Исправление:* один `SidebarProfile` в новой боковой панели; `ExpandedProfileContent` и `Editor` перенести в `features/auth/`.

**M — три копии логики «интеграция с игрой».** Одни и те же действия detect/pick/clear/install/uninstall и разбор кодов ошибок (`NOT_A_GAME_FOLDER`, `GAME_PATH_MISSING`, `PATCHER_LOCKED`) реализованы трижды: в `AppStateService.js:145-202`, `MscIntegrationPanel.jsx:125-190` и `PackModal.jsx:37-94`. У `PackModal` собственное состояние `integration` (`:32`), которое не синхронизировано с `appState.gameIntegration`: если поставить патчер из модалки упаковки, панель в рабочем пространстве останется со старым статусом до перезапуска или смены игры.
*Исправление:* `games/mysummercar/useMscIntegration()` поверх общего стора (контекст или `useSyncExternalStore`) и один маппер ошибок.

**M — две реализации виджета инструментов.** `ToolStatusWidget.jsx:23-59` и `MscIntegrationPanel.jsx:43-61` + `MscIntegrationCards.jsx:14-23` повторяют конфиг статусов и функцию `aggregate()`. Кнопка-квадрат в `ToolStatusWidget.jsx:184-209` скопирована из `StartIconButton`, а не использует его.
*Исправление:* общие `ToolRow`, `StatusPill`, `useToolsAggregate(tools)`.

**M — дублированные модалки и подтверждения.**
- `UnsavedChangesModal` создаётся дважды: в `TitleBarCore.jsx:153-162` и в `TopBar.jsx:233-243`.
- `AtpAccessModal` создаётся трижды: `App.jsx:333`, `MainPage.jsx:326`, `TopBar.jsx:244-247`.
- `DotNetInstallModal` (124 строки) и `DotNetMissingModal` (109 строк) почти совпадают.
*Исправление:* один хост оверлеев (`OverlayHost`) с открытием по ключу.

**L — кнопки страниц лежат не там.** `MainPageButtons.jsx` содержит одну кнопку (`SearchClearButton`). `AutoTranslateButton` живёт в `TopBarButtons.jsx:9-67`, хотя рендерится в `MainTable.jsx:128`. Соглашение `{Page}PageButtons.jsx` в итоге путает больше, чем помогает.

### 2.2. Игро-специфичный код в общих компонентах

В `Frontend/Games/<id>/game.js` уже есть поле `features` (`dictionary`, `classifier`, `customStrings`), но им пользуются только частично. Ветвления по id игры и BG3-допущения остаются в общем коде.

| Важность | Место | Что |
|---|---|---|
| H | `Windows/Start/StartPage.jsx:277-291` | `selectedGame === 'mysummercar' ? <MscIntegrationPanel/> : <ToolStatusWidget/>`. Из-за этого у BG3 нет своей панели. |
| H | `UI/Modal/PackModal.jsx:13,25,125,308` | `MSC_GAME_ID = 'mysummercar'`, выбор режима и доставки только для MSC, fallback-имя `'MSCLoc API'`. |
| H | `Core/Services/ValidationService.js:9-14,81-83` | `uuid` обязателен для всех игр, суффикс `_RU` зашит (игнорирует целевой язык). У MSC `uuid: ''` (`Backend/games/mysummercar/mscManager.js:19`), поэтому `missingSections.modData` всегда `true`. `PackModal.jsx:96-101` обходит это и вручную исключает uuid из предупреждений. |
| H | `Windows/Main/components/SideBar.jsx:40,127` | `showUuid = gameId !== 'mysummercar'`. Из имени мода молча вырезается кириллица (`v.replace(/[\u0400-\u04FF]/g,'')`) для всех игр, хотя это ограничение BG3. |
| M | `Windows/Main/components/AutoTranslatePanel.jsx:50` | `aiLockedByGame = gameId === 'mysummercar'`. Должно быть `features.aiTranslate`. |
| M | `Windows/Start/components/MscIntegrationPanel.jsx:34,108` | `PATCHER_TOOL_ID = 'msc-patcher'` и `'MSCLoc API'` в `Windows/Start`. |
| M | `Windows/Main/MainPage.jsx:201`, `TopBar.jsx:96-99`, `AppStateService.js:32`, `App.jsx:431-433` | BG3-концепт «оригинальный UUID» протянут через 4 слоя. |
| M | `TopBar.jsx:195-197`, `App.jsx:68-73`, `Core/Services/XmlService.js` | Импорт и экспорт Larian XML показываются и для MSC. |
| M | `ProjectService.js:29-31,140-143,155`; `Shared/helpers/projectShape.js:105` | Распознавание ошибок .NET и имя по умолчанию `'BG3 Mod Translation'`. |
| M | `App.jsx:22-23,227-231,314-332`; `AppStateService.js:37-40,65-79` | Поток установки .NET живёт в глобальном App. |
| M | `Windows/Main/utils/useMainTable.js:163-172,381-449,469-489`; `MainTable.jsx:295-327,345-369,395-431` | MSC-«свои строки» (`_custom`, разбор префикса `custom:` повторён 6 раз) внутри общего хука и таблицы. |
| L | `Windows/Start/StartPage.jsx:39-47`, `utils/useDragAndDrop.js:9`, `DropZone.jsx:12`, `ProjectService.js:210` | По умолчанию `.pak/.zip/.rar` и `ExampleMod.pak` — дефолт BG3 в 4 местах. |
| L | `Core/Update/helpers/InstallProgressPanel.jsx:50`, `globals.css:240-248` | Кейфреймы `bg3_installShimmer` и `bg3_pendingSlide` в общем апдейтере. |
| L | `Shared/helpers/logger.js:9`, `AuthService.jsx:26`, `index.html:10` | Имена `bg3-ultima` и `BG3 ULTIMA` в общем коде. |
| L | `MainPage.jsx:204-205` | Комментарий «словарь — BG3-only… никогда не появится для MSC», но у MSC `features.dictionary: true` (`Games/mysummercar/game.js:17`). |

**Как может выглядеть плагин игры** (подробнее в §3): `Frontend/games/<id>/index.js` экспортирует объект с `meta`, `features`, `locales` и необязательными слотами `IntegrationPanel`, `ModInfoFields`, `EditorToolbarActions`, `PackOptions`, `EditorFilters`, а также функциями `validatePack`, `sanitizeModName`, `defaultProjectName`, `classifyError`. Общий код спрашивает плагин (`game.IntegrationPanel && <game.IntegrationPanel/>`) и не сравнивает id.

### 2.3. Состояние, эффекты, гонки

**H — сервисы вызывают `useLocale()` выше `LocaleProvider`, поэтому их уведомления всегда на русском.** `useProjectManager` и `useXml` вызываются в `App` (`App.jsx:63-73`), а `<LocaleProvider>` рендерится ниже, в JSX этого же `App` (`:234`). `useLocale()` внутри `ProjectService.js:43` и `XmlService.js:22` получает значение контекста по умолчанию, то есть `ru` (`LocaleProvider.jsx:21`). При `appLanguage: 'en'` тосты «Проект сохранён», «Ошибка упаковки», «XML импортирован» и т. д. остаются на русском. `App` и сам вынужден вручную вычислять язык (`:99`, `:147`, `:224-225`).
*Исправление:* поднять `LocaleProvider` (и `SettingsProvider`, из которого он берёт язык) в `main.jsx`, выше всех сервисов.

**H — dirty-флаг сбрасывается при скролле, и смена целевого языка теряется без предупреждения.** `handleChangeTargetLanguage` ставит `setHasUnsavedChanges(true)` (`ProjectService.js:335-342`), но `targetLanguage` не входит в fingerprint. Любой следующий вызов `setTranslations` пересчитывает `hasUnsavedChanges = fingerprint !== saved` (`:77-84`). Через 400 мс после прокрутки таблицы `persistView` вызывает `setTranslations` (`useMainTable.js:232-251`); `_view` из fingerprint исключён (`Shared/helpers/fingerprints.js:19`), поэтому флаг становится `false`. В итоге: пользователь сменил язык, прокрутил таблицу, закрыл окно — `TitleBarCore.jsx:60-66` не спрашивает о сохранении.
*Исправление:* dirty-флаг через счётчик ревизий (`revision !== savedRevision`), который увеличивается при любом пользовательском изменении (включая язык). `_view` вынести из `translations` в отдельное состояние вида.

**M — гонка при сохранении.** `handleSaveProject` (`ProjectService.js:231-235`) после `await projectsApi.save` фиксирует снимок `translations` из замыкания (версия на момент клика). Правки, сделанные во время сохранения, остаются, но флаг «не сохранено» сбрасывается до следующего нажатия клавиши. Исправление то же: ревизии.

**M — гонки при смене игры.** `checkDeps` и `refreshGameIntegration` (`AppStateService.js:126-155`) пишут результат без проверки, что `gameId` всё ещё текущий, а эффект в `App.jsx:168-175` не отменяет устаревший запрос. При быстрой смене MSC → BG3 ответ MSC может прийти позже и перезаписать состояние. Кроме того, `depsStatus` предыдущей игры виден в новом рабочем пространстве, пока не придёт новый ответ: у BG3 на мгновение отображаются инструменты MSC в `ToolStatusWidget`. Если `!res?.success` (`:129`), устаревшие данные остаются навсегда. `dictionaryApi.setGame(gameId)` (`App.jsx:173`) переключает глобальное состояние бэкенда без подтверждения.
*Исправление:* хранить `{gameId, data}` и отбрасывать ответы с чужим `gameId`, а лучше — состояние по ключу `gameId` в плагине.

**M — эффекты с `eslint-disable react-hooks/exhaustive-deps`, 13 штук:** `App.jsx:112,118,141,160,174`; `ValidationService.js:143`; `useMainTable.js:79`; `StartPage.jsx:132`; `useDragAndDrop.js:73`; `AuthPage.jsx:82`; `AiPage.jsx:95`; `TutorialCore.jsx:156`; `Core/Animations/helpers/useTransition.js:72`. Ещё 3 штуки `set-state-in-effect`: `ProjectEditModal.jsx:40`, `ProjectInitModal.jsx:70,89`. Большинство — «синхронизация состояния эффектом»: сброс валидации по `projectLoadCounter`, закрытие панелей по `isLoadingProject`, автозагрузка обновления по статусу. Их лучше делать в обработчиках событий или в reducer. Комментарий `useTransition.js:17-19` («никогда не вызываем setState в эффекте») противоречит `:62`.

**M — горячая точка рендера при вводе.** Каждое нажатие в ячейке вызывает `setTranslations`, и происходит следующее:
- (a) `buildTranslationsFingerprint` делает `Object.entries` → `JSON.stringify` значений → сортирует все ключи через `localeCompare` (`fingerprints.js:15-24`), то есть O(n log n) на символ;
- (b) перерисовывается весь `App` → `MainPage` → `SideBar` (memo пробивается пропсом `translations`), `AutoTranslatePanel`, `MainTable`;
- (c) `useMainTable` пересчитывает `totalCount` и `visibleTranslatedCount` по всем строкам (`:186-207`, `:345-348`), а при активном поиске — и `filteredStrings`;
- (d) `useKeyboardShortcuts` переподписывается: у `handleSaveProject` в deps стоит `translations` (`ProjectService.js:239,345`).
*Исправление:* стор переводов вне React (`useSyncExternalStore` с подпиской на строку), dirty-флаг по ревизии, счётчики считать инкрементально.

**M — `MainTable.jsx:394-432,434-474` — `components={{ Footer: () => …, EmptyPlaceholder: () => … }}` и `itemContent` объявлены прямо в рендере.** Virtuoso получает новые типы компонентов на каждый рендер и пересоздаёт Footer и Placeholder. `useCallback(selectFilter, [table])` (`:72-85`) бесполезен: `table` — новый объект на каждом рендере.

**M — профиль на StartPage перерисовывает страницу на каждом кадре анимации.** `StartProfilePanel.jsx:65-76` через `ResizeObserver` → `onHeightChange` → `setProfileHeight` в StartPage (`StartPage.jsx:91,263`). Пока длится анимация (460 мс), вся StartPage с сеткой карточек перерисовывается каждый кадр, только чтобы сдвинуть ряд кнопок. Это следствие абсолютного позиционирования (см. 2.4).

**M — четыре независимых экземпляра `useUpdater()`:** `App.jsx:80`, `UpdateAvailableModal.jsx:18`, `UpdateInstallingModal.jsx:21`, `Core/Update/UpdateStatusCard.jsx:28`. Каждый подписывается на IPC и вызывает `getState`. Нужен `UpdaterProvider`.

**M — мёртвое и рудиментарное состояние в `AppStateService`:**
- `currentView` (`:34`) всегда `'projects'` (все вызовы `setCurrentView('projects')`), поэтому `showProjects` равен `!isEditorView` (`App.jsx:179`);
- `dotnetModalCompleted` (`:38`) пишется, но нигде не читается;
- `dotnetInstallModalOpen` (`:37`) никогда не становится `true` (нет ни одного `setDotnetInstallModalOpen(true)`), поэтому `DotNetInstallModal` и `handleDotNetLater` недостижимы;
- `appState.showDotNetModal` (`:40`) тоже никогда не `true` (реально работает только `project.showDotNetModal`);
- `primeDepsModal` (`:116-119`) никем не используется;
- `onRefreshIntegration` передаётся в StartPage (`App.jsx:397`), но не деструктурируется (`StartPage.jsx:63-82`);
- `onTutorialComplete={appState.handleTutorialComplete}` (`App.jsx:388`) — такого поля в `AppStateService` нет, поэтому проп всегда `undefined`, а `StartPage.jsx:180` вызывает пустоту.

**L — эффект закрытия панелей при загрузке проекта (`App.jsx:107-113`).** `isProfileOpen` и `isDictionaryOpen` относятся к редактору. Пусть они живут в MainPage: при размонтировании редактора они сбросятся сами.

**L — `SettingsPage` монтируется условно (`App.jsx:287-296`).** При закрытии компонент размонтируется сразу, и exit-анимация `ModalCore` через `useTransition` не проигрывается.

**L — `setTimeout` без очистки:** `MainPage.jsx:189,197` (запуск туториалов), `AuthPage.jsx:88,91`, `TranslationService.js:235`, `ProjectEditModal`/`ProjectInitModal`. При размонтировании до срабатывания таймер вызовет `setState` на размонтированном компоненте.

### 2.4. Хаки и обходные решения

**M — `App.jsx:55-60` + `:250` — MutationObserver на `document.body` ищет `[role="dialog"]`, чтобы спрятать название проекта в TitleBar.** Причина хака в слоях: TitleBar стоит в `z-[200]` (`TitleBarCore.jsx:88`), а модалки по умолчанию в z 100 (`ModalCore.jsx:63`). Поэтому TitleBar оказывается **над** модалками Settings, Pack, Confirm и т. п.: хлебная крошка видна и кликабельна при открытой модалке. Хак прячет только текст, кнопки остаются. Аналогично `LoadingOverlay` z-50 (`LoadingOverlay.jsx:23`) лежит под TitleBar: во время упаковки или загрузки можно нажать «Проекты» и закрыть проект.
*Исправление:* единая лестница z-index в токенах (titlebar < overlay < modal < toast). Модалки рендерятся под TitleBar, а TitleBar на время модалки получает `inert` или блокировку. Тогда MutationObserver не нужен.

**M — `z-index` без системы.** `Core/Styles/theme.js:59-68` объявляет лестницу `Z`, но её не импортирует ни один файл. Фактические значения:

| Значение | Где |
|---|---|
| 50 | LoadingOverlay |
| 100 | ModalCore по умолчанию, AuthPage-оверлей (`App.jsx:299`) |
| 150 | UpdateAvailable |
| 200 | TitleBar, EULA, UpdateInstalling, Dropdown, Tutorial (`TutorialCore.jsx:179,244`), LanguageDropdown, тултип SideBar (`SideBar.jsx:171`) |
| 250 | DotNetInstall |
| 260 | Dependency |
| 300 | DotNetMissing, NotifyCenter |
| 9999 | тосты (`notifyToastStack.jsx:92`), CopyChip (`CopyChip.jsx:53`) |

Туториал (200) находится на одном уровне с TitleBar и EULA, поэтому порядок определяется положением в DOM.

**M — два параллельных протокола «клик вне»:** мутация события `e.nativeEvent._layerConsumed = true` (`StartLauncherRail.jsx:46`, `ModalCore.jsx:90`, `notifyCenter.jsx:102`, `StartProfilePanel.jsx:49`) и атрибуты `data-floating-layer` / `data-dropdown-portal` (`StartProfilePanel.jsx:52,80`, `ToolStatusWidget.jsx:87,182`, `MscIntegrationPanel.jsx:89,193`, `DropdownCore.jsx:43,77`). Ещё 9 отдельных `document.addEventListener('mousedown')`. Esc обрабатывается в 5 местах по-разному; `ModalCore` не закрывается по Esc и не держит фокус внутри.
*Исправление:* `LayerProvider` со стеком слоёв: верхний слой получает outside-click и Esc, есть focus trap, остальные слои `inert`.

**M — раскладка рабочего пространства построена на абсолютном позиционировании с измерением высоты.**
- `StartLauncherRail.jsx:14-16,40,51`: `top: calc(20px + ${profileHeight}px + 8px)`, высота профиля меряется через `ResizeObserver`.
- `StartProfilePanel.jsx:19-24,81-85`: невидимый «призрачный» div `GHOST_HEIGHT_IN='482px'` / `GHOST_HEIGHT_OUT='262px'` нужен только чтобы туториал знал, куда навести подсветку.
- Анимация превращения кнопки в панель сделана через `max-height: 660px` (`StartProfilePanel.jsx:195`, `MscIntegrationPanel.jsx:259`) и задержки 120/150/180/200/230 мс в inline-стилях, скопированных между двумя файлами.
*Исправление:* боковая панель в обычном flex-потоке. Анимация открытия через `grid-template-rows: 0fr→1fr` (уже используется в `AutoTranslatePanel`). Подсветка туториала по реальному элементу.

**M — обходы, связанные с backdrop-filter (`.serena/memories/decisions/backdrop-filter-ghost-artifact.md`).** Фикс сделан точечно, только в `ProjectCard` и `StartIconButton`; общее правило памяти («не вешать backdrop-filter на часто перерисуемые элементы») не применено. Сейчас около 50 мест с `backdrop-blur`:
- крупные слои: `SideBar.jsx:61` (вся колонка `backdrop-blur-2xl`), `TopBar.jsx:128` (`backdrop-blur-2xl`), тулбар внутри редактора `MainTable.jsx:156`, `ProjectsSeparator.jsx:23`, `Footer.jsx:13`, `TitleBarCore.jsx:88`, `HomePage.jsx:87`, `GameCard.jsx:67`;
- `ModalCore.jsx:98-102`: полноэкранный `backdropFilter: blur(10px)` на оверлее плюс `backdrop-blur-2xl` на панели (`:117`); то же с двойным размытием в `LoadingOverlay.jsx:26-31`;
- `Config/modelTiers.config.js:22-63`: `backdrop-blur-xl` прямо в конфиге карточек моделей.
Комментарий `WorkspaceBackdrop.jsx:32-36` объясняет маску «стеклянным размытием карточек», которого после фикса уже нет.
*Исправление:* в новой дизайн-системе стеклянный слой должен быть только сплошным полупрозрачным фоном (`--surface-*` с альфой), а размытие разрешать в одном месте — на оверлее модалки, и то лучше заменить затемнением.

**M — инлайн-стили вопреки правилу «Tailwind only»: 137 атрибутов `style={…}` в 57 файлах.** Больше всего в `MainTable.jsx` (9), `StartProfilePanel.jsx` (8), `TutorialCore.jsx` (6), `AuthPage.jsx` (6), `SideBar.jsx` (6), `MscIntegrationPanel.jsx` (5). Часть оправдана: динамический `width: ${progress}%`, `WebkitAppRegion`, позиции порталов. Часть — нет: статичные градиенты (`PageBackground.jsx:11-31`, `HomeBackground.jsx:10-31`, `WorkspaceBackdrop.jsx:84-87`, `MainPage.jsx:256`, `SideBar.jsx:69`), `transitionDuration: '400ms'` (`TopBar.jsx:147`, `MainTable.jsx:126,557`), `animationDelay` (`StartPage.jsx:304`, `DropZone.jsx:45`, `EmptyState.jsx:14`, `ProjectsSeparator.jsx:17`), `scrollbarGutter` (`StartPage.jsx:313`).
*Исправление:* статичное перенести в классы или токены; динамическое передавать через CSS-переменные (`style={{'--p': x}}` + класс `w-[var(--p)]`).

**L — магические числа раскладки:**
- `StartPage.jsx:245` (`useSmoothRowScroll(244)` = 220 + 24), `:312` (`max-h-[492px]`), `:315` (`auto-rows-[220px]`), шаги туториала `track: 400/550` (`:152,156`);
- `TopBar.jsx:67` (`MINS = [1000, 858, 770]`, `HYST = 40`);
- `TopBarButtons.jsx:29` (`OVERHEAD = 88` для скрытого замера ширины подписи);
- `MainPage.jsx:37-39` (350/480/600 мс);
- `TitleBarCore.jsx:44` (2500);
- `AuthPage.jsx:80,88,91` (380/320).

**L — `useSmoothRowScroll.js:89-127` перехватывает колесо мыши в сетке проектов (`preventDefault`) и императивно пишет `mask-image`.** Нестандартный скролл ломает ожидания пользователей тачпада и мешает доступности. В новой раскладке он не нужен: сетка просто скроллится вместе со страницей.

**L — `WorkspaceBackdrop.jsx`:** SVG `feTurbulence` + `feDisplacementMap` для «рваного края», `willChange: 'transform'` и параллакс через прямую запись в DOM (`StartPage.jsx:103-112`). Эффектно, но хрупко. Для «стабильно и без хаков» лучше готовая маска (PNG/WebP с альфой) или градиент.

### 2.5. Дизайн-система

Сейчас её фактически нет: есть палитра `surface-0…4` (`tailwind.config.js:13-19`) и три примитива. Всё остальное — произвольные значения в классах.

**H — `ModalCore.jsx:117` и `LoadingOverlay.jsx:31`: класс `bg-surface-2/98` не генерируется.** Проверено по собранному CSS: 98 нет в шкале прозрачности. Панели **всех** модалок и лоадера сейчас без заливки — только `backdrop-blur-2xl` и рамка. Правило `project.md` прямо называет этот случай «silently broken».

**M — другие классы, которые не генерируются (проверено по собранному CSS):**
- `hover:bg-red-500/12` (`Windows/Start/StartPageButtons.jsx:16`);
- `w-13 h-13` (`DropZone.jsx:62`, подпёрто inline-стилем `52px` на `:63`);
- `w-4.5 h-4.5` (`Core/Buttons/helpers/ButtonIcon.jsx:21`, размер `xl`);
- `duration-400` (`Windows/Main/components/SidebarFieldWrapper.jsx:63`);
- `border-current/40` (спиннер `loading` в `ButtonCore.jsx:159`).
Динамический класс `via-white/[${topBorderOpacity}]` (`ModalCore.jsx:118`) работает только потому, что `0.12` и `0.14` случайно встречаются где-то ещё буквально.
*Исправление:* добавить в CI проверку `npx tailwindcss … --content` с поиском неизвестных классов (или `eslint-plugin-tailwindcss`) и запретить интерполяцию в именах классов.

**M — правило прозрачности в `project.md` устарело.** В Tailwind 3.4.19 шкала включает 15/35/45/55/65/85 (`/85` используется повсюду, `opacity-55` в `GameCard.jsx:31`), а в правилах перечислены только «0,5,10,20,25,…». Правило вводит в заблуждение в обе стороны.

**M — токены продублированы и не используются.**
- `Core/Styles/theme.js:11-17` (`SURFACE`) дублирует `tailwind.config.js:13-19`.
- Из `theme.js` используются только `DURATION` и `EASING` (в `animationsPresets.js:1`); `RADIUS`, `SHADOW`, `Z`, `SURFACE` не импортирует никто.
- Фон окна `#0f0f13` (`Backend/main.js:94`, `handlers/index.js:36`, правила) не совпадает с `surface-0 #09090b` у `body` (`globals.css:14`), отсюда вспышка другого оттенка при старте и ресайзе.

**M — масштаб разнобоя (подсчитано по `Frontend/`):**
- 19 разных произвольных размеров шрифта `text-[Npx]` (8, 8.5, 9, 9.5, 10, 10.5, 11, 11.5, 12, 12.5, 13, 13.5, 14, 15, 16, 17, 18, 20, 22);
- 29 разных `white/[0.xx]`;
- 82 разных произвольных `shadow-[…]`;
- 60 разных hex/rgba-литералов;
- 21 вариант скруглений (включая `rounded-[20px]`, `rounded-[3px]`).
В `tailwind.config.js` определены `fontSize.fluid-*` (`:21-27`) и `screens.hd/fhd/qhd/uhd` (`:28-33`), но ни один класс не используется.

**M — кнопки.** `ButtonCore` (12 вариантов) используется 38 раз, а сырых `<button>` 169. Тулбар редактора целиком на самописных кнопках с копипастой классов: `TopBarButtons.jsx:69-187` (`PackButton`, `SettingsButton`, `IconButton`, `Export`, `Import`, `OpenFolder`); то же в `MscIntegrationPanel.jsx:288-325`, `MscIntegrationCards.jsx:82-107`, `ExpandedProfileContent.jsx:103-133`, `ExpandedProfileEditor.jsx:51-66`. `ButtonIcon` используется в 2 файлах. Квадратная кнопка 48 px существует в двух версиях (`StartIconButton` и копия в `ToolStatusWidget`).

**M — выпадающие списки и поповеры.** `DropdownCore` используется в 2 файлах, у `LanguageDropdown` (165 строк) своя реализация портала и outside-click, у `TargetLanguagePill`, `NotifyCenter`, `ToolStatusWidget`, `MscIntegrationPanel`, `DictionaryPanelButtons` свои поповеры. Позиционирование вычисляется вручную через `getBoundingClientRect` и закрывается на любом скролле (`DropdownCore.jsx:46`).

**M — модалки.** `ModalCore` принимает 26 пропсов стилизации (`:51-82`, `overlayGradient`, `overlayBlur`, `panelShadow`, `topBorderOpacity`, `extraGradient`…), то есть это не примитив, а набор настроек. Нет Esc, нет focus trap, `aria-label="Закрыть"` зашит (`:144,159`). `zIndex` передаётся числом вручную (см. 2.4).

**M — анимации в трёх системах одновременно:**
- (1) Tailwind `animation`/`keyframes` (`tailwind.config.js:34-95`): 11 анимаций, используются 2 (`animate-shimmer`, `animate-complete-in`), остальные 9 мертвы, хотя `project.md` предписывает именно их;
- (2) 20+ `@keyframes` в `globals.css:138-263`, часть вызывается через `animate-[name_…]` и inline `animation:` (`ToolStatusWidget.jsx:215` берёт `notify-center-in` из уведомлений);
- (3) WAAPI-движок `Core/Animations/*` (используется только `ModalCore` и `AiModelCard`).
Имя `shimmer` объявлено и в Tailwind (`-150%→500%`), и в `globals.css:138-141` (`-200%→500%`); побеждает глобальное, поэтому значение в конфиге фиктивное. `useTransition` (`Core/Animations/helpers/useTransition.js:31`) совпадает по имени со встроенным `React.useTransition`.

**M — шрифт.** `index.html:7-9` грузит IBM Plex Sans с Google Fonts с весами 300/400/500/600, а в коде есть `font-bold` (41 раз) и `font-black` (6). Онлайн браузер синтезирует фальшивый жирный, офлайн всё падает на Segoe UI. Подробнее в 2.7.

**Что заменить токенами (предложение):**
- `tokens.css` с CSS-переменными:
  - `--color-bg`, `--color-surface-1..4`, `--color-border-subtle/default/strong`, `--color-text-primary/secondary/muted/disabled`;
  - семантика `--color-accent`, `--color-success/warning/danger/info` (+ `-soft` для фона и `-border`);
  - игровой акцент `--game-accent`, который ставится на `<html data-game="bg3">`;
  - `--radius-sm/md/lg/xl`, `--shadow-1/2/3`, `--z-titlebar/sidebar/popover/overlay/modal/toast`, `--dur-fast/base/slow`, `--ease-standard/enter/exit`.
- `tailwind.config.js` превращается в тонкий слой: `colors: { surface: { 1: 'rgb(var(--surface-1) / <alpha-value>)' } }` и т. д. Произвольные `[0.06]` заменяются на именованные `border-subtle`, `bg-hover`.
- Типографическая шкала из 6 ступеней: `text-caption` 11, `text-label` 12, `text-body` 13, `text-body-lg` 14, `text-title` 17, `text-display` 28–36 (вместо 19 произвольных значений).
- Примитивы: `Button`, `IconButton`, `Surface`/`Panel`, `Card`, `StatusPill`, `Badge`, `Input`, `Textarea`, `Select`, `Popover`, `Menu`, `Tooltip`, `Modal`, `ConfirmDialog`, `Drawer`, `Tabs`, `Toggle`, `SegmentedControl`, `ProgressBar`, `Spinner`, `EmptyState`, `Section`. Варианты задаются через `cva`-подобную таблицу в одном файле на примитив.

### 2.6. i18n

**Положительное:** `ru.js` и `en.js` синхронны: 639 ключей в каждом, ключей «только в одном языке» и расхождений типов нет (проверено скриптом).

**H — тосты сервисов всегда на русском** (см. 2.3, `ProjectService.js:43`, `XmlService.js:22`).

**M — захардкоженные строки (71 строка с кириллицей вне `Locales/`):**
- Видимые в UI: `Shared/notifications/notifyCenter.jsx:116,157,163,173,186` (заголовок «Уведомления», «Нет уведомлений», «Очистить все» — весь центр уведомлений не переводится); `Shared/helpers/time.js:19-22` («только что», «мин. назад»); `MainTable.jsx:220` («Все» в лимите строк); `SideBar.jsx:83` («Translation Tool»); `TopBarButtons.jsx:192,203` («XML», «TOOLS»); `LoadingOverlay.jsx:16-17`; `ModalConfirm.jsx:62` («Отмена»); `Windows/Start/utils/formatDate.js:10` (`'ru-RU'` при любом языке).
- Ошибки, которые доходят до UI: `AuthService.jsx:82,86`, `ValidationService.js:10-14` (метки полей).
- aria-label и title: `ModalCore.jsx:144,159`, `TitleBarButtons.jsx:25,28,31`, `StartPageButtons.jsx:14-15,28-29` (комментарий `:6-7` прямо говорит «i18n… low-value»), `StartProfilePanel.jsx:145,185`, `EditorProfilePanel.jsx:45,60,82`, `UserStatusCard.jsx:41`, `MainPageButtons.jsx:15`, `notifyToastItem.jsx:104`.
- Конфиги с русским текстом: `Config/autoTranslation.config.js:27-76` (описания моделей и режимов), `Config/dictionaryCategories.constants.js:32-42`, `Config/settingsTabs.config.js:14` (подпись перекрывается `t.settings.tabs`, но fallback русский), `Config/tiers.constants.js:15-19` (`TIER_LABELS` нигде не используется).
- `index.html:2` `lang="en"`, а интерфейс по умолчанию русский.

**M — структура словарей.** Один плоский файл на язык (779/773 строки, 29 секций). В нём перемешаны общие секции и игровые: `integration` (MSC), `dotnet` и `xml` (BG3), `customStrings` (MSC). 30 значений — функции, поэтому словарь нельзя сериализовать или выгрузить переводчику. Для плагинов игр нужна возможность подмешивать свою секцию.
*Исправление:* `locales/{ru,en}/{common,shell,projects,editor,settings,updates,auth}.js` и `games/<id>/locales/{ru,en}.js`, которые реестр сливает в `t.game.*`. Функции заменить шаблонами `{count}` с маленьким `format(t.key, vars)`.

**L — защитные fallback на английском.** `TutorialStartPage.jsx:24-55`, `TutorialWelcome.jsx`, `TutorialCore` используют `t.tutorialStartPage?.stepDrop?.title || 'Drop Zone'` (23 случая), хотя ключи существуют. Если ключ пропадёт, в русском интерфейсе всплывёт английский текст. То же в `HomePage.jsx:101` (`t.common?.clear || 'Clear'`, хотя `common.clear` есть).

**L — около 50 ключей, похоже, не используются** (эвристика с учётом динамического доступа; проверить перед удалением): `pack.step1/2/3.*`, `pack.subtitlePre/Post`, `pack.warningTitle/Subtitle`, `editor.authRequired*`, `editor.premiumRequired*`, `editor.dictionaryBlocked*`, `editor.packRequired*`, `editor.noStrings*`, `editor.bookmarksLabel`, `projects.title/collapseProfile/launcherExpand/launcherCollapse/unsupportedExt*`, `games.open/current`, `games.cards.*.desc`, `deps.notif*`, `deps.updateNotif*`, `deps.statusInstalled`, `integration.collapse/toolsEmpty/patcherInstalledSub`, `customStrings.title/hint/sourceLabel/translationLabel/translationPlaceholder`, `updates.modal.availableTitle/Body`, `common.edit/or/checkInternet`, `auth.connectionError`, `eula.appName`.

### 2.7. Производительность и стабильность

**H — нет ни одного Error Boundary.** Поиск по `ErrorBoundary`, `componentDidCatch`, `getDerivedStateFromError` даёт 0 результатов. Любое исключение при рендере (например, неожиданная форма `modInfo` от бэкенда) оставляет пустое окно без выхода, кроме перезапуска. Несохранённые переводы при этом теряются.
*Исправление:* boundary на уровне оболочки (экран «что-то пошло не так» с кнопкой «Сохранить и перезапустить») и отдельный boundary на каждую страницу и панель плагина.

**M — изображения игр слишком тяжёлые:**

| Файл | Размер | Разрешение | Где показывается |
|---|---|---|---|
| `Frontend/Games/mysummercar/Images/Title_MSC.png` | 4.26 МБ | 1620×2160 | карточка шириной около 240 px |
| `Frontend/Games/mysummercar/Images/Back_MSC.png` | 1.73 МБ | 1280×720 | фон с opacity 0.45 |
| `Frontend/Games/bg3/Images/Title_BG3.png` | 1.15 МБ | 600×900 | карточка |
| `Frontend/Games/bg3/Images/Back_BG3.jpg` | 617 КБ | 1920×1080 | фон |

Итого около 7.8 МБ. HomePage декодирует оба постера сразу; один декодированный 1620×2160 RGBA — около 14 МБ памяти.
*Исправление:* WebP или AVIF при 2× от размера показа (постер 480×720 ≈ 60–120 КБ, фон 1920×1080 q70 ≈ 150–250 КБ); `loading="lazy"`, `decoding="async"`.

**M — `public/` попадает в инсталлятор.** `public/1_Welcome.png … 5_Settings.png` и `Promo.png` (около 12.9 МБ, скриншоты для README) Vite копирует в `dist/`, а `package.json` → `build.files` включает `dist/**/*`. Плюс `public/icons.svg` — остаток шаблона, на него никто не ссылается.
*Исправление:* перенести в `docs/images/` и поправить ссылки в `README.md:3,46-66`.

**M — внешний Google Fonts в офлайн-десктопе (`index.html:7-9`).** Каждый запуск делает сетевой запрос к сторонним серверам; офлайн получаем FOUT и другой шрифт; CSP нет (`Backend/main.js:19-20` глушит предупреждения о безопасности).
*Исправление:* положить woff2 (400/500/600/700, кириллица и латиница) в `Frontend/Assets/fonts`, подключить `@font-face` с `font-display: swap`; добавить CSP-мету `default-src 'self'`.

**M — полноэкранный SVG-шум и фильтры.** `feTurbulence numOctaves=4` + `mix-blend-overlay` на весь экран в трёх местах: `PageBackground.jsx:23-28`, `HomeBackground.jsx:22-27`, `MainPage.jsx:257-260`. Плюс `blur-[120px]` на блоке 800×500 (`PageBackground.jsx:22`, `HomeBackground.jsx:21`). Всё это перерисовывается при каждой анимации над ними (выезд панелей редактора, скролл). Фиксированные `id` фильтров (`startNoise`, `homeSelectNoise`, `mainNoise`) — риск коллизий.
*Исправление:* тайл шума 128×128 WebP как `background-image`, свечение — радиальным градиентом.

**M — минимальный размер окна зависит от масштаба экрана.** `Backend/main.js:77-87`: `minWidth = 1366 / scaleFactor`, при 150 % это около 911 CSS px. Новая раскладка (боковая панель + правая панель + редактор с левой колонкой 350 px) должна работать от ~910×510. Пороги TopBar (1000/858/770) уже упираются в эту ширину.

**L — `useAppVersion.js:3` импортирует `package.json` целиком** (включая конфиг electron-builder) в бандл рендерера, только ради начального значения до ответа `appWindow.getVersion()`. Начальное значение лучше подставить при сборке: `define: { __APP_VERSION__: JSON.stringify(pkg.version) }` в `vite.config.js`.

**L — `vite.config.js:30-33`: `usePolling: true, interval: 300`** — заметная нагрузка на CPU в dev-режиме. Нужно только при работе с сетевых дисков или WSL; для Windows-only проекта стоит включать через переменную окружения.

**L — несогласованность конфигов.** `postcss.config.js` написан на CommonJS, `tailwind.config.js` — на ESM (`export default`), `type: module` в `package.json` нет; работает только благодаря jiti в Tailwind. `eslint.config.mjs:7` игнорирует `'backend'` в нижнем регистре, хотя папка называется `Backend`, поэтому бэкенд линтится с браузерными глобалами и ESM-парсером.

### 2.8. Мёртвый код, неиспользуемые экспорты, именование

- **Файлы, которые нигде не импортируются:** `Frontend/UI/Input/InputCore.jsx`, `Frontend/UI/Input/InputTextarea.jsx`, `Frontend/Optimization/cache.js`, `Frontend/Core/Animations/helpers/useMicroInteraction.js`.
- **Недостижимый код:** `UI/Modal/DotNetInstallModal.jsx` (флаг открытия никогда не `true`, см. 2.3).
- **Ассеты без ссылок:** `Frontend/Assets/hero.png`, `Frontend/Assets/icon.ico` (сборщик берёт `build/icon.ico`), `public/icons.svg`.
- **Неиспользуемые экспорты:**
  - `API/gameIntegration.js` `setPath`; `API/ollama.js` `stopServer`; `API/settings.js` `setMethod`, `setProxyPool`, `setProxyConfig`, `clearProxyPool`;
  - `Config/languages.constants.js` `getLanguageFolder`, `getLanguageNativeLabel`; `Config/modelTiers.config.js` `FALLBACK_MODEL_TIER`; `Config/settings.constants.js` `DEFAULT_OLLAMA_MODEL`; `Config/tiers.constants.js` `TIER_LABELS`;
  - `Core/Animations/animationsPresets.js` `fadeIn`, `fadeOut`, `slideDown`, `slideInRight`, `slideOutRight`, `scaleIn`; `animationsEngine.js` `prefersReducedMotion`;
  - `Core/Update/helpers/installProgress.js` `INSTALL_ANIM_MS`, `HOLD_AT_100_MS`, `FINALIZE_RETRY_MS` (используются только внутри файла);
  - `Games/registry.js` `isValidGameId`; `Locales/LocaleProvider.jsx` `SUPPORTED_LOCALES`;
  - `Core/Styles/theme.js` `SURFACE`, `RADIUS`, `SHADOW`, `Z`.
- **Мёртвые CSS-классы и кейфреймы в `globals.css`:** `.glass-panel-deep` (`:50-53`), `.app-fade-in` + `appFadeIn` (`:81-83`, `:193-196`), `.inner-glow` (`:115-117`), `.glass-shimmer-top` (`:120-131`), `@keyframes bg3_pendingSlide` (`:240-243`). Комментарий-шапка `:5-10` («every surface… subtle blur») противоречит решению о backdrop-filter.
- **Мёртвый конфиг Tailwind:** 9 из 11 `animation`, все `fontSize.fluid-*`, все `screens.*`.
- **Устаревшие комментарии:** `App.jsx:345-348`; `AppStateService.js:12-15` (про `Core/hooks/useAppState.js`); `StartPage.jsx:28-37,51-62` (JSDoc без половины пропсов, «Top-left drawer / Top-right info»); `ToolStatusWidget.jsx:6` («Top-right status pill»); `WorkspaceBackdrop.jsx:32-36`; `MainPage.jsx:204-205`; `useMainTable.js:491-492` (строка комментария продублирована); `notifyToastStack.jsx:13-15`.
- **Именование:**
  - хук `useTranslationSettings` в файле `SettingsService.js`; `useAutoTranslation` в `TranslationService.js`; `useAutoTranslateModePicker` в `AutoTranslateService.js`; `usePackValidation` в `ValidationService.js`; `useTutorialTrigger` в `TutorialService.js`. Суффикс «Service» у React-хуков вводит в заблуждение;
  - в `notifications/` файлы в camelCase, а React-компоненты рядом в PascalCase;
  - папки в разном регистре: `Utils/dom` и `Utils/Keyboard`;
  - `Windows/` для страниц, хотя это не окна Electron;
  - `StartPage` одновременно «рабочее пространство» (UI), «projects» (`currentView`) и «workspace» (комментарии).

---

## 3. Целевая структура фронтенда

### 3.1. Принципы
1. **Оболочка не знает про игры.** Всё игровое подключается через плагин из реестра.
2. **Дизайн-система — нижний слой.** Она зависит только от токенов и ничего не знает о сервисах, IPC и игре.
3. **Фичи** (projects, editor, settings…) зависят от дизайн-системы, `platform` (IPC) и `shared`. Игровые плагины зависят от фич (используют их строительные блоки) и встраиваются в слоты, которые объявляет фича.
4. **Состояние живёт рядом с владельцем:** глобально только navigation, session, settings, auth, updater. Состояние редактора — в редакторе, состояние интеграции — в плагине игры.
5. Границы проверяет ESLint (`eslint-plugin-boundaries` или `no-restricted-imports` по зонам).

### 3.2. Дерево папок

```
Frontend/
  main.jsx                      # createRoot → <AppProviders><AppShell/></AppProviders>
  app/                          # оболочка приложения
    AppProviders.jsx            # Settings → Locale → Auth → Updater → Game → ProjectSession → Layer
    AppShell.jsx                # TitleBar | Sidebar | <ActiveRoute/> | RightDock | OverlayHost | Toasts
    ErrorBoundary.jsx
    navigation/
      navigationReducer.js      # route: 'welcome'|'games'|'workspace'|'editor'; overlay: 'about'|null
      useNavigation.js
    boot/
      useBootFlow.js            # onboarding, EULA, welcome (из AppStateService)
      BootGate.jsx
    titlebar/                   # из Core/TitleBar (без UnsavedChangesModal внутри)
    sidebar/
      Sidebar.jsx               # сворачиваемая: 248 px ↔ 64 px, состояние в settings.general.sidebarCollapsed
      SidebarSection.jsx, SidebarItem.jsx, SidebarTooltip.jsx
      SidebarProfile.jsx        # один профиль вместо Start/Editor/AuthProfilePanel
      SidebarGameSwitcher.jsx   # текущая игра + точка статуса из plugin.useStatus()
      SidebarFooter.jsx         # версия, «Обновить», «О приложении»
    dock/
      RightDock.jsx             # правая колонка 320–360 px, сворачиваемая; рендерит plugin.IntegrationPanel
    overlays/
      OverlayHost.jsx           # модалки по ключу (unsaved, atp-access, deps, update, eula …)
      useOverlay.js
  design/                       # дизайн-система
    tokens/tokens.css           # CSS-переменные (цвета, радиусы, тени, z, длительности)
    tokens/index.js             # те же значения для JS (WAAPI)
    tailwind-preset.js          # подключается в tailwind.config.js
    primitives/                 # Button, IconButton, Surface, Card, Badge, StatusPill, Input, Textarea,
                                # Select, Popover, Menu, Tooltip, Modal, ConfirmDialog, Drawer, Tabs,
                                # Toggle, SegmentedControl, ProgressBar, Spinner, EmptyState, Section, Kbd
    layers/LayerProvider.jsx    # стек слоёв: outside-click, Esc, focus trap, inert
    motion/                     # бывш. Core/Animations (useEnterExit вместо useTransition)
  platform/                     # бывш. API/ (без изменений по сути; один файл на домен IPC)
  shared/                       # чистые хелперы, хуки без UI, константы (бывш. Shared, Utils, Optimization, часть Config)
  locales/
    LocaleProvider.jsx, format.js
    ru/{common,shell,projects,editor,settings,updates,auth,tutorial}.js
    en/{…}
  features/
    welcome/                    # бывш. Windows/Auth (AuthPage → WelcomeScreen, About)
    games/                      # экран выбора игры (бывш. Windows/Home)
    projects/                   # рабочее пространство: WorkspacePage, ProjectGrid, ProjectCard, DropZone,
                                # useProjectList, ProjectEditDialog, ProjectInitDialog
    editor/
      EditorPage.jsx
      session/                  # useProjectSession (данные + ревизии), translationsStore.js (useSyncExternalStore)
      table/                    # EditorTable, Row, useTableView, rowVisibility.js (ОДИН предикат видимости)
      toolbar/                  # EditorToolbar + слот plugin.EditorToolbarActions
      modinfo/                  # ModInfoPanel + слот plugin.ModInfoFields
      autotranslate/, dictionary/
      pack/                     # PackDialog-оболочка + слот plugin.PackOptions + общие проверки
      validation/               # validateCommon + plugin.validatePack
    settings/
    notifications/              # бывш. Shared/notifications (с i18n)
    updates/                    # UpdaterProvider + модалки апдейта
    tools/                      # общие блоки статуса инструментов: ToolRow, PathCard, IntegrationSection,
                                # useToolsStatus(gameId), DependencyDialog
    tutorial/                   # TutorialCore + сценарии; шаги объявляются рядом с фичей
  games/
    contract.js                 # JSDoc-typedef GamePlugin + defineGame() с дефолтами
    registry.js                 # GAMES, getGame(id), useActiveGame()
    bg3/
      index.js                  # defineGame({...})
      meta.js                   # id, name, developer, icon, fileTypes, accent
      assets/                   # title.webp, backdrop.webp
      locales/{ru,en}.js        # dotnet.*, xml.*, bg3.integration.*
      integration/Bg3IntegrationPanel.jsx
      editor/Bg3ModInfoFields.jsx (UUID), Bg3ToolbarActions.jsx (XML), validation.js, sanitize.js
      hooks/useDotnetRuntime.js, useXml.js
    mysummercar/
      index.js, meta.js, assets/, locales/
      integration/MscIntegrationPanel.jsx (+ cards), useMscIntegration.js
      editor/CustomStrings/ (customRows.js, AddCustomRowButton, фильтр «Свои»), ClassifierFilters.jsx
      pack/MscPackOptions.jsx (режим patch/replace, доставка game/zip, готовность)
```

### 3.3. Контракт плагина игры (фронтенд)

```js
// games/contract.js
/** @typedef {Object} GamePlugin
 * @property {string} id                              // совпадает с Backend/games/gameRegistry.js
 * @property {GameMeta} meta                          // name, developer, icon, fileTypes, accent, images
 * @property {{dictionary:boolean, classifier:boolean, customStrings:boolean,
 *             aiTranslate:boolean, modUuid:boolean, xmlExchange:boolean,
 *             packModes:boolean}} features
 * @property {{ru:object, en:object}} locales         // подмешиваются в t.game
 * @property {() => {level:'ok'|'warn'|'error', hint?:string}} [useStatus]   // точка в сайдбаре и доке
 * @property {React.ComponentType} [IntegrationPanel] // правая колонка рабочего пространства
 * @property {React.ComponentType} [ModInfoFields]    // поля в ModInfoPanel редактора
 * @property {React.ComponentType} [EditorToolbarActions]
 * @property {React.ComponentType} [EditorFilters]    // классификатор и «свои строки» у MSC
 * @property {React.ComponentType<{value, onChange}>} [PackOptions]
 * @property {(ctx) => ValidationIssue[]} [validatePack]
 * @property {(name:string) => string} [sanitizeModName]
 * @property {(modInfo, lang) => string} [defaultProjectName]
 * @property {(error:string) => ({kind:'runtime'|'deps', payload?:any} | null)} [classifyError]
 */
export const defineGame = (p) => ({ features: {}, locales: { ru: {}, en: {} }, ...p });
```

Общий код вызывает только слоты:

```jsx
const game = useActiveGame();
{game.IntegrationPanel && <RightDock><game.IntegrationPanel /></RightDock>}
{game.ModInfoFields && <game.ModInfoFields session={session} />}
```

После перехода в общем коде не должно остаться ни одного сравнения `=== 'mysummercar'` или `=== 'bg3'`. Это можно закрепить ESLint-правилом `no-restricted-syntax` на литералы id.

### 3.4. Оболочка и сворачиваемый сайдбар

- **Сайдбар** (слева, на всю высоту под TitleBar, в обычном flex-потоке):
  - логотип;
  - `SidebarProfile` (аватар, имя, тир; по клику раскрывается внутри сайдбара, а не отдельным плавающим блоком);
  - `SidebarGameSwitcher` (иконка или мини-арт текущей игры, точка статуса из `plugin.useStatus`; по клику поповер со списком игр или переход на «Выбор игры»);
  - навигация: «Рабочее пространство», «Редактор: <имя проекта>» (только если проект открыт, с точкой «не сохранено»), «Настройки»;
  - внизу: «О приложении», кнопка «Обновить», версия.
- Ширина 248 px в развёрнутом виде и 64 px в свёрнутом (тултипы у иконок). В редакторе по умолчанию свёрнут: при минимальной ширине окна около 911 px ему нужно место.
- `StartLauncherRail`, `StartIconButton`, `StartProfilePanel`, кнопки настроек в углах, а вместе с ними `profileHeight`, `ResizeObserver` и «призрачные» div исчезают.
- **TitleBar** остаётся тонкой полосой: перетаскивание окна, хлебная крошка, колокольчик, кнопки окна. Модалки рендерятся над всем, кроме кнопок окна; лестница z берётся из токенов.
- **RightDock** (справа в рабочем пространстве): постоянная сворачиваемая колонка 320–360 px вместо плавающей трансформирующейся кнопки. Содержимое — `plugin.IntegrationPanel`. Состояние «свёрнут» запоминается по каждой игре.

### 3.5. Панель интеграции для BG3 — что в неё положить (из того, что уже есть в бэкенде)

Строительные блоки общие с MSC (`features/tools`: `IntegrationSection`, `PathCard`, `ToolRow`, `StatusPill`).

1. **Среда .NET:** статус через `platform/dotnet.check()`. Обёртка уже есть (`API/dotnet.js:11`), но не используется. Кнопка «Установить» с прогрессом (`dotnet.onInstallProgress`). Это заменяет внезапную `DotNetMissingModal` и мёртвую `DotNetInstallModal`.
2. **Инструменты LSLib/Divine:** версия поставляемых `tools/BG3` (нужен лёгкий бэкенд-метод `checkDependencies()` в `Backend/games/bg3/index.js`; generic-роутер `dependencyHandlers.js` его подхватит).
3. **Папка игры:** детект через Steam по образцу `mysummercar/dll_utils/gamePath.js`. Нужна для `modpack/vanilla.js` (ванильная локализация как память переводов).
4. **Папки:** открыть workspace (`openModFolder('bg3')`), папку XML (`xml.openFolder`), папку модов Larian (`%LOCALAPPDATA%\Larian Studios\Baldur's Gate 3\Mods`).
5. **«Перевод сборок» (MO2):** выбор экземпляра и профиля MO2, статус последнего скана и сборки. Бэкенд `Backend/games/bg3/modpack/*` готов, IPC и preload ещё нет.

На бэкенде достаточно реализовать в BG3-модуле необязательные методы контракта `getGameIntegration()` и `checkDependencies()`: generic-роутеры `gameIntegrationHandlers.js` и `dependencyHandlers.js` уже маршрутизируют по `gameId`.

### 3.6. Порядок миграции (каждый шаг можно выпустить отдельно)
0. **Быстрые исправления без редизайна:** `bg-surface-2/98` → `/95` или `/[0.98]`; остальные несуществующие классы из 2.5; `LocaleProvider` выше сервисов; dirty-флаг по ревизии; Error Boundary; оптимизация изображений, вынос `public/`-скриншотов и локальный шрифт.
1. Токены и примитивы (`Button`, `IconButton`, `Surface`, `Popover`/`LayerProvider`, `Modal` с Esc и focus trap, лестница z). Удалить мёртвые анимации и CSS.
2. Оболочка: `AppProviders`, `navigationReducer`, `OverlayHost`, `UpdaterProvider`; разрезать `AppStateService`.
3. Реестр плагинов. Перенести ветки из таблицы 2.2 в `games/bg3` и `games/mysummercar`.
4. Сайдбар и RightDock. Удалить rail, профильные панели и угловые кнопки. Переписать шаги туториала: сейчас их 43 якоря `data-tutorial`, и `TutorialStartPage` ссылается на `profile-full`, `top-buttons`.
5. Редактор: `rowVisibility.js` (один предикат вместо пяти), стор переводов на `useSyncExternalStore`, `_view` вне `translations`, разрезать `useMainTable`/`MainTable`/`TopBar`, слоты плагина.
6. i18n по доменам и играм; убрать хардкод и fallback-литералы.

---

## 4. Файлы на удаление или слияние

| Действие | Файл(ы) | Основание |
|---|---|---|
| Удалить | `Frontend/UI/Input/InputCore.jsx`, `Frontend/UI/Input/InputTextarea.jsx` | Не импортируются. Если нужны, переписать как `design/primitives/Input`. |
| Удалить | `Frontend/Optimization/cache.js` | Не импортируется. |
| Удалить | `Frontend/Core/Animations/helpers/useMicroInteraction.js` | Не импортируется. |
| Удалить | `Frontend/UI/Modal/DotNetInstallModal.jsx` + `dotnetInstallModalOpen`, `handleDotNetLater`, `dotnetModalCompleted`, `appState.showDotNetModal` в `AppStateService.js` | Недостижимо. Логику .NET перенести в BG3-панель интеграции. |
| Удалить | `currentView`, `primeDepsModal` (`AppStateService.js:34,116-119`), пропсы `onRefreshIntegration` и `onTutorialComplete` (`App.jsx:397,388`) | Мёртвое состояние и мёртвые пропсы. |
| Удалить | `Frontend/Assets/hero.png`, `Frontend/Assets/icon.ico`, `public/icons.svg` | Ссылок нет. |
| Перенести | `public/1_Welcome.png`, `2_WorkSpace.png`, `3_Project Table.png`, `4_Tools.png`, `5_Settings.png`, `Promo.png` → `docs/images/` | Около 12.9 МБ README-скриншотов попадает в `dist` и инсталлятор. |
| Пережать | `Frontend/Games/*/Images/*` → WebP/AVIF нужного размера | 7.8 МБ → примерно 0.5 МБ. |
| Удалить из CSS | `globals.css`: `.glass-panel-deep`, `.app-fade-in` + `appFadeIn`, `.inner-glow`, `.glass-shimmer-top`, `bg3_pendingSlide`; дублирующие `shimmer`/`indeterminate` свести к одному источнику | Не используются или конфликтуют. |
| Удалить из конфига | `tailwind.config.js`: 9 неиспользуемых `animation`/`keyframes`, `fontSize.fluid-*`, `screens.hd/fhd/qhd/uhd` | Не используются. Шкалу заменить токенами. |
| Удалить экспорты | См. список в 2.8 (`API/settings.js` 4 функции, `animationsPresets` 6 пресетов, `theme.js` `SURFACE/RADIUS/SHADOW/Z`, `TIER_LABELS` и др.) | Нет потребителей. |
| Слить | `Windows/Start/components/PageBackground.jsx` + `Windows/Home/components/HomeBackground.jsx` → `design/primitives/Backdrop.jsx` (без `feTurbulence`) | Почти идентичны. |
| Слить | `StartProfilePanel.jsx` + `EditorProfilePanel.jsx` + `AuthProfilePanel.jsx` (+ `UserStatusCard.jsx`) → `app/sidebar/SidebarProfile.jsx` (+ welcome-вариант) | Три реализации одного профиля. |
| Удалить после сайдбара | `StartLauncherRail.jsx`, `StartIconButton.jsx` (паттерн переходит в `design/primitives/IconButton`), `utils/useSmoothRowScroll.js` | Заменяются оболочкой. |
| Слить | `ToolStatusWidget.jsx` + `MscIntegrationCards.jsx` (`ToolRow`, `Section`) → `features/tools/*`; `MscIntegrationPanel.jsx` → `games/mysummercar/integration/` | Дублирование конфигов статусов и `aggregate()`. |
| Разрезать | `UI/Modal/PackModal.jsx` → `features/editor/pack/PackDialog.jsx` (общая оболочка и проверки) + `games/mysummercar/pack/MscPackOptions.jsx` (режим, доставка, готовность через `useMscIntegration`) | Игровая ветка и прямые IPC-вызовы в UI. |
| Слить | `DotNetMissingModal.jsx` → блок «Среда .NET» в `Bg3IntegrationPanel` + тонкий `RuntimeRequiredDialog` по `plugin.classifyError` | BG3-специфика в оболочке. |
| Слить | `Windows/Main/MainPageButtons.jsx` (`SearchClearButton`) → `design/primitives/Input` (слот clear); `AutoTranslateButton` из `TopBarButtons.jsx` → `features/editor/table/` | Файлы «кнопок страницы» без смысла. |
| Слить | `TopBarButtons.jsx` (`PackButton`, `SettingsButton`, `IconButton`, `Import`, `Export`, `OpenFolder`) → `design/primitives/Button` + `IconButton` с вариантами | 5 самописных копий кнопки. |
| Слить | `Core/Dropdown/DropdownCore.jsx` + `UI/Language/LanguageDropdown.jsx` + поповеры `TargetLanguagePill`/`NotifyCenter` → `design/primitives/Popover`/`Select` | Четыре реализации порталов и outside-click. |
| Перенести | `Core/TitleBar/*` → `app/titlebar/`; `Core/Profile/*` → `features/welcome` или `app/sidebar`; `Core/Update/*` → `features/updates/`; `Core/Services/*` → в `features/*` и `app/*` по владельцу | Сейчас `Core` смешивает примитивы и фичи и нарушает собственные правила импорта. |
| Слить | `Core/Styles/theme.js` → `design/tokens/index.js` (генерируется из того же источника, что `tokens.css`) | Дублирование палитры, неиспользуемые токены. |
| Разрезать | `Locales/ru.js`, `Locales/en.js` → `locales/{ru,en}/<domain>.js` + `games/<id>/locales/` | Игровые секции в общем словаре. |
| Разрезать | `Windows/Main/utils/useMainTable.js` (602 строки) → `rowVisibility.js` + `useTableView.js` + `customRows.js` (MSC); `Core/Services/ValidationService.js` и `Shared/helpers/projectShape.js:73-86` используют тот же `rowVisibility` | 5 копий предиката видимости строки, уже разошедшихся (например, `override: 'uncertain'` у foreign-строки валидация считает видимой, а автоперевод пропускает). |
| Обновить | `.kiro/rules/project.md`: структура (`Games/`, `Home/`, `Core/Profile`, `Core/Update`, отсутствие lazy), шкала прозрачности Tailwind 3.4, правило анимаций; `.serena/memories/architecture/msc-game-integration.md` (раунд 3: панель справа, а не по центру) | Документация расходится с кодом. |

---

### Что стоит сохранить как образец
- `API/client.js` и обёртки по доменам: `window.electronAPI` вне `API/` не используется ни разу.
- Синхронность словарей ru и en (639 ключей).
- Подход `StartIconButton`/`ProjectCard` без backdrop-filter (сплошной полупрозрачный фон и overlay по opacity) — основа для `Surface` в новой системе.
- `Games/<id>/game.js` с `features` и автоподхватом артов через `import.meta.glob` (`Games/gameImages.js`) — зачаток плагинной модели.
- Виртуализация таблицы через `react-virtuoso` и `rowIndexById` (`useMainTable.js:369-375`) вместо O(n²) `indexOf`.
