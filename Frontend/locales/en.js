/** English dictionary. Must have exactly the keys of ru.js. */
export default {
  app: { name: 'ULTIMA' },

  design: {
    close: 'Close',
    clear: 'Clear',
    cancel: 'Cancel',
    confirm: 'Confirm',
    loading: 'Loading…',
  },

  notPorted: {
    title: 'Available once the editor is ported',
    description: 'Opening and editing projects arrives in the next stage.',
  },

  titlebar: {
    minimize: 'Minimize',
    maximize: 'Maximize',
    restore: 'Restore down',
    close: 'Close',
    breadcrumbs: 'Current section',
  },

  nav: {
    label: 'Sections',
    projects: 'Projects',
    dictionary: 'Dictionary',
    settings: 'Settings',
    about: 'About',
    games: 'All games',
  },

  sidebar: {
    collapse: 'Collapse sidebar',
    expand: 'Expand sidebar',
    version: 'v{version}',
  },

  gameSwitcher: {
    ariaLabel: '{game}: switch game',
    menu: 'Games',
    noGame: 'No game selected',
    allGames: 'All games',
    allGamesHint: 'Game selection screen',
  },

  health: {
    ready: 'Ready',
    attention: 'Needs setup',
    blocked: 'Tool missing',
    busy: 'Installing…',
    unknown: 'Checking…',
  },

  profile: {
    guest: 'Guest',
    local: 'Local profile',
    menu: 'Profile',
    signIn: 'Sign in with Discord',
    signInSoon: 'Discord sign-in returns in an upcoming update. All core features work without it.',
  },

  dock: {
    title: 'Game integration',
    collapse: 'Collapse integration panel',
    expand: 'Expand integration panel',
    peek: 'Show game integration',
  },

  integration: {
    loadFailed: 'Could not load the integration status',
    retry: 'Retry',
    actionFailed: 'Action failed',
    gamePath: {
      title: 'Game folder',
      notSet: 'Folder not set',
      notSetHint: 'ULTIMA needs it to install translations into the game.',
      detect: 'Detect',
      pick: 'Choose…',
      change: 'Choose another folder',
      clear: 'Clear path',
      detected: 'Detected automatically',
      saved: 'Set manually',
      invalid: 'This folder has no game files',
      notFound: 'Game not found in Steam libraries',
      notFoundHint: 'Choose the folder manually.',
    },
    tools: {
      title: 'Tools',
      install: 'Install',
      update: 'Update',
      reinstall: 'Reinstall',
      remove: 'Remove',
      cancel: 'Cancel',
      runtime: 'Runtime',
      version: 'v{version}',
      versionUpdate: 'v{from} → v{to}',
      state: {
        installed: 'Installed',
        missing: 'Not installed',
        update: 'Update',
        corrupt: 'Corrupted',
        installing: 'Installing',
      },
      phase: {
        download: 'Downloading',
        verify: 'Verifying',
        extract: 'Extracting',
        install: 'Installing',
      },
      meta: '{version} · {size}',
      progress: '{phase} · {bytes}',
      progressPhase: '{phase}…',
      progressBytes: '{received} of {total}',
      progressLabel: 'Installing {name}',
      installed: '{name} installed',
      removed: '{name} removed',
      cancelled: '{name} installation cancelled',
      failed: 'Could not install {name}',
      removeTitle: 'Remove {name}?',
      removeBody: 'The tool files will be deleted from disk. You can install it again at any time.',
    },
    mo2: {
      title: 'Mod Organizer 2',
      instance: 'Instance',
      profile: 'Profile',
      notSet: 'No instance selected',
      notSetHint: 'Choose your MO2 instance if you install mods through it.',
      noProfile: 'No profile selected',
      pick: 'Choose…',
      change: 'Change',
    },
  },

  projects: {
    title: 'Projects',
    subtitle: 'Mod translations for {game}',
    open: 'Open mod',
    openHint: 'Supported: {types}',
    drop: {
      title: 'Drop a mod file here',
      hint: 'or click to choose a file',
      active: 'Release to open',
    },
    recent: 'Recent projects',
    search: 'Search projects',
    card: {
      menu: 'Project actions',
      open: 'Open',
      rename: 'Rename',
      delete: 'Delete',
      lines: '{translated} of {total}',
      notCounted: 'Lines not counted yet',
      updated: 'Edited {when}',
    },
    empty: {
      title: 'No projects yet',
      description: 'Open a mod ({types}) and its translation project shows up here.',
    },
    noResults: {
      title: 'Nothing found',
      description: 'No projects match “{query}”.',
      reset: 'Clear search',
    },
    loadFailed: {
      title: 'Could not load projects',
      retry: 'Retry',
    },
  },

  games: {
    title: 'Choose a game',
    subtitle: 'Which game’s mods are we translating? You can switch games at any time from the sidebar.',
    current: 'Current',
  },

  dictionary: {
    title: 'Dictionary',
    subtitle: 'Terms and fixed translations for {game}',
    placeholderTitle: 'Moves here in the next stage',
    placeholderBody: 'The ULTIMA 1.x dictionary arrives here together with the new editor.',
  },

  settings: {
    title: 'Settings',
    subtitle: 'Application preferences',
    saveFailed: 'Could not save settings',
    language: {
      title: 'Interface language',
      label: 'Language',
      hint: 'Applies immediately, no restart needed.',
    },
    appearance: {
      title: 'Appearance',
      sidebar: 'Compact sidebar',
      sidebarHint: 'Icons only, labels appear as tooltips.',
    },
    about: {
      title: 'About the app',
      version: 'Version',
      environment: 'Environment',
      packaged: 'Installed app',
      development: 'Development mode',
      browser: 'Browser, demo data',
      open: 'About',
    },
  },

  languages: { ru: 'Русский', en: 'English' },

  about: {
    title: 'About',
    tagline: 'Game mod translation: unpack, translate, repack and install in one window.',
    version: 'Version {version}',
    github: 'GitHub',
    discord: 'Discord',
    boosty: 'Boosty',
    copyright: '© {year} ANICKON',
  },

  errors: {
    VALIDATION: 'Invalid request',
    NOT_FOUND: 'Not found',
    UNSUPPORTED: 'Not supported for this game',
    TOOL_MISSING: 'A required tool is not installed',
    RUNTIME_MISSING: 'A required runtime is not installed',
    TOOL_FAILED: 'The tool exited with an error',
    DOWNLOAD_FAILED: 'Download failed. Check your internet connection.',
    CHECKSUM_MISMATCH: 'The downloaded file is corrupted. Please try again.',
    ABORTED: 'Operation cancelled',
    GAME_PATH_INVALID: 'This folder has no game files',
    BUSY: 'Operation already in progress',
    INTERNAL: 'Internal application error',
  },

  errorScreen: {
    title: 'Something went wrong',
    description: 'The interface hit an error. Project files on disk are not affected. Reload the window to continue.',
    reload: 'Reload',
    details: 'Technical details',
  },

  panelError: {
    title: 'This block could not be shown',
    retry: 'Retry',
  },

  toasts: {
    region: 'Notifications',
    dismiss: 'Dismiss notification',
  },
}
