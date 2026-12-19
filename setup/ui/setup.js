// Окно установки и удаления ULTIMA: экраны, тексты RU/EN, реплики Искры и сообщения хосту
// (setup/src, C#).
//
// Страница → хост: ready, drag, minimize, close, language {value}, browse {dir},
//   install {dir, desktop, startMenu}, uninstall {data, ollama}, launch, classic, log.
// Хост → страница: init, folder, running, sizes, progress {value, stage}, finished {ok, …}.
// Без хоста (обычный браузер) — имитация для проверки вёрстки: ?mock=install|update|legacy|
// reinstall|problem|running|uninstall|fail, &lang=en, &running=1.
//
// Тексты на экране — коротко: папка, место, ярлыки, предупреждения. Живое — у Искры: она
// здоровается по ситуации (1.x, обновление, переустановка, время суток), отвечает на действия
// (ярлыки, папка, лицензия, язык, открытая ULTIMA, нажатие на неё саму), комментирует этапы
// установки, а пока ждём — рассказывает про программу. Реплики печатаются; у повторяющихся
// реакций несколько вариантов.
'use strict';

(() => {
  const TEXT = {
    ru: {
      subInstall: 'Установка',
      subUninstall: 'Удаление',
      minimize: 'Свернуть',
      close: 'Закрыть',
      stepsInstall: ['Параметры', 'Установка', 'Готово'],
      stepsUninstall: ['Подтверждение', 'Удаление', 'Готово'],
      iskra: 'Искра',

      freshTitle: 'Установка ULTIMA',
      // Без названий игр: игры добавляются, текст установщика от этого не меняется.
      freshLead: 'Переводчик модов для ваших игр.',
      updateTitle: 'Обновление ULTIMA',
      reinstallTitle: 'Переустановка ULTIMA',
      reinstallLead: 'Эта версия уже стоит, файлы программы заменятся.',
      legacyTitle: 'Переход на ULTIMA 2',
      folder: 'Папка',
      change: 'Изменить',
      sameFolder: 'Обновление ставится в ту же папку',
      space: 'Нужно {need} · свободно {free}',
      problem: {
        invalid: 'Сюда установить нельзя, нужна папка на локальном диске.',
        system: 'Это системная папка Windows, выберите другую.',
        'not-empty': 'В папке уже есть файлы, выберите пустую.',
        space: 'На этом диске не хватает места.',
        'space-temp': 'На системном диске не хватает места для временных файлов.',
      },
      shortcuts: 'Ярлыки',
      desktop: 'Рабочий стол',
      startMenu: 'Меню «Пуск»',
      runningInstall: 'ULTIMA открыта и закроется перед установкой.',
      accept: 'Продолжая, вы принимаете {link}.',
      license: 'лицензию',
      install: 'Установить',
      update: 'Обновить',
      reinstall: 'Переустановить',

      installing: 'Устанавливаем',
      updating: 'Обновляем',
      stage: {
        prepare: 'Подготовка',
        remove: 'Убираем прошлую версию',
        unpack: 'Распаковка',
        copy: 'Копирование файлов',
        finish: 'Ярлыки',
        app: 'Файлы программы',
        cache: 'Кэш обновлений',
        ollama: 'Ollama',
        data: 'Данные',
        done: 'Готово',
      },
      progressNote: 'Обычно это меньше минуты.',

      installed: 'ULTIMA установлена',
      updated: 'ULTIMA обновлена',
      launch: 'Запустить ULTIMA',
      done: 'Закрыть',

      installFailed: 'Не получилось установить',
      uninstallFailed: 'Не получилось удалить',
      reason: {
        uac: 'Windows не выдала права администратора. Попробуйте снова и ответьте «Да».',
        exit: 'Установщик завершился с ошибкой (код {code}).',
        verify: 'Установщик закончил работу, но программы в папке нет.',
        verifyUninstall: 'Программа осталась на месте.',
        missing: 'Не найден деинсталлятор.',
        exception: 'Что-то пошло не так: {detail}',
      },
      retry: 'Попробовать снова',
      classicInstall: 'Обычный установщик',
      classicUninstall: 'Обычное удаление',
      openLog: 'Журнал',

      uninstallTitle: 'Удаление ULTIMA',
      uninstallLead: 'Программа удалится из этой папки.',
      notFound: 'Программа не найдена, похоже, её уже удалили.',
      alsoRemove: 'Удалить вместе с программой',
      dataOption: 'Мои данные',
      dataHint: 'Проекты и словари',
      ollamaOption: 'Ollama от ULTIMA',
      ollamaHint: 'Модели ИИ останутся',
      dataWarning: 'Проекты и словари удалятся насовсем.',
      runningUninstall: 'ULTIMA открыта и закроется.',
      uninstall: 'Удалить',
      cancel: 'Отмена',
      uninstalling: 'Удаляем',
      uninstalled: 'ULTIMA удалена',
      keptIn: 'Данные остались в {dir}',
      leftovers: 'Это не удалилось, удалите вручную:',

      tabLicense: 'Лицензия',
      tabNotices: 'Сторонние компоненты',

      say: {
        hello: {
          morning: 'Доброе утро! Я Искра, помогаю с переводами.',
          day: 'Добрый день! Я Искра, помогаю с переводами.',
          evening: 'Добрый вечер! Я Искра, помогаю с переводами.',
          night: 'Не спится? Мне тоже. Я Искра, помогаю с переводами.',
        },
        freshNext: 'Папку я уже подобрала. Если всё устраивает, жмите «{button}».',
        legacy: 'Ого, ULTIMA {from}! Пора переезжать.',
        legacyNext: 'Это ULTIMA 2: новая версия, переписанная с нуля.',
        legacyKeep: 'Проекты, словари и Ollama останутся с вами, я прослежу.',
        update: 'О, обновление! Было {from}, станет {to}.',
        updateNext: 'Это меньше минуты, проекты и настройки я не трогаю.',
        reinstall: 'Снова {to}? Иногда полезно начать с чистого листа.',
        reinstallNext: 'Заменю файлы программы, а данные оставлю как есть.',
        nudge: 'Я не тороплю. Когда будете готовы, жмите «{button}».',
        hoverInstall: 'Ну что, поехали?',
        running: 'Вижу, ULTIMA сейчас открыта. Сохраните работу, я подожду.',
        runningClosed: 'ULTIMA закрыта, спасибо! Можно продолжать.',
        folderRoomy: 'Отличное место, простора с запасом.',
        folderTight: 'Места впритык, но хватит.',
        problem: {
          invalid: 'Сюда не получится, нужна папка на обычном диске.',
          system: 'В системные папки Windows я не лезу, давайте другую.',
          'not-empty': 'Тут уже кто-то живёт. Давайте пустую папку.',
          space: 'Здесь тесновато, места не хватит.',
          'space-temp': 'Системный диск забит, мне негде распаковаться.',
        },
        desktopOff: ['Без ярлыка на столе? Минимализм, уважаю.', 'Рабочий стол останется чистым.'],
        desktopOn: ['Ярлык на рабочем столе, так быстрее.', 'Вернула ярлык на стол.'],
        startOff: ['Без «Пуска» меня будет сложнее найти, но как скажете.'],
        startOn: ['И в «Пуске» тоже появлюсь.'],
        noShortcuts: 'Совсем без ярлыков? Тогда ULTIMA будет только в папке программы.',
        license: 'Букв много, знаю. Я всё прочитала, честно.',
        language: 'Говорим по-русски!',
        poke: [
          'Хи-хи, щекотно!',
          'Я тут! Просто свечусь.',
          'Ещё чуть-чуть, и я засияю ярче.',
          'Осторожно, я горячая. Шучу!',
        ],
        pokeBusy: ['Тсс, я считаю файлы!', 'Не отвлекайте, а то собьюсь.'],
        stage: {
          prepare: 'Готовлю всё к установке.',
          removeLegacy: 'Прощаюсь с 1.x. Проекты и Ollama никуда не денутся.',
          remove: 'Убираю старые файлы программы.',
          unpack: 'Распаковываю {size}. Это самая долгая часть.',
          copy: 'Раскладываю файлы по полочкам.',
          finish: 'Вешаю ярлыки, последний штрих.',
          finishBare: 'Последний штрих.',
          app: 'Собираю вещи…',
          cache: 'Подметаю кэш обновлений.',
          ollama: 'Прощаюсь с Ollama.',
          data: 'Стираю данные, как вы просили.',
        },
        tips: [
          'Пока ждём: переводить можно локальным ИИ, облачным или через Google.',
          'Кстати, названия из перевода игры ULTIMA подставит сама.',
          'В программе есть пробный мод, на нём можно тренироваться сколько угодно.',
          'Заблудитесь, жмите «?»: я покажу, где что лежит.',
        ],
        done: {
          fresh: 'Ура, получилось! Запускайте, я покажу, с чего начать.',
          update: 'Готово, теперь у вас {to}!',
          legacy: 'Добро пожаловать в ULTIMA 2! Всё на своих местах.',
          reinstall: 'Как новенькая! Можно запускать.',
        },
        hoverLaunch: 'Жду не дождусь!',
        uac: 'Windows спросила разрешение, но «Да» так и не прозвучало. Попробуем ещё раз?',
        failed: 'Ой, установщик споткнулся. Попробуем ещё раз?',
        failedUninstall: 'Ой, что-то пошло не так. Попробуем ещё раз?',
        failedNext: 'Если повторится, загляните в журнал или попробуйте {classic}.',
        bye: 'Уже уходите? Жаль.',
        byeNext: 'Проекты и настройки я сохраню, вдруг вернётесь.',
        dataOn: 'Ой. Проекты и словари пропадут насовсем. Вы уверены?',
        dataOff: 'Фух! Данные остаются.',
        ollamaOn: 'Ollama уберу, а скачанные модели оставлю.',
        ollamaOff: 'Ollama остаётся.',
        hoverUninstall: 'Я буду скучать.',
        removedKept: 'Всё убрала, а данные сберегла. Возвращайтесь!',
        removedAll: 'Всё чисто. Спасибо, что были с ULTIMA!',
        notFound: 'Хм, здесь пусто. Похоже, ULTIMA уже удалили.',
      },
    },
    en: {
      subInstall: 'Setup',
      subUninstall: 'Uninstall',
      minimize: 'Minimize',
      close: 'Close',
      stepsInstall: ['Options', 'Install', 'Done'],
      stepsUninstall: ['Confirm', 'Uninstall', 'Done'],
      iskra: 'Iskra',

      freshTitle: 'Install ULTIMA',
      freshLead: 'A mod translator for your games.',
      updateTitle: 'Update ULTIMA',
      reinstallTitle: 'Reinstall ULTIMA',
      reinstallLead: 'This version is already installed, program files will be replaced.',
      legacyTitle: 'Move to ULTIMA 2',
      folder: 'Folder',
      change: 'Change',
      sameFolder: 'An update goes to the same folder',
      space: 'Needs {need} · {free} free',
      problem: {
        invalid: 'ULTIMA can’t go here, choose a folder on a local drive.',
        system: 'This is a Windows system folder, choose another one.',
        'not-empty': 'This folder already has files, choose an empty one.',
        space: 'Not enough space on this drive.',
        'space-temp': 'Not enough space for temporary files on the system drive.',
      },
      shortcuts: 'Shortcuts',
      desktop: 'Desktop',
      startMenu: 'Start menu',
      runningInstall: 'ULTIMA is open and will close before installing.',
      accept: 'By continuing you accept the {link}.',
      license: 'license',
      install: 'Install',
      update: 'Update',
      reinstall: 'Reinstall',

      installing: 'Installing',
      updating: 'Updating',
      stage: {
        prepare: 'Getting ready',
        remove: 'Removing the previous version',
        unpack: 'Unpacking',
        copy: 'Copying files',
        finish: 'Shortcuts',
        app: 'Program files',
        cache: 'Update cache',
        ollama: 'Ollama',
        data: 'Data',
        done: 'Done',
      },
      progressNote: 'Usually it takes less than a minute.',

      installed: 'ULTIMA is installed',
      updated: 'ULTIMA is updated',
      launch: 'Launch ULTIMA',
      done: 'Close',

      installFailed: 'Installation failed',
      uninstallFailed: 'Uninstall failed',
      reason: {
        uac: 'Windows didn’t grant administrator rights. Try again and answer “Yes”.',
        exit: 'The installer finished with an error (code {code}).',
        verify: 'The installer finished, but the program isn’t in the folder.',
        verifyUninstall: 'The program is still there.',
        missing: 'The uninstaller wasn’t found.',
        exception: 'Something went wrong: {detail}',
      },
      retry: 'Try again',
      classicInstall: 'Classic installer',
      classicUninstall: 'Classic uninstall',
      openLog: 'Log',

      uninstallTitle: 'Uninstall ULTIMA',
      uninstallLead: 'The program will be removed from this folder.',
      notFound: 'The program wasn’t found, it seems to be removed already.',
      alsoRemove: 'Remove along with the program',
      dataOption: 'My data',
      dataHint: 'Projects and dictionaries',
      ollamaOption: 'Ollama from ULTIMA',
      ollamaHint: 'AI models stay',
      dataWarning: 'Projects and dictionaries will be deleted for good.',
      runningUninstall: 'ULTIMA is open and will close.',
      uninstall: 'Uninstall',
      cancel: 'Cancel',
      uninstalling: 'Uninstalling',
      uninstalled: 'ULTIMA is uninstalled',
      keptIn: 'Your data stays in {dir}',
      leftovers: 'This wasn’t removed, delete it by hand:',

      tabLicense: 'License',
      tabNotices: 'Third-party components',

      say: {
        hello: {
          morning: 'Good morning! I’m Iskra, I help with translations.',
          day: 'Good afternoon! I’m Iskra, I help with translations.',
          evening: 'Good evening! I’m Iskra, I help with translations.',
          night: 'Can’t sleep? Me neither. I’m Iskra, I help with translations.',
        },
        freshNext: 'I’ve already picked a folder. If it looks good, click “{button}”.',
        legacy: 'Whoa, ULTIMA {from}! Time for a move.',
        legacyNext: 'This is ULTIMA 2, a new version rewritten from scratch.',
        legacyKeep: 'Your projects, dictionaries and Ollama stay with you, I’ll make sure of it.',
        update: 'Oh, an update! {from} becomes {to}.',
        updateNext: 'Less than a minute, and I won’t touch your projects or settings.',
        reinstall: '{to} again? Sometimes a clean start helps.',
        reinstallNext: 'I’ll replace the program files and leave your data as is.',
        nudge: 'No rush. Click “{button}” whenever you’re ready.',
        hoverInstall: 'Ready to go?',
        running: 'I see ULTIMA is open. Save your work, I’ll wait.',
        runningClosed: 'ULTIMA is closed, thanks! We can go on.',
        folderRoomy: 'Great spot, plenty of room.',
        folderTight: 'A bit tight, but it fits.',
        problem: {
          invalid: 'That won’t work, I need a folder on a regular drive.',
          system: 'I don’t poke around Windows system folders, let’s pick another.',
          'not-empty': 'Someone already lives here. Let’s take an empty folder.',
          space: 'It’s cramped here, not enough room.',
          'space-temp': 'The system drive is full, I have no room to unpack.',
        },
        desktopOff: ['No desktop shortcut? Minimalism, respect.', 'Your desktop stays clean.'],
        desktopOn: [
          'A desktop shortcut, quicker that way.',
          'The shortcut is back on the desktop.',
        ],
        startOff: ['Without the Start menu I’ll be harder to find, but as you wish.'],
        startOn: ['I’ll be in the Start menu too.'],
        noShortcuts: 'No shortcuts at all? Then ULTIMA will only be in its folder.',
        license: 'Lots of text, I know. I read it all, honestly.',
        language: 'Okay, English it is!',
        poke: [
          'Hee-hee, that tickles!',
          'I’m here! Just glowing.',
          'A bit more and I’ll shine brighter.',
          'Careful, I’m hot. Kidding!',
        ],
        pokeBusy: ['Shh, I’m counting files!', 'Don’t distract me, I’ll lose count.'],
        stage: {
          prepare: 'Getting everything ready.',
          removeLegacy: 'Saying goodbye to 1.x. Projects and Ollama aren’t going anywhere.',
          remove: 'Clearing out the old program files.',
          unpack: 'Unpacking {size}. This is the longest part.',
          copy: 'Putting files on their shelves.',
          finish: 'Hanging the shortcuts, the final touch.',
          finishBare: 'The final touch.',
          app: 'Packing my things…',
          cache: 'Sweeping the update cache.',
          ollama: 'Saying goodbye to Ollama.',
          data: 'Erasing data, as you asked.',
        },
        tips: [
          'While we wait: you can translate with a local AI, a cloud AI or Google.',
          'By the way, ULTIMA fills in names from the official game translation.',
          'There’s a practice mod inside, try things on it as much as you like.',
          'Lost? Click “?” and I’ll show you where things are.',
        ],
        done: {
          fresh: 'Hooray, it worked! Launch it and I’ll show you where to start.',
          update: 'Done, you’re on {to} now!',
          legacy: 'Welcome to ULTIMA 2! Everything is in its place.',
          reinstall: 'Good as new! Ready to launch.',
        },
        hoverLaunch: 'Can’t wait!',
        uac: 'Windows asked for permission, but the “Yes” never came. Shall we try again?',
        failed: 'Oops, the installer tripped. Shall we try again?',
        failedUninstall: 'Oops, something went wrong. Shall we try again?',
        failedNext: 'If it happens again, check the log or try the {classic}.',
        bye: 'Leaving already? That’s a pity.',
        byeNext: 'I’ll keep your projects and settings, just in case you come back.',
        dataOn: 'Oh. Projects and dictionaries will be gone for good. Are you sure?',
        dataOff: 'Phew! Your data stays.',
        ollamaOn: 'I’ll remove Ollama but keep the downloaded models.',
        ollamaOff: 'Ollama stays.',
        hoverUninstall: 'I’ll miss you.',
        removedKept: 'All cleaned up, and your data is safe. Come back!',
        removedAll: 'All clean. Thanks for being with ULTIMA!',
        notFound: 'Hmm, nothing here. Looks like ULTIMA is already gone.',
      },
    },
  };

  const ICON = {
    folder:
      '<svg viewBox="0 0 16 16"><path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h3l1.5 1.5h4.5A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z"/></svg>',
    lock: '<svg viewBox="0 0 16 16"><rect x="3.5" y="7" width="9" height="6.5" rx="1.5"/><path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7"/></svg>',
    arrow: '<svg viewBox="0 0 16 16"><path d="M3 8h10M9.5 4.5 13 8l-3.5 3.5"/></svg>',
    info: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="6"/><path d="M8 7.2v4M8 4.9v.1"/></svg>',
    warning:
      '<svg viewBox="0 0 16 16"><path d="M8 2.5 14 13H2z"/><path d="M8 6.5v3M8 11.2v.1"/></svg>',
    check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    cross: '<svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7 7 17"/></svg>',
    stepDone: '<svg viewBox="0 0 12 12"><path d="M2.5 6.3 5 8.8l4.5-5"/></svg>',
    stepFailed: '<svg viewBox="0 0 12 12"><path d="M3.5 3.5l5 5M8.5 3.5l-5 5"/></svg>',
  };

  const state = {
    mode: null,
    lang: 'ru',
    screen: 'loading',
    version: '',
    dir: '',
    need: 0,
    free: -1,
    problem: null,
    existing: null,
    running: false,
    desktop: true,
    startMenu: true,
    found: true,
    hasData: false,
    dataDir: '',
    ownOllama: false,
    data: false,
    ollama: false,
    dataBytes: -1,
    ollamaBytes: -1,
    progress: 0,
    stage: 'prepare',
    result: null,
    log: null,
  };

  const host = window.chrome && window.chrome.webview ? window.chrome.webview : mockHost();
  const $ = (id) => document.getElementById(id);

  const send = (type, data) => host.postMessage({ type, ...data });

  function text(key) {
    const parts = key.split('.');
    let value = TEXT[state.lang];
    for (const part of parts) value = value == null ? undefined : value[part];
    return value ?? key;
  }

  function fill(value, vars) {
    if (typeof value !== 'string' || !vars) return value;
    let result = value;
    for (const [name, v] of Object.entries(vars)) result = result.split(`{${name}}`).join(v);
    return result;
  }

  const t = (key, vars) => fill(text(key), vars);

  function esc(value) {
    return String(value ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  }

  function size(bytes) {
    if (!(bytes >= 0)) return '…';
    const units =
      state.lang === 'ru' ? ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ'] : ['B', 'KB', 'MB', 'GB', 'TB'];
    let value = bytes;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
      value /= 1024;
      unit += 1;
    }
    const digits = value >= 100 || unit < 2 ? 0 : 1;
    const format = new Intl.NumberFormat(state.lang === 'ru' ? 'ru-RU' : 'en-US', {
      maximumFractionDigits: digits,
    });
    return `${format.format(value)} ${units[unit]}`;
  }

  // ── Искра ─────────────────────────────────────────────────────────────
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const talk = {
    /** Номер текущей реплики: новая реплика отменяет продолжение старой. */
    id: 0,
    mood: null,
    /** Настроение экрана: к нему Искра возвращается после реакции. */
    base: 'idle',
    typer: 0,
    next: 0,
    settle: 0,
    nudge: 0,
    tip: 0,
    busy: false,
    stage: null,
    /** Сколько раз звучала реплика с вариантами: следующий раз — следующий вариант. */
    turns: {},
    hovered: new Set(),
  };

  function line(key, vars) {
    let value = text(`say.${key}`);
    if (Array.isArray(value)) {
      const turn = talk.turns[key] ?? 0;
      talk.turns[key] = turn + 1;
      value = value[turn % value.length];
    }
    return fill(value, vars);
  }

  function setMood(next) {
    if (next === talk.mood) return;
    const stage = $('iskra');
    const old = stage.querySelector('.iskra-svg:not([data-leaving])');
    if (old) {
      old.setAttribute('data-leaving', '');
      setTimeout(() => old.remove(), 220);
    }
    stage.insertAdjacentHTML('beforeend', window.Iskra.svg(next));
    talk.mood = next;
  }

  /** Печатает реплику; onDone — когда допечатала. */
  function type(message, onDone) {
    clearInterval(talk.typer);
    $('bubble-ghost').textContent = message;
    $('bubble-live').textContent = message;
    const bubble = $('bubble');
    bubble.removeAttribute('data-pop');
    void bubble.offsetWidth;
    bubble.setAttribute('data-pop', '');
    const target = $('bubble-text');
    if (reducedMotion) {
      target.textContent = message;
      onDone();
      return;
    }
    let shown = 0;
    target.textContent = '';
    talk.typer = setInterval(() => {
      shown = Math.min(message.length, shown + 2);
      target.textContent = message.slice(0, shown);
      if (shown >= message.length) {
        clearInterval(talk.typer);
        onDone();
      }
    }, 26);
  }

  const readTime = (message) => Math.max(2400, message.length * 48);

  /**
   * Сказать сразу, прервав прошлое. steps — [настроение, текст] или их список: реплики идут
   * друг за другом, с паузой на чтение. После последней Искра возвращается к настроению экрана.
   */
  function speak(steps) {
    const list = Array.isArray(steps[0]) ? steps : [steps];
    const id = ++talk.id;
    clearTimeout(talk.next);
    clearTimeout(talk.settle);
    talk.busy = true;
    const play = (index) => {
      if (id !== talk.id) return;
      const [mood, message] = list[index];
      setMood(mood);
      type(message, () => {
        if (id !== talk.id) return;
        if (index + 1 < list.length) {
          talk.next = setTimeout(() => play(index + 1), readTime(message));
          return;
        }
        talk.busy = false;
        if (mood !== talk.base) {
          talk.settle = setTimeout(() => {
            if (id === talk.id) setMood(talk.base);
          }, readTime(message));
        }
      });
    };
    play(0);
  }

  function sparkle() {
    const box = $('sparks');
    box.textContent = '';
    for (let i = 0; i < 14; i += 1) {
      const angle = (Math.PI * 2 * i) / 14 + Math.random() * 0.3;
      const distance = 80 + Math.random() * 46;
      const dot = document.createElement('i');
      dot.style.setProperty('--dx', `${Math.cos(angle) * distance}px`);
      dot.style.setProperty('--dy', `${Math.sin(angle) * distance}px`);
      dot.style.animationDelay = `${Math.random() * 120}ms`;
      box.append(dot);
    }
    setTimeout(() => (box.textContent = ''), 1300);
  }

  function installButton() {
    const k = kind();
    return t(k === 'fresh' || k === 'legacy' ? 'install' : k);
  }

  function greeting() {
    const k = kind();
    const vars = { from: state.existing?.version ?? '', to: state.version };
    if (k === 'legacy') {
      return [
        ['wow', line('legacy', vars)],
        ['idle', line('legacyNext')],
        ['happy', line('legacyKeep')],
      ];
    }
    if (k === 'update')
      return [
        ['happy', line('update', vars)],
        ['idle', line('updateNext')],
      ];
    if (k === 'reinstall') {
      return [
        ['wink', line('reinstall', vars)],
        ['idle', line('reinstallNext')],
      ];
    }
    const hour = new Date().getHours();
    let part = 'night';
    if (hour >= 5 && hour < 12) part = 'morning';
    else if (hour >= 12 && hour < 18) part = 'day';
    else if (hour >= 18 && hour < 23) part = 'evening';
    return [
      ['happy', line(`hello.${part}`)],
      ['wink', line('freshNext', { button: installButton() })],
    ];
  }

  function stageLine(stage) {
    if (stage === 'remove' && kind() === 'legacy') return line('stage.removeLegacy');
    if (stage === 'unpack') return line('stage.unpack', { size: size(state.need) });
    if (stage === 'finish' && !state.desktop && !state.startMenu) return line('stage.finishBare');
    return line(`stage.${stage}`);
  }

  /** Пока ждём установку: после каждой паузы — рассказ про программу. */
  function armTips() {
    clearTimeout(talk.tip);
    if (state.screen !== 'progress' || state.mode === 'uninstall') return;
    talk.tip = setTimeout(() => {
      speak(['think', line('tips')]);
      armTips();
    }, 8000);
  }

  /** Долго ничего не происходит на первом экране — Искра мягко напомнит про кнопку. */
  function armNudge() {
    clearTimeout(talk.nudge);
    if (state.screen !== 'options') return;
    talk.nudge = setTimeout(() => {
      if (state.screen === 'options' && canInstall() && !talk.busy) {
        speak(['wink', line('nudge', { button: installButton() })]);
      }
    }, 30000);
  }

  /** Реплики при входе на экран. */
  function enterScreen() {
    clearTimeout(talk.nudge);
    clearTimeout(talk.tip);
    const k = kind();
    switch (state.screen) {
      case 'options': {
        talk.base = 'idle';
        const steps = greeting();
        if (state.problem) steps.splice(1, steps.length, ['wow', line(`problem.${state.problem}`)]);
        else if (state.running) steps.splice(1, steps.length, ['wink', line('running')]);
        speak(steps);
        armNudge();
        break;
      }
      case 'confirm':
        talk.base = 'idle';
        if (!state.found) {
          speak(['wow', line('notFound')]);
          break;
        }
        speak([
          ['sad', line('bye')],
          state.running ? ['wink', line('running')] : ['wink', line('byeNext')],
        ]);
        break;
      case 'progress':
        talk.base = 'think';
        talk.stage = state.stage;
        speak(['think', stageLine(state.stage)]);
        armTips();
        break;
      case 'done':
        talk.base = 'happy';
        if (state.mode === 'uninstall') {
          const kept = !state.data && state.hasData;
          speak(kept ? ['wink', line('removedKept')] : ['happy', line('removedAll')]);
        } else {
          speak(['happy', line(`done.${k}`, { to: state.version })]);
        }
        break;
      case 'error': {
        talk.base = 'wow';
        const uninstall = state.mode === 'uninstall';
        if (state.result?.reason === 'uac') {
          speak(['wink', line('uac')]);
          break;
        }
        const classic = t(uninstall ? 'classicUninstall' : 'classicInstall');
        speak([
          ['wow', line(uninstall ? 'failedUninstall' : 'failed')],
          [
            'idle',
            line('failedNext', { classic: state.lang === 'ru' ? classic.toLowerCase() : classic }),
          ],
        ]);
        break;
      }
      default:
        break;
    }
  }

  function reactToggle(key, on) {
    if (key === 'desktop' || key === 'startMenu') {
      if (!state.desktop && !state.startMenu) return speak(['wow', line('noShortcuts')]);
      const name = key === 'desktop' ? 'desktop' : 'start';
      return speak([on ? 'happy' : 'wink', line(`${name}${on ? 'On' : 'Off'}`)]);
    }
    if (key === 'data') {
      talk.base = on ? 'wow' : 'idle';
      return speak(on ? ['wow', line('dataOn')] : ['happy', line('dataOff')]);
    }
    if (key === 'ollama') return speak([on ? 'wink' : 'idle', line(on ? 'ollamaOn' : 'ollamaOff')]);
    return undefined;
  }

  function poke() {
    const stage = $('iskra');
    stage.removeAttribute('data-poke');
    void stage.offsetWidth;
    stage.setAttribute('data-poke', '');
    if (state.screen === 'progress') {
      speak(['think', line('pokeBusy')]);
      armTips();
    } else {
      speak(['happy', line('poke')]);
    }
  }

  // ── Состояние установки ───────────────────────────────────────────────
  function kind() {
    const existing = state.existing;
    if (!existing) return 'fresh';
    if (existing.legacy) return 'legacy';
    return existing.version === state.version ? 'reinstall' : 'update';
  }

  function canInstall() {
    return state.problem == null && state.dir !== '';
  }

  // ── Экраны ────────────────────────────────────────────────────────────
  function steps() {
    const names = text(state.mode === 'uninstall' ? 'stepsUninstall' : 'stepsInstall');
    const current = { options: 0, confirm: 0, progress: 1, error: 1, done: 2 }[state.screen] ?? 0;
    $('steps').innerHTML = names
      .map((name, index) => {
        let status = index < current ? 'done' : index === current ? 'current' : 'next';
        if (state.screen === 'done') status = 'done';
        if (state.screen === 'error' && index === current) status = 'failed';
        const dot =
          status === 'done' ? ICON.stepDone : status === 'failed' ? ICON.stepFailed : index + 1;
        return `<li data-state="${status}"><span class="step-dot">${dot}</span>${esc(name)}</li>`;
      })
      .join('');
  }

  function option(key, checked, title, hint, danger) {
    const sub = hint ? `<span>${esc(hint)}</span>` : '';
    return (
      `<button type="button" class="option" role="switch" aria-checked="${checked}" data-action="toggle" data-key="${key}"${danger ? ' data-danger' : ''}>` +
      `<span class="option-text"><b>${esc(title)}</b>${sub}</span><span class="switch"></span></button>`
    );
  }

  function notice(kindName, message, extra = '') {
    const icon = kindName === 'info' ? ICON.info : ICON.warning;
    return `<div class="notice" data-kind="${kindName}">${icon}<div>${esc(message)}${extra}</div></div>`;
  }

  /** «1.2.3 → 2.0.0»: версии вместо фразы про них. */
  function versions(from, to) {
    return (
      `<p class="versions"><span class="ver">${esc(from)}</span>${ICON.arrow}` +
      `<span class="ver" data-new>${esc(to)}</span></p>`
    );
  }

  function optionsScreen() {
    const k = kind();
    const locked = state.existing != null;
    let lead;
    if (k === 'fresh') lead = `<p class="lead">${esc(t('freshLead'))}</p>`;
    else if (k === 'reinstall') lead = `<p class="lead">${esc(t('reinstallLead'))}</p>`;
    else lead = versions(state.existing.version, state.version);
    const meta = state.problem
      ? `<p class="meta" data-bad>${esc(text(`problem.${state.problem}`))}</p>`
      : `<p class="meta">${esc(t('space', { need: size(state.need), free: size(state.free) }))}</p>`;
    const action = locked
      ? `<span class="path-lock" title="${esc(t('sameFolder'))}">${ICON.lock}</span>`
      : '';
    const change = locked
      ? ''
      : `<button type="button" class="btn" data-action="browse">${esc(t('change'))}</button>`;
    return (
      `<h1>${esc(t(`${k}Title`))}</h1>${lead}` +
      `<div class="section"><span class="label">${esc(t('folder'))}</span>` +
      `<div class="path"><div class="path-box"${state.problem ? ' data-problem' : ''} title="${esc(state.dir)}">${ICON.folder}<span>${esc(state.dir)}</span>${action}</div>${change}</div>` +
      `${meta}</div>` +
      `<div class="section"><span class="label">${esc(t('shortcuts'))}</span><div class="options">` +
      option('desktop', state.desktop, t('desktop')) +
      option('startMenu', state.startMenu, t('startMenu')) +
      `</div></div>` +
      (state.running ? notice('warning', t('runningInstall')) : '') +
      `<div class="footer"><span class="footer-note">${t('accept', {
        link: `<button type="button" class="link" data-action="license">${esc(t('license'))}</button>`,
      })}</span>` +
      `<button type="button" class="btn btn-primary btn-wide" data-action="install" data-primary${canInstall() ? '' : ' disabled'}>${esc(installButton())}</button></div>`
    );
  }

  /** Этапы на экране хода работы: в том порядке, в каком их проходит NSIS. */
  function stageList() {
    if (state.mode === 'uninstall') {
      return ['app', 'cache', ...(state.ollama ? ['ollama'] : []), ...(state.data ? ['data'] : [])];
    }
    return [kind() === 'fresh' ? 'prepare' : 'remove', 'unpack', 'copy', 'finish'];
  }

  function progressScreen() {
    let title;
    if (state.mode === 'uninstall') title = t('uninstalling');
    else title = kind() === 'update' ? t('updating') : t('installing');
    const items = stageList()
      .map(
        (stage) =>
          `<li data-stage="${stage}"><span class="stage-icon">${ICON.stepDone}</span>${esc(text(`stage.${stage}`))}</li>`,
      )
      .join('');
    return (
      `<div class="progress-title"><h1>${esc(title)}</h1>` +
      `<span class="progress-value"><span id="progress-value">0</span><small>%</small></span></div>` +
      `<div class="bar"><div class="bar-fill" id="bar-fill"></div></div>` +
      `<ul class="stage-list" id="stage-list">${items}</ul>` +
      `<p class="progress-note">${esc(t('progressNote'))}</p>`
    );
  }

  function applyProgress() {
    const value = $('progress-value');
    if (!value) return;
    value.textContent = String(Math.round(state.progress * 100));
    $('bar-fill').style.width = `${(state.progress * 100).toFixed(1)}%`;
    const list = stageList();
    let current = list.indexOf(state.stage);
    if (state.stage === 'prepare' || state.stage === 'remove') current = 0;
    if (state.stage === 'done' || state.progress >= 1) current = list.length;
    document.querySelectorAll('#stage-list li').forEach((item, index) => {
      const status = index < current ? 'done' : index === current ? 'current' : 'next';
      item.setAttribute('data-state', status);
    });
  }

  function doneScreen() {
    if (state.mode === 'uninstall') {
      const kept = !state.data && state.hasData;
      const warnings = state.result?.warnings ?? [];
      const list = warnings.length
        ? notice(
            'warning',
            t('leftovers'),
            `<ul>${warnings.map((path) => `<li>${esc(path)}</li>`).join('')}</ul>`,
          )
        : '';
      return (
        `<div class="result-icon">${ICON.check}</div><h1>${esc(t('uninstalled'))}</h1>` +
        (kept ? `<p class="lead">${esc(t('keptIn', { dir: state.dataDir }))}</p>` : '') +
        list +
        `<div class="footer"><span class="footer-note"></span>` +
        `<button type="button" class="btn btn-primary btn-wide" data-action="close" data-primary>${esc(t('done'))}</button></div>`
      );
    }
    const title = kind() === 'update' ? t('updated') : t('installed');
    return (
      `<div class="result-icon">${ICON.check}</div><h1>${esc(title)}</h1>` +
      `<p class="lead lead-path">${ICON.folder}<span>${esc(state.dir)}</span></p>` +
      `<div class="footer"><span class="footer-note"></span>` +
      `<button type="button" class="btn" data-action="close">${esc(t('done'))}</button>` +
      `<button type="button" class="btn btn-primary btn-wide" data-action="launch" data-primary>${esc(t('launch'))}</button></div>`
    );
  }

  function errorScreen() {
    const result = state.result ?? {};
    const uninstall = state.mode === 'uninstall';
    let reason = result.reason ?? 'exception';
    if (reason === 'verify' && uninstall) reason = 'verifyUninstall';
    const message = t(`reason.${reason}`, {
      code: esc(result.code ?? ''),
      detail: esc(result.detail ?? ''),
    });
    return (
      `<div class="result-icon" data-kind="danger">${ICON.cross}</div>` +
      `<h1>${esc(t(uninstall ? 'uninstallFailed' : 'installFailed'))}</h1>` +
      `<p class="lead">${message}</p>` +
      `<div class="footer"><span class="footer-note">` +
      (state.log
        ? `<button type="button" class="link" data-action="log">${esc(t('openLog'))}</button>`
        : '') +
      `</span>` +
      `<button type="button" class="btn" data-action="classic">${esc(t(uninstall ? 'classicUninstall' : 'classicInstall'))}</button>` +
      `<button type="button" class="btn btn-primary btn-wide" data-action="retry" data-primary>${esc(t('retry'))}</button></div>`
    );
  }

  function confirmScreen() {
    if (!state.found) {
      return (
        `<h1>${esc(t('uninstallTitle'))}</h1><p class="lead">${esc(t('notFound'))}</p>` +
        `<div class="footer"><span class="footer-note"></span>` +
        `<button type="button" class="btn btn-primary btn-wide" data-action="close" data-primary>${esc(t('done'))}</button></div>`
      );
    }
    let choices = '';
    if (state.hasData) {
      const hint = `${t('dataHint')} · ${size(state.dataBytes)}`;
      choices += option('data', state.data, t('dataOption'), hint, true);
    }
    if (state.ownOllama) {
      const hint = `${t('ollamaHint')} · ${size(state.ollamaBytes)}`;
      choices += option('ollama', state.ollama, t('ollamaOption'), hint, false);
    }
    let notes = '';
    if (state.running) notes += notice('warning', t('runningUninstall'));
    if (state.data) notes += notice('danger', t('dataWarning'));
    return (
      `<h1>${esc(t('uninstallTitle'))}</h1>` +
      `<p class="lead">${esc(t('uninstallLead'))}</p>` +
      `<div class="section"><div class="path"><div class="path-box" title="${esc(state.dir)}">${ICON.folder}<span>${esc(state.dir)}</span></div></div></div>` +
      (choices
        ? `<div class="section"><span class="label">${esc(t('alsoRemove'))}</span><div class="options"${state.hasData && state.ownOllama ? '' : ' data-single'}>${choices}</div></div>`
        : '') +
      notes +
      `<div class="footer"><span class="footer-note"></span>` +
      `<button type="button" class="btn" data-action="close">${esc(t('cancel'))}</button>` +
      `<button type="button" class="btn btn-danger btn-wide" data-action="uninstall" data-primary>${esc(t('uninstall'))}</button></div>`
    );
  }

  function render() {
    document.documentElement.lang = state.lang;
    document.querySelectorAll('[data-t-label]').forEach((node) => {
      const label = t(node.getAttribute('data-t-label'));
      node.setAttribute('aria-label', label);
      node.setAttribute('title', label);
    });
    $('frame').querySelector('[data-t="titleSub"]').textContent = t(
      state.mode === 'uninstall' ? 'subUninstall' : 'subInstall',
    );
    document.querySelectorAll('[data-lang]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.getAttribute('data-lang') === state.lang));
    });
    document.querySelector('.bubble small').textContent = t('iskra');
    $('side-version').textContent = state.version ? `ULTIMA ${state.version}` : '';
    const busy = state.screen === 'progress';
    document.querySelector('[data-action="close"].win-btn').disabled = busy;
    document.querySelector('.lang').toggleAttribute('data-locked', busy);
    steps();
    const screens = {
      options: optionsScreen,
      confirm: confirmScreen,
      progress: progressScreen,
      done: doneScreen,
      error: errorScreen,
    };
    const screen = $('screen');
    const build = screens[state.screen];
    const html = build ? build() : '';
    if (screen.getAttribute('data-screen') !== state.screen) {
      screen.setAttribute('data-screen', state.screen);
      screen.style.animation = 'none';
      void screen.offsetWidth;
      screen.style.animation = '';
    }
    screen.innerHTML = html;
    applyProgress();
  }

  function go(screen) {
    state.screen = screen;
    render();
    enterScreen();
  }

  // ── Лицензия ──────────────────────────────────────────────────────────
  async function openModal(tab) {
    const modal = $('modal');
    const tabs = [
      ['license', t('tabLicense')],
      ['notices', t('tabNotices')],
    ];
    $('modal-tabs').innerHTML = tabs
      .map(
        ([id, label]) =>
          `<button type="button" role="tab" data-action="modal-tab" data-tab="${id}" aria-selected="${id === tab}">${esc(label)}</button>`,
      )
      .join('');
    $('modal-title').textContent = tabs.find(([id]) => id === tab)[1];
    const file = tab === 'license' ? `license-${state.lang}.txt` : 'notices.txt';
    let body;
    try {
      const response = await fetch(file);
      body = await response.text();
    } catch {
      body = file;
    }
    $('modal-text').textContent = body;
    $('modal-text').scrollTop = 0;
    modal.hidden = false;
  }

  function closeModal() {
    $('modal').hidden = true;
  }

  // ── События ───────────────────────────────────────────────────────────
  function act(action, target) {
    switch (action) {
      case 'minimize':
        return send('minimize');
      case 'close':
        if (state.screen === 'progress') return undefined;
        return send('close');
      case 'browse':
        return send('browse', { dir: state.dir });
      case 'toggle': {
        const key = target.getAttribute('data-key');
        state[key] = !state[key];
        render();
        return reactToggle(key, state[key]);
      }
      case 'license':
        speak(['wink', line('license')]);
        return openModal('license');
      case 'modal-tab':
        return openModal(target.getAttribute('data-tab'));
      case 'modal-close':
        return closeModal();
      case 'poke':
        return poke();
      case 'install':
        if (!canInstall()) return undefined;
        state.progress = 0;
        state.stage = 'prepare';
        go('progress');
        return send('install', {
          dir: state.dir,
          desktop: state.desktop,
          startMenu: state.startMenu,
        });
      case 'uninstall':
        state.progress = 0;
        state.stage = 'app';
        go('progress');
        return send('uninstall', { data: state.data, ollama: state.ollama });
      case 'retry':
        return go(state.mode === 'uninstall' ? 'confirm' : 'options');
      case 'classic':
        return send('classic');
      case 'log':
        return send('log');
      case 'launch':
        return send('launch');
      default:
        return undefined;
    }
  }

  document.addEventListener('click', (event) => {
    clearTimeout(talk.nudge);
    const lang = event.target.closest('[data-lang]');
    if (lang) {
      const value = lang.getAttribute('data-lang');
      if (value !== state.lang && state.screen !== 'progress') {
        state.lang = value;
        send('language', { value });
        render();
        speak(['happy', line('language')]);
        if (!$('modal').hidden)
          openModal(
            $('modal-tabs').querySelector('[aria-selected="true"]').getAttribute('data-tab'),
          );
      }
      return;
    }
    const target = event.target.closest('[data-action]');
    if (target && !target.disabled) act(target.getAttribute('data-action'), target);
  });

  // Навели на главную кнопку — Искра отзовётся, один раз и только если сейчас молчит.
  const HOVER_LINES = {
    install: ['wink', 'hoverInstall'],
    launch: ['happy', 'hoverLaunch'],
    uninstall: ['sad', 'hoverUninstall'],
  };
  document.addEventListener('mouseover', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button || button.disabled) return;
    const action = button.getAttribute('data-action');
    const reaction = HOVER_LINES[action];
    if (!reaction || talk.busy || talk.hovered.has(action)) return;
    talk.hovered.add(action);
    speak([reaction[0], line(reaction[1])]);
  });

  document.addEventListener('mousedown', (event) => {
    if (event.button !== 0) return;
    if (!event.target.closest('[data-drag]') || event.target.closest('button')) return;
    send('drag');
  });

  document.addEventListener('keydown', (event) => {
    clearTimeout(talk.nudge);
    if (event.key === 'Escape') {
      if (!$('modal').hidden) closeModal();
      else if (state.screen !== 'progress') send('close');
      return;
    }
    if (event.key === 'Enter' && $('modal').hidden && !event.target.closest('button')) {
      const primary = document.querySelector('[data-primary]:not(:disabled)');
      if (primary) primary.click();
    }
  });

  // Без контекстного меню и перетаскивания картинок.
  document.addEventListener('contextmenu', (event) => event.preventDefault());
  document.addEventListener('dragstart', (event) => event.preventDefault());

  host.addEventListener('message', (event) => {
    const message = event.data;
    switch (message.type) {
      case 'init':
        Object.assign(state, {
          mode: message.mode,
          lang: message.language === 'en' ? 'en' : 'ru',
          version: message.version,
          dir: message.dir ?? '',
          need: message.need ?? 0,
          free: message.free ?? -1,
          problem: message.problem ?? null,
          existing: message.existing ?? null,
          running: Boolean(message.running),
          found: message.found !== false,
          hasData: Boolean(message.hasData),
          dataDir: message.dataDir ?? '',
          ownOllama: Boolean(message.ownOllama),
          log: message.log ?? null,
        });
        $('frame').setAttribute('data-frame', message.frame === 'dwm' ? 'dwm' : 'region');
        go(state.mode === 'uninstall' ? 'confirm' : 'options');
        requestAnimationFrame(() => $('frame').setAttribute('data-ready', ''));
        break;
      case 'folder': {
        Object.assign(state, {
          dir: message.dir ?? state.dir,
          need: message.need,
          free: message.free,
          problem: message.problem ?? null,
        });
        if (state.screen === 'progress') {
          go('options');
          break;
        }
        render();
        if (state.problem) speak(['wow', line(`problem.${state.problem}`)]);
        else speak(['happy', line(state.free >= state.need * 20 ? 'folderRoomy' : 'folderTight')]);
        break;
      }
      case 'running': {
        const was = state.running;
        state.running = Boolean(message.value);
        if (state.screen !== 'options' && state.screen !== 'confirm') break;
        render();
        if (state.running && !was) speak(['wink', line('running')]);
        else if (!state.running && was) speak(['happy', line('runningClosed')]);
        break;
      }
      case 'sizes':
        state.dataBytes = message.data;
        state.ollamaBytes = message.ollama;
        if (state.screen === 'confirm') render();
        break;
      case 'progress':
        state.progress = Math.max(state.progress, message.value);
        state.stage = message.stage;
        applyProgress();
        if (
          state.screen === 'progress' &&
          message.stage !== talk.stage &&
          message.stage !== 'done'
        ) {
          talk.stage = message.stage;
          speak(['think', stageLine(message.stage)]);
          armTips();
        }
        break;
      case 'finished':
        state.result = message;
        clearTimeout(talk.tip);
        if (message.ok) {
          state.progress = 1;
          applyProgress();
          setTimeout(() => {
            go('done');
            sparkle();
          }, 350);
        } else {
          go('error');
        }
        break;
      default:
        break;
    }
  });

  send('ready');

  // ── Имитация хоста для проверки вёрстки в браузере ─────────────────────
  function mockHost() {
    const listeners = [];
    const params = new URLSearchParams(location.search);
    const scenario = params.get('mock') ?? 'install';
    const emit = (data, delay = 30) =>
      setTimeout(() => listeners.forEach((listener) => listener({ data })), delay);
    const GB = 1024 ** 3;
    const init = () => {
      const base = {
        type: 'init',
        version: '2.0.0',
        language: params.get('lang') ?? 'ru',
        frame: 'dwm',
        running: scenario === 'running' || params.has('running'),
        log: 'C:\\Users\\User\\AppData\\Local\\Temp\\ULTIMA-Setup\\setup.log',
      };
      if (scenario === 'uninstall') {
        emit({ type: 'sizes', data: 1.3 * GB, ollama: 1.7 * GB }, 400);
        return {
          ...base,
          mode: 'uninstall',
          dir: 'C:\\Program Files\\ULTIMA',
          found: true,
          hasData: true,
          dataDir: 'C:\\Users\\User\\AppData\\Roaming\\ULTIMA',
          ownOllama: true,
        };
      }
      const existing = {
        update: { version: '2.0.0-beta.3', legacy: false },
        reinstall: { version: '2.0.0', legacy: false },
        legacy: { version: '1.2.3', legacy: true },
      }[scenario];
      return {
        ...base,
        mode: 'install',
        dir: 'C:\\Program Files\\ULTIMA',
        need: 362 * 1024 ** 2,
        free: 118.4 * GB,
        problem: scenario === 'problem' ? 'not-empty' : null,
        existing: existing ?? null,
      };
    };
    const run = (stages, step = 0.04) => {
      let value = 0;
      const timer = setInterval(() => {
        value = Math.min(1, value + step);
        const stage = stages[Math.min(stages.length - 1, Math.floor(value * stages.length))];
        emit({ type: 'progress', value, stage }, 0);
        if (value >= 1) {
          clearInterval(timer);
          emit(
            scenario === 'fail'
              ? { type: 'finished', ok: false, reason: 'exit', code: 2 }
              : { type: 'finished', ok: true, warnings: [] },
            200,
          );
        }
      }, 160);
    };
    return {
      addEventListener(type, listener) {
        if (type === 'message') listeners.push(listener);
      },
      postMessage(message) {
        if (message.type === 'ready') emit(init());
        if (message.type === 'browse') {
          emit({
            type: 'folder',
            dir: 'D:\\Games\\ULTIMA',
            need: 362 * 1024 ** 2,
            free: 512 * GB,
            problem: null,
          });
        }
        if (message.type === 'install') {
          const first = scenario === 'install' ? 'prepare' : 'remove';
          run([first, 'unpack', 'unpack', 'copy', 'finish'], Number(params.get('step') ?? 0.04));
        }
        if (message.type === 'uninstall') run(['app', 'app', 'cache', 'data']);
      },
    };
  }
})();
