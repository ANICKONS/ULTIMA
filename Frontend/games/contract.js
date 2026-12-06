/**
 * Frontend contract of a game plugin (foundation §4). Shared code asks the plugin for
 * differences instead of comparing game ids.
 *
 * @typedef {object} GameRoute
 * @property {string} id                 unique route id, used by navigation
 * @property {import('react').ComponentType<any>} icon
 * @property {string} labelKey           path inside the plugin dictionary, e.g. 'routes.modpack'
 * @property {import('react').ComponentType<{ gameId: string }>} Page
 *
 * @typedef {object} GamePlugin
 * @property {string} id                 matches GameMeta.id from `games:list`
 * @property {string} accent             palette name in tokens.css: [data-game="<accent>"]
 * @property {{ poster: string, backdrop: string }} assets
 * @property {import('react').ComponentType<{ gameId: string }>} IntegrationPanel
 * @property {GameRoute[]} routes        extra sidebar sections
 * @property {{ ru: object, en: object }} locales   merged into t.game.<id>
 */

const REQUIRED = ['id', 'accent', 'assets', 'IntegrationPanel', 'routes', 'locales']

/**
 * Validates and freezes a plugin definition.
 * @param {GamePlugin} plugin
 * @returns {Readonly<GamePlugin>}
 */
export function definePlugin(plugin) {
  const missing = REQUIRED.filter((key) => plugin[key] === undefined)
  if (missing.length > 0) throw new Error(`Game plugin "${plugin.id}" is missing: ${missing.join(', ')}`)
  if (!plugin.locales.ru || !plugin.locales.en) throw new Error(`Game plugin "${plugin.id}" needs ru and en locales`)
  return Object.freeze(plugin)
}

/**
 * Reads `labelKey` ('a.b') from the plugin dictionary.
 * @param {object | undefined} dictionary   t.game.<id>
 * @param {string} key
 * @returns {string}
 */
export function pluginText(dictionary, key) {
  const value = key.split('.').reduce((node, part) => node?.[part], dictionary)
  return typeof value === 'string' ? value : key
}
