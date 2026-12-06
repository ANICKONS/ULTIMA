/** Realistic sample data for browser development (`ULTIMA_WEB=1`). */

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const ago = (ms) => new Date(Date.now() - ms).toISOString()

/** @type {import('../api/games.js').GameMeta[]} */
export const GAMES = [
  { id: 'bg3', name: "Baldur's Gate 3", shortName: 'BG3', folder: 'BG3', fileTypes: ['.pak', '.zip', '.rar'], features: { modpack: true } },
  { id: 'mysummercar', name: 'My Summer Car', shortName: 'MSC', folder: 'MSC', fileTypes: ['.dll', '.zip', '.rar'], features: {} },
]

/** @returns {Record<string, import('../api/integration.js').IntegrationStatus>} */
export function createIntegrationState() {
  return {
    bg3: {
      gameId: 'bg3',
      ready: false,
      gamePath: { path: 'D:\\SteamLibrary\\steamapps\\common\\Baldurs Gate 3', source: 'detected', valid: true },
      tools: [
        {
          id: 'bg3-divine', name: 'LSLib Divine', kind: 'tool', required: true, version: '1.20.4',
          installedVersion: null, state: 'missing', sizeBytes: 5_792_327, description: 'Распаковка и упаковка .pak',
        },
        {
          id: 'dotnet-8', name: '.NET 8', kind: 'runtime', required: true, version: '8.0.11',
          installedVersion: '8.0.11', state: 'installed', sizeBytes: 29_360_128, description: 'Среда выполнения для LSLib',
        },
      ],
      modOrganizer: { instanceDir: null, profile: null, profiles: [] },
    },
    mysummercar: {
      gameId: 'mysummercar',
      ready: true,
      gamePath: { path: null, source: null, valid: false },
      tools: [
        {
          id: 'msc-tool', name: 'MscLocTool', kind: 'tool', required: true, version: '1.1.0',
          installedVersion: '1.1.0', state: 'installed', sizeBytes: 68_157_440, description: 'Извлечение и вставка строк в DLL',
        },
        {
          id: 'msc-patcher', name: 'MSCLoc API', kind: 'tool', required: false, version: '1.1.1',
          installedVersion: '1.1.0', state: 'update', sizeBytes: 1_048_576, description: 'Патчер перевода для MSCLoader',
        },
      ],
      patcher: { installed: false, installedVersion: null, version: '1.1.1', upToDate: false },
    },
  }
}

/** Steam detection succeeds only for these games (MSC shows the "not found" path). */
export const DETECTED_PATHS = {
  bg3: 'D:\\SteamLibrary\\steamapps\\common\\Baldurs Gate 3',
}

/** Game folders that "Choose…" returns in the mock dialog. */
export const PICKED_PATHS = {
  bg3: 'C:\\Games\\Baldurs Gate 3',
  mysummercar: 'D:\\SteamLibrary\\steamapps\\common\\My Summer Car',
}

export const PICKED_MO2 = {
  instanceDir: 'D:\\Modding\\MO2\\BG3',
  profile: 'DIQ',
  profiles: ['Default', 'DIQ', 'Vanilla+'],
}

const project = (id, name, sourceFile, updatedAgo, total, translated) => ({
  id,
  gameId: 'bg3',
  name,
  sourceFile,
  targetLanguage: 'ru',
  createdAt: ago(updatedAgo + 3 * DAY),
  updatedAt: ago(updatedAgo),
  stats: { total, translated },
})

/** @type {Record<string, import('../api/projects.js').ProjectSummary[]>} */
export const PROJECTS = {
  bg3: [
    project('3f8c2a10-5d1e-4c55-9a2b-1c0e7f6d9a01', '5R Fount of Moonlight_RU', '5R_FountofMoonlight.pak', 18 * MINUTE, 142, 142),
    project('9b1e4d22-7a3f-4f0c-8e6d-2b5a9c7e1f02', 'Advanced Tabletop Spells', 'AdvancedTTSpells.pak', 3 * HOUR, 2980, 1240),
    project('c4d7e8f3-1b2a-4c9d-a0e5-3f6b8d2c4e03', '5e Spells', '5eSpells.zip', 26 * HOUR, 6215, 5402),
    project('e2a9b7c1-4f6d-4a8e-9c3b-5d1f7e9a2b04', 'Absolutes Laboratory', 'Absolutes_Laboratory.pak', 4 * DAY, 811, 96),
    project('a7f3c9e5-2d8b-4e1a-b6c4-7e9d1f3a5c05', 'Additional Grove Raid Dialogue Options', 'Additional Grove Raid Dialogue Options.rar', 9 * DAY, null, 0),
    project('b5e1d3f7-9c2a-4b8e-a4d6-8f2c4e6a8b06', 'A.P.E.X. – Additional Photo Mode Expressions', 'Additional_Photomode_Expressions.pak', 17 * DAY, 58, 58),
    project('d9c4a2e6-3b7f-4d1c-8a5e-9b3d5f7c1e07', 'Agile Armor', 'AgileArmor.pak', 41 * DAY, 37, 12),
  ],
  mysummercar: [],
}
