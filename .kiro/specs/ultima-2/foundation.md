# ULTIMA 2.0 — фундамент (структура, IPC, дизайн)

Этот документ обязателен для всего кода в ветке `v2` (рабочая папка `C:\VS Projects\DIQ - RU PROJECT\ULTIMA 2.0`). Старый код для справки лежит в ветке `main` (`git show main:<путь>`) и в соседней папке `..\ULTIMA`.

Решения владельца:
- дизайн полностью на усмотрение разработчика;
- свойства мода в редакторе остаются в левой колонке;
- у каждой игры свой акцентный цвет;
- промежуточного выпуска 1.2.4 нет, всё идёт в 2.0.

## 1. Общие правила

- Стек: Electron 41, React 19, Vite 8, Tailwind 3.4, lucide-react. Только JavaScript + JSDoc, без TypeScript.
- Backend: CommonJS. Frontend: ESM. Модульные системы не смешиваются.
- Все тексты интерфейса берутся из словарей (`ru`, `en`). Язык по умолчанию — `ru`.
- Без inline-стилей, кроме значений, которые вычисляются на лету. Их передаём через CSS-переменную (`style={{ '--p': '40%' }}` + класс `w-[var(--p)]`).
- Без `backdrop-filter`, кроме оверлея модалки.
- Без измерения элементов в JS ради раскладки и без абсолютного позиционирования панелей. Всё строится на flex/grid.
- Общий код никогда не сравнивает id игры. Различия задаёт плагин игры.

## 2. IPC (контракт `Backend/core/ipc/contract.js`)

### 2.1 Мост

`preload.js` публикует один объект:

```js
window.ultima = {
  invoke(channel, payload) → Promise<Envelope>,  // только каналы из contract.invoke
  send(channel, payload),                         // только contract.send
  on(event, callback) → unsubscribe,              // только contract.events
}
```

Envelope: `{ ok: true, data }` или `{ ok: false, error: { code, message, details? } }`.
Фронтенд (`Frontend/platform/bridge.js`) разворачивает envelope и бросает `AppError` с `code`.
Если `window.ultima` нет (браузер, `npm run dev:web`), используется `Frontend/platform/mock/` с теми же каналами.

Коды ошибок (`Backend/core/errors.js`):
`VALIDATION`, `NOT_FOUND`, `UNSUPPORTED`, `TOOL_MISSING`, `RUNTIME_MISSING`, `TOOL_FAILED`, `DOWNLOAD_FAILED`, `CHECKSUM_MISMATCH`, `ABORTED`, `GAME_PATH_INVALID`, `BUSY`, `INTERNAL`.

### 2.2 Каналы первой очереди

| Канал | Вход | Выход |
|---|---|---|
| `app:info` | — | `{ version, isPackaged, platform }` |
| `shell:openExternal` | `{ url }` (https, хост из списка разрешённых) | `null` |
| `settings:get` | — | `Settings` |
| `settings:update` | `{ patch }` (глубокое слияние, только известные ключи) | `Settings` |
| `games:list` | — | `GameMeta[]` |
| `integration:status` | `{ gameId }` | `IntegrationStatus` |
| `integration:detectGamePath` | `{ gameId }` | `IntegrationStatus` |
| `integration:pickGamePath` | `{ gameId }` (системный диалог в main) | `IntegrationStatus` |
| `integration:clearGamePath` | `{ gameId }` | `IntegrationStatus` |
| `integration:pickModOrganizer` | `{ gameId }` (только если игра поддерживает) | `IntegrationStatus` |
| `tools:install` | `{ gameId, toolId }` | `ToolStatus` |
| `tools:cancel` | `{ gameId, toolId }` | `null` |
| `tools:remove` | `{ gameId, toolId }` | `ToolStatus` |
| `projects:list` | `{ gameId }` | `ProjectSummary[]` |

`send`: `window:minimize`, `window:toggleMaximize`, `window:close`.
События: `tools:progress` `{ gameId, toolId, phase: 'download'|'verify'|'extract'|'install', received, total }`, `window:closeRequested`, `window:maximizedChanged` `{ maximized }`.

### 2.3 Типы

```js
/** Settings */
{
  general: {
    appLanguage: 'ru' | 'en',
    selectedGame: string | null,      // id игры или null (первый запуск)
    sidebarCollapsed: boolean,
    dock: { projects: boolean, editor: boolean },   // открыта ли правая панель
    autoUpdateEnabled: boolean,
  },
}

/** GameMeta */
{ id: 'bg3', name: "Baldur's Gate 3", shortName: 'BG3', folder: 'BG3', fileTypes: ['.pak', '.zip', '.rar'], features: { modpack: true } }

/** ToolStatus */
{
  id: 'bg3-divine', name: 'LSLib Divine', kind: 'tool' | 'runtime',
  required: true, version: '1.20.4', installedVersion: '1.20.4' | null,
  state: 'installed' | 'missing' | 'update' | 'corrupt' | 'installing',
  sizeBytes: 5792327, description: 'Распаковка и упаковка .pak',
}

/** IntegrationStatus */
{
  gameId: 'bg3',
  ready: boolean,                      // все обязательные инструменты есть
  gamePath: { path: string | null, source: 'saved' | 'detected' | null, valid: boolean },
  tools: ToolStatus[],
  modOrganizer?: { instanceDir: string | null, profile: string | null, profiles: string[] },   // только BG3
  patcher?: { ... },                   // только MSC, как в старом gameIntegration
}

/** ProjectSummary */
{
  id, gameId, name, sourceFile,        // имя исходного файла без пути
  targetLanguage: 'ru',
  createdAt, updatedAt,                // ISO
  stats: { total: number | null, translated: number },
}
```

