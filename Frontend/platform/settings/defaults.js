/** @type {import('../api/settings.js').Settings} */
export const DEFAULT_SETTINGS = Object.freeze({
  general: Object.freeze({
    appLanguage: 'ru',
    selectedGame: null,
    sidebarCollapsed: false,
    dock: Object.freeze({ projects: true, editor: false }),
    autoUpdateEnabled: true,
  }),
})
