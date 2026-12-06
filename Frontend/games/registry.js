import bg3 from './bg3/index.js'
import mysummercar from './mysummercar/index.js'

/** The only list of game plugins in the renderer. */
const PLUGINS = [bg3, mysummercar]

const byId = new Map(PLUGINS.map((plugin) => [plugin.id, plugin]))

/** @param {string | null | undefined} id @returns {import('./contract.js').GamePlugin | null} */
export const getPlugin = (id) => (id ? byId.get(id) ?? null : null)

/** Plugin dictionaries for LocaleProvider (`t.game.<id>`). */
export const gameLocales = Object.freeze(Object.fromEntries(PLUGINS.map((plugin) => [plugin.id, plugin.locales])))
