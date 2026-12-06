# Design Document — ULTIMA 2

## 1. Раскладка

```
┌───────────────────────────────────────────────────────────────────────────────┐
│ ULTIMA   Проекты › 5R Fount of Moonlight_RU                  🔔  ⟳ 1.3.0  — ▢ ✕│  заголовок окна
├──────────────┬───────────────────────────────────────────────┬────────────────┤
│ ◉ BG3      ▾ │                                               │ ИНТЕГРАЦИЯ   ⟩ │
│   ● готово   │   Рабочее пространство                        │                │
│──────────────│   ┌───────────────────────────────┐           │ Папка игры     │
│ ▣ Проекты    │   │  Перетащите .pak / .zip / .rar │           │ D:\Steam\…\BG3 │
│ ⧉ Сборки     │   └───────────────────────────────┘           │ [Изменить]     │
│ ✎ Словарь    │                                               │────────────────│
│              │   Недавние проекты                       12   │ Инструменты    │
│              │   ┌──────┐ ┌──────┐ ┌──────┐ ┌──────┐         │ LSLib Divine   │
│              │   │      │ │      │ │      │ │      │         │ 1.20.4  ✓      │
│              │   └──────┘ └──────┘ └──────┘ └──────┘         │ .NET 8   ✓     │
│──────────────│                                               │────────────────│
│ ◐ ANICKON    │                                               │ Mod Organizer 2│
│ ⚙ Настройки  │                                               │ D:\MO2\DIQ     │
│ ⓘ О программе│                                               │                │
│ ⇧ «  свернуть│                                               │                │
└──────────────┴───────────────────────────────────────────────┴────────────────┘
   240 ↔ 64 px            flex: 1, min 480 px                      320 px ↔ 0
```

- **Боковая панель (`app/sidebar`).** Сверху — переключатель игры: обложка, название и точка статуса из `plugin.useIntegrationStatus()`. По клику открывается меню игр, отдельный экран выбора игры остаётся только для первого запуска. Ниже — разделы: «Проекты», разделы плагина (`plugin.routes`, у BG3 это «Сборки»), «Словарь». Внизу: профиль (аватар, ник, уровень; по клику поповер с локальным именем и выходом), «Настройки», «О программе», версия с индикатором обновления, кнопка «свернуть». В свёрнутом виде остаются иконки с подсказками. Состояние хранится в `settings.general.sidebarCollapsed`.
- **Правая панель (`app/dock`).** Рендерит `plugin.IntegrationPanel`. Сворачивается кнопкой `⟩` в узкую полосу со статусом. Открытость запоминается отдельно для страницы проектов (открыта) и редактора (свёрнута).
- **Контент** — активный маршрут. В редакторе есть верхняя панель действий и таблица. Данные мода переезжают в правую панель редактора «Свойства», которая заменяет интеграцию, пока открыт проект.
- Все колонки в обычном flex-потоке. Ширину не нужно измерять в JavaScript, абсолютного позиционирования нет. Анимация сворачивания — это переход `width` и `grid-template-columns` по токену длительности.

## 2. Визуальное направление

- Тёмная тема остаётся, фирменный стиль ULTIMA сохраняется. Убираем тяжёлое «стекло»: размытия на крупных слоях, шум SVG на весь экран, 82 произвольные тени.
- **Поверхности.** `bg` → `surface-1` → `surface-2` → `surface-3`, разделение тонкими рамками `border-subtle` и `border-default`, тень только у поповеров и модалок.
- **Акцент** — `--game-accent`. Его задаёт плагин: у BG3 золото, у MSC зелень. Семантические цвета: `success`, `warning`, `danger`, `info`, у каждого варианты `-soft` и `-border`.
- **Шрифт** — IBM Plex Sans (локальный). Шкала: caption 11, label 12, body 13, body-lg 14, title 17, display 28.
- **Радиусы** sm 6 / md 8 / lg 12 / xl 16. **Длительности** fast 120 / base 200 / slow 320, кривые standard, enter и exit. Учитываем `prefers-reduced-motion`.
- **Слои (`--z-*`)**: titlebar 10 < sidebar/dock 20 < popover 40 < overlay 50 < modal 60 < toast 70.

## 3. Фронтенд: структура