## 3. Backend: структура

```
Backend/
  main.js                 composition root: окно, сервисы, регистрация каналов
  preload.js              мост из contract.js
  core/
    errors.js             AppError, коды, toEnvelope()
    fsSafe.js             resolveInside(root, seg), isUuid, safeSegment, atomicWriteJson
    paths.js              раскладка userData
    process.js            runTool(exe, args, { cwd, env, timeoutMs, signal, maxBuffer })
    steam.js              библиотеки Steam, поиск игры по appId и папке
    net/download.js       https-only, таймаут, отмена, размер, sha256, .part, lock
    tools/toolManager.js  манифест → status / install / remove / resolve
    tools/runtimes/dotnet.js
    ipc/contract.js  ipc/validate.js  ipc/register.js
  services/
    settings/settingsService.js
    projects/projectStore.js
  games/
    registry.js  contract.js
    bg3/  index.js  toolConfig.js  integration.js  …(старые модули bg3 остаются)
    mysummercar/  index.js  …
```

Манифест Divine (`games/bg3/toolConfig.js`):

```js
{
  id: 'bg3-divine', name: 'LSLib Divine', kind: 'tool', required: true, version: '1.20.4',
  sources: [
    'https://github.com/Norbyte/lslib/releases/download/v1.20.4/ExportTool-v1.20.4.zip',
  ],
  sha256: '5e02368fb8acafda9b45acba37a3f3bf507fc3d65a083a159abbeab06337190e',
  sizeBytes: 5792327,
  archive: { type: 'zip', subdir: 'Packed/Tools/' },
  entry: 'Divine.exe',
  requires: [{ runtime: 'dotnet', framework: 'Microsoft.NETCore.App', major: 8 }],
}
```

