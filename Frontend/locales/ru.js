/** Russian dictionary (default). Placeholders: `{name}`. No functions: see format.js. */
export default {
  app: { name: 'ULTIMA' },

  design: {
    close: 'Закрыть',
    clear: 'Очистить',
    cancel: 'Отмена',
    confirm: 'Подтвердить',
    loading: 'Загрузка…',
  },

  notPorted: {
    title: 'Будет доступно после переноса редактора',
    description: 'Открытие и правка проектов появятся на следующем этапе.',
  },

  titlebar: {
    minimize: 'Свернуть',
    maximize: 'Развернуть',
    restore: 'Восстановить размер',
    close: 'Закрыть',
    breadcrumbs: 'Текущий раздел',
  },

  nav: {
    label: 'Разделы',
    projects: 'Проекты',
    dictionary: 'Словарь',
    settings: 'Настройки',
    about: 'О программе',
    games: 'Все игры',
  },

  sidebar: {
    collapse: 'Свернуть боковую панель',
    expand: 'Развернуть боковую панель',
    version: 'v{version}',
  },

  gameSwitcher: {
    ariaLabel: '{game}: сменить игру',
    menu: 'Игры',
    noGame: 'Игра не выбрана',
    allGames: 'Все игры',
    allGamesHint: 'Экран выбора игры',
  },

  health: {
    ready: 'Готово к работе',
    attention: 'Нужна настройка',
    blocked: 'Нужен инструмент',
    busy: 'Идёт установка…',
    unknown: 'Проверка…',
  },

  profile: {
    guest: 'Гость',
    local: 'Локальный профиль',
    menu: 'Профиль',
    signIn: 'Войти через Discord',
    signInSoon: 'Вход через Discord вернётся в одном из следующих обновлений. Все основные функции доступны и без него.',
  },

  dock: {
    title: 'Интеграция с игрой',
    collapse: 'Свернуть панель интеграции',
    expand: 'Развернуть панель интеграции',
    peek: 'Показать интеграцию с игрой',
  },

  integration: {
    loadFailed: 'Не удалось получить состояние интеграции',
    retry: 'Повторить',
    actionFailed: 'Действие не выполнено',
    gamePath: {
      title: 'Папка игры',
      notSet: 'Папка не указана',
      notSetHint: 'Без неё ULTIMA не сможет установить перевод в игру.',
      detect: 'Найти',
      pick: 'Выбрать…',
      change: 'Выбрать другую папку',
      clear: 'Сбросить путь',
      detected: 'Найдена автоматически',
      saved: 'Указана вручную',
      invalid: 'В этой папке нет файлов игры',
      notFound: 'Игра не найдена в библиотеках Steam',
      notFoundHint: 'Укажите папку вручную.',
    },
    tools: {
      title: 'Инструменты',
      install: 'Установить',
      update: 'Обновить',
      reinstall: 'Переустановить',
      remove: 'Удалить',
      cancel: 'Отменить',
      runtime: 'Среда',
      version: 'v{version}',
      versionUpdate: 'v{from} → v{to}',
      state: {
        installed: 'Установлен',
        missing: 'Не установлен',
        update: 'Обновление',
        corrupt: 'Повреждён',
        installing: 'Установка',
      },
      phase: {
        download: 'Загрузка',
        verify: 'Проверка',
        extract: 'Распаковка',
        install: 'Установка',
      },
      meta: '{version} · {size}',
      progress: '{phase} · {bytes}',
      progressPhase: '{phase}…',
      progressBytes: '{received} из {total}',
      progressLabel: 'Установка {name}',
      installed: '{name} установлен',
      removed: '{name} удалён',
      cancelled: 'Установка {name} отменена',
      failed: 'Не удалось установить {name}',
      removeTitle: 'Удалить {name}?',
      removeBody: 'Файлы инструмента будут удалены с диска. Установить его снова можно в любой момент.',
    },
    mo2: {
      title: 'Mod Organizer 2',
      instance: 'Экземпляр',
      profile: 'Профиль',
      notSet: 'Экземпляр не выбран',
      notSetHint: 'Укажите экземпляр MO2, если ставите моды через него.',
      noProfile: 'Профиль не выбран',
      pick: 'Выбрать…',
      change: 'Изменить',
    },
  },

  projects: {
    title: 'Проекты',
    subtitle: 'Переводы модов для {game}',
    open: 'Открыть мод',
    openHint: 'Поддерживаются {types}',
    drop: {
      title: 'Перетащите файл мода сюда',
      hint: 'или нажмите, чтобы выбрать файл',
      active: 'Отпустите, чтобы открыть',
    },
    recent: 'Недавние проекты',
    search: 'Поиск по проектам',
    card: {
      menu: 'Действия с проектом',
      open: 'Открыть',
      rename: 'Переименовать',
      delete: 'Удалить',
      lines: '{translated} из {total}',
      notCounted: 'Строки ещё не подсчитаны',
      updated: 'Изменён {when}',
    },
    empty: {
      title: 'Пока нет проектов',
      description: 'Откройте мод ({types}), и здесь появится проект перевода.',
    },
    noResults: {
      title: 'Ничего не найдено',
      description: 'Нет проектов, похожих на «{query}».',
      reset: 'Сбросить поиск',
    },
    loadFailed: {
      title: 'Не удалось загрузить проекты',
      retry: 'Повторить',
    },
  },

  games: {
    title: 'Выберите игру',
    subtitle: 'Моды какой игры будем переводить? Сменить игру можно в любой момент в боковой панели.',
    current: 'Текущая',
  },

  dictionary: {
    title: 'Словарь',
    subtitle: 'Термины и устойчивые переводы для {game}',
    placeholderTitle: 'Будет перенесён на следующем этапе',
    placeholderBody: 'Словарь из ULTIMA 1.x появится здесь вместе с новым редактором.',
  },

  settings: {
    title: 'Настройки',
    subtitle: 'Параметры приложения',
    saveFailed: 'Не удалось сохранить настройки',
    language: {
      title: 'Язык интерфейса',
      label: 'Язык',
      hint: 'Применяется сразу, перезапуск не нужен.',
    },
    appearance: {
      title: 'Внешний вид',
      sidebar: 'Компактная боковая панель',
      sidebarHint: 'Только значки, подписи — во всплывающих подсказках.',
    },
    about: {
      title: 'О приложении',
      version: 'Версия',
      environment: 'Среда',
      packaged: 'Установленное приложение',
      development: 'Режим разработки',
      browser: 'Браузер, демо-данные',
      open: 'О программе',
    },
  },

  languages: { ru: 'Русский', en: 'English' },

  about: {
    title: 'О программе',
    tagline: 'Перевод модов для игр: распаковка, перевод, упаковка и установка в одном окне.',
    version: 'Версия {version}',
    github: 'GitHub',
    discord: 'Discord',
    boosty: 'Boosty',
    copyright: '© {year} ANICKON',
  },

  errors: {
    VALIDATION: 'Некорректный запрос',
    NOT_FOUND: 'Не найдено',
    UNSUPPORTED: 'Не поддерживается для этой игры',
    TOOL_MISSING: 'Не установлен нужный инструмент',
    RUNTIME_MISSING: 'Не установлена среда выполнения',
    TOOL_FAILED: 'Инструмент завершился с ошибкой',
    DOWNLOAD_FAILED: 'Не удалось скачать файл. Проверьте подключение к интернету.',
    CHECKSUM_MISMATCH: 'Скачанный файл повреждён. Попробуйте ещё раз.',
    ABORTED: 'Операция отменена',
    GAME_PATH_INVALID: 'В этой папке нет файлов игры',
    BUSY: 'Операция уже выполняется',
    INTERNAL: 'Внутренняя ошибка приложения',
  },

  errorScreen: {
    title: 'Что-то пошло не так',
    description: 'Интерфейс столкнулся с ошибкой. Файлы проектов на диске не затронуты. Перезагрузите окно, чтобы продолжить.',
    reload: 'Перезагрузить',
    details: 'Техническая информация',
  },

  panelError: {
    title: 'Не удалось показать этот блок',
    retry: 'Повторить',
  },

  toasts: {
    region: 'Уведомления',
    dismiss: 'Скрыть уведомление',
  },
}