```
Frontend/
  main.jsx                    createRoot → <AppProviders><AppShell/></AppProviders>
  app/
    AppProviders.jsx          Settings → Locale → Auth → Updater → Layer → Game → ProjectSession
    AppShell.jsx              TitleBar | Sidebar | <Route/> | RightDock | OverlayHost | Toasts
    ErrorBoundary.jsx
    navigation/               reducer маршрута + useNavigation
    boot/                     onboarding, EULA, welcome (useBootFlow, BootGate)
    titlebar/ sidebar/ dock/ overlays/
  design/
    tokens/tokens.css         CSS-переменные; tailwind.config.js подключает preset
    primitives/               Button, IconButton, Panel, Card, … (по файлу на примитив, варианты в таблице)
    layers/LayerProvider.jsx  стек слоёв: outside-click, Esc, focus trap, inert
    motion/                   бывший Core/Animations
  platform/                   обёртки IPC (бывший API), Result-тип, коды ошибок
  features/
    projects/  editor/  settings/  dictionary/  auth/  updates/  onboarding/
  games/
    registry.js               единственный реестр фронтенда
    contract.js               JSDoc-типы и проверка плагина
    bg3/  mysummercar/        index.js, locales/, components/, routes/ (у BG3 modpack)
  shared/                     helpers, hooks без зависимостей от фич
  locales/{ru,en}/*.js        общие словари; плагин добавляет t.game.*
```

Правила импорта: `design` ← `shared` ← `platform` ← `features` ← `games` ← `app`. Проверяет `eslint-plugin-boundaries`.

Состояние: глобально только навигация, сессия проекта, настройки, авторизация и обновления. Переводы редактора — во внешнем сторе (`useSyncExternalStore`) с подпиской на строку. Флаг «не сохранено» считается по ревизиям. Интеграция и инструменты — в плагине, с ключом по `gameId`.

## 4. Бэкенд: структура

```
Backend/
  main.js                     composition root: создаёт сервисы и передаёт зависимости
  preload.js                  мост строится из core/ipc/contract.js
  core/
    ipc/contract.js           каналы `домен:действие` + схемы аргументов
    ipc/register.js           проверка аргументов → вызов → { ok, data } | { ok:false, error:{code,message} }
    errors.js  paths.js  fsSafe.js  process.js  archive.js  steam.js
    net/download.js  net/github.js
    tools/toolManager.js  tools/runtimes/dotnet.js
  services/
    projects/ dictionary/ translation/ ai/ smart/ ollama/ auth/ updater/ settings/ onboarding/
  games/
    registry.js  contract.js
    bg3/   index.js toolConfig.js divine/ session.js localization/ meta/ xml/ modpack/ translation/ integration.js
    mysummercar/  index.js toolConfig.js msclocTool/ patcher/ integration.js translation/
```

- **Контракт игры:** `meta { id, folder, name, steamAppId }`, `tools: Manifest[]`, `translationProfile { prompt, markup, fewShot }`, `ingest`, `loadProject`, `pack`, `deleteProjectArtifacts`, `integration { getStatus, detectGamePath, setGamePath, … }`, `registerHandlers(register)` для своих каналов (у BG3 это XML и modpack).
- **Сессии BG3** — `Map<sessionId, Bg3Session>` вместо `cachedData`. Каждый проект распаковывается в чистую папку.
- **Менеджер инструментов** описан в `review-backend.md` (эта папка) §3.2 и §4. Манифест Divine: версия 1.20.4, `sha256 5e02368f…190e`, `archive.subdir Packed/Tools/`, `requires dotnet NETCore 8`.

## 5. Совместимость и миграции

- Проекты пользователей (`<userData>/workspace/<GAME>/*.json`) читаются как есть. Новые поля добавляются со значениями по умолчанию.
- Рабочие папки BG3 при первом открытии в 2.0 пересоздаются из пака: в них есть только кэш распаковки.
- XML-папка переносится из папки установки в `<userData>/xml` один раз.
- `appId` и `publish.repo` не меняются, иначе сломается автообновление.
- Divine у обновившихся пользователей скачивается при первом входе в BG3 (около 5,5 МБ). Об этом будет сказано в заметках выпуска.

## 6. Проверка

- Юнит-тесты `node --test` для бэкенда (IPC-валидация, toolManager на локальном https-сервере, сессии BG3, ModpackService).
- Фронтенд: сборка Vite и ESLint с границами слоёв. Скриншоты ключевых экранов через Playwright на dev-сервере с заглушкой `window.electronAPI` (`Frontend/platform/mock`), чтобы проверять раскладку на 910×510, 1366×768 и 1920×1080.
- Перед каждым выпуском — ручная проверка в игре на сборке DIQ (перевод мода, пак сборки).