Хранение: `%APPDATA%\ULTIMA\Tools\<GAME>\<toolId>\<version>\` и `…\<toolId>\installed.json`.

## 4. Frontend: структура

```
Frontend/
  main.jsx
  styles/index.css           шрифты, tokens.css, base
  assets/brand/logo.webp
  design/
    tokens/tokens.css         CSS-переменные (раздел 5)
    tokens/preset.js          Tailwind preset поверх переменных
    cx.js                     склейка классов
    primitives/               Button, IconButton, Panel, Card, Badge, StatusDot, Tooltip,
                              Spinner, ProgressBar, Input, SearchInput, Section, EmptyState,
                              Popover, Menu, Modal, ConfirmDialog, Toggle, SegmentedControl, Kbd
    layers/LayerProvider.jsx  стек слоёв: Esc и клик вне закрывают верхний, focus trap
  platform/
    bridge.js  errors.js  api/*.js  mock/*
  locales/
    LocaleProvider.jsx  ru.js  en.js  format.js   (шаблоны '{count}' вместо функций)
  app/
    AppProviders.jsx  AppShell.jsx  ErrorBoundary.jsx
    navigation/  titlebar/  sidebar/  dock/  overlays/
  features/
    settings/  projects/  …
  games/
    registry.js  contract.js
    shared/                  общие блоки интеграции: IntegrationSection, ToolRow, GamePathCard
    bg3/  mysummercar/       index.js, IntegrationPanel.jsx, assets/, locales/
  shared/                    хуки и хелперы без зависимостей от фич
```

Алиасы (vite + jsconfig): `@app`, `@design`, `@platform`, `@locales`, `@features`, `@games`, `@shared`, `@assets`.

Слои импорта (ESLint `boundaries`): `design` ← `shared` ← `platform`/`locales` ← `features` ← `games` ← `app`. Нижний слой не импортирует верхний.

### Контракт плагина игры (фронтенд)

```js
export default {
  id: 'bg3',
  accent: 'bg3',                          // имя палитры в tokens.css: [data-game="bg3"]
  assets: { poster, backdrop },
  IntegrationPanel,                       // правая панель
  routes: [{ id: 'modpack', icon, labelKey, Page }],   // доп. разделы в сайдбаре (позже)
  locales: { ru: {...}, en: {...} },      // сливаются в t.game.<id>.*
}
```

## 5. Дизайн

### 5.1 Токены (`tokens.css`)

Цвета хранятся тройками RGB, чтобы Tailwind мог добавлять прозрачность (`rgb(var(--x) / <alpha-value>)`).

| Токен | Значение | Назначение |
|---|---|---|
| `--bg` | 10 10 12 | фон окна, у `BrowserWindow.backgroundColor` такой же `#0a0a0c` |
| `--surface-1` | 16 16 19 | сайдбар, правая панель, заголовок окна |
| `--surface-2` | 22 22 26 | карточки, поля ввода |
| `--surface-3` | 30 30 35 | наведение, приподнятые элементы |
| `--surface-4` | 40 40 46 | нажатие, активный пункт |
| `--line-subtle` | 255 255 255 / .06 | разделители |
| `--line` | 255 255 255 / .10 | рамки по умолчанию |
| `--line-strong` | 255 255 255 / .18 | фокус, акцентные рамки |
| `--fg` | 236 236 240 | основной текст |
| `--fg-2` | 166 166 176 | второстепенный |
| `--fg-3` | 116 116 128 | подписи |
| `--fg-4` | 78 78 88 | отключённое |
| `--accent` | палитра игры | основной акцент |
| `--accent-fg` | текст на акценте | |
| `--success` | 52 211 153 | |
| `--warning` | 251 191 36 | |
| `--danger` | 248 113 113 | |
| `--info` | 96 165 250 | |

Палитры акцента:
- `ultima` (по умолчанию, без выбранной игры): 139 124 246, текст на акценте 255 255 255;
- `bg3`: 214 170 92 (золото), текст 26 19 6;
- `mysummercar`: 132 214 52 (зелень логотипа), текст 14 24 4.

Радиусы `--r-sm 6px`, `--r-md 8px`, `--r-lg 12px`, `--r-xl 16px`.
Тени: `--shadow-pop` (поповеры), `--shadow-modal`. Других теней нет.
Слои: `--z-titlebar 10`, `--z-chrome 20`, `--z-popover 40`, `--z-overlay 50`, `--z-modal 60`, `--z-toast 70`.
Движение: `--dur-fast 120ms`, `--dur-base 200ms`, `--dur-slow 320ms`; `--ease-standard cubic-bezier(.2,0,0,1)`, `--ease-enter cubic-bezier(.05,.7,.1,1)`, `--ease-exit cubic-bezier(.3,0,.8,.15)`. `prefers-reduced-motion` отключает переходы.

Шрифтовая шкала (`fontSize` в preset):

| Класс | Размер / интерлиньяж | Начертание |
|---|---|---|
| `text-caption` | 11 / 14 | 500, капс только для меток секций |
| `text-label` | 12 / 16 | 500 |
| `text-body` | 13 / 20 | 400 |
| `text-body-lg` | 14 / 20 | 400 |
| `text-title` | 16 / 22 | 600 |
| `text-heading` | 20 / 28 | 600 |
| `text-display` | 28 / 34 | 600 |

Шрифт: IBM Plex Sans 400/500/600/700 (кириллица и латиница, `@fontsource`), моноширинный — IBM Plex Mono 400/500 для хэндлов и кода.

### 5.2 Раскладка

```
┌ TitleBar 36px: логотип · хлебные крошки ·········· обновление · уведомления · _ ▢ ✕ ┐
├ Sidebar 232↔60 ┬ Content (flex 1, min 420) ─────────────────────────┬ Dock 320↔44 ┤
│ GameSwitcher   │ PageHeader: заголовок, подзаголовок, действия       │ Интеграция  │
│ ─────────────  │ PageBody: прокрутка, max-w 1200, отступы 24/32      │ с игрой     │
│ Проекты        │                                                     │             │
│ [раздел игры]  │                                                     │             │
│ Словарь        │                                                     │             │
│ ─────────────  │                                                     │             │
│ Профиль        │                                                     │             │
│ Настройки      │                                                     │             │
│ О программе    │                                                     │             │
│ «свернуть»     │                                                     │             │
└────────────────┴─────────────────────────────────────────────────────┴─────────────┘
```

- Минимальный размер окна — 960 × 600 CSS px. При ширине контента меньше 720 px правая панель сама переходит в узкий режим (44 px), сайдбар остаётся, как выбрал пользователь.
- Сайдбар: пункт 36 px, иконка 18 px, отступ слева 12 px. Активный пункт — `surface-3` и полоска акцента 2 px слева. В свёрнутом виде у пунктов есть подсказки.
- GameSwitcher: обложка 28×40, название игры, точка статуса интеграции (зелёная «готово», янтарная «нужна настройка», красная «нет обязательного инструмента»). По клику открывается меню со списком игр.
- Правая панель: заголовок «Интеграция с игрой» и кнопка сворачивания. Секции разделены линией `--line-subtle`. В свёрнутом виде видна полоса 44 px: иконка статуса и кнопка «развернуть».
- Окно без рамки. Заголовок окна целиком перетаскиваемый, кроме кнопок. Кнопки окна в стиле Windows 11: 46 × 36, «закрыть» краснеет при наведении.
- Фон контента — `--bg`. Арт игры показывается только в шапке страницы проектов: полоса 160 px с градиентом в фон, opacity 0.35, без SVG-фильтров.
