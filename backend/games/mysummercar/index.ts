// My Summer Car. Моды — сборки .NET (`.dll`) для MSCLoader. Строки извлекает и
// вставляет MscLocTool; перевод в игре показывает патчер MSCLoc API: ULTIMA ставит его в папку
// модов MSCLoader (`components`) и кладёт туда таблицы перевода (`pipeline.ts`, `install.ts`).
import type { GameModule } from '../contract';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { hasAnyFile } from '../shared/paths';
import { locateMods } from './loader';
import { mscPipeline } from './pipeline';
import { MSCLOC_API, MSCLOC_API_PREVIOUS, MSCLOC_TOOL } from './tools';

const isDir = (path: string) =>
  stat(path).then(
    (info) => info.isDirectory(),
    () => false,
  );

export const mysummercar: GameModule = {
  folder: 'MSC',
  descriptor: {
    id: 'mysummercar',
    name: 'My Summer Car',
    developer: 'Amistech Games',
    steamAppId: 516750,
    sourceExtensions: ['.dll', '.zip', '.rar'],
    features: {
      modpacks: false,
      dictionary: true,
      classifier: true,
      customStrings: true,
      install: true,
      autoTranslate: false,
      modUuid: false,
      xmlExchange: false,
      sampleMod: true,
    },
    tools: [
      {
        id: MSCLOC_TOOL.id,
        name: MSCLOC_TOOL.name,
        kind: 'tool',
        version: MSCLOC_TOOL.version,
        sizeBytes: MSCLOC_TOOL.sizeBytes,
        requiredFor: 'open',
      },
    ],
    components: [
      {
        id: MSCLOC_API.id,
        name: MSCLOC_API.name,
        version: MSCLOC_API.version,
        sizeBytes: MSCLOC_API.sizeBytes,
        requires: {
          name: 'MSCLoader',
          homepage: 'https://github.com/piotrulos/MSCModLoader/releases',
        },
      },
    ],
    packModes: ['patch', 'replace'],
  },
  packages: [MSCLOC_TOOL],
  pipeline: mscPipeline,
  // Пробный мод для обучения: исходник — assets-src/samples/mysummercar, сборка —
  // scripts/build-sample.mjs.
  sampleMod: 'mysummercar/UltimaSample.dll',
  runtimes: [],
  components: [
    {
      id: MSCLOC_API.id,
      package: MSCLOC_API,
      fileName: 'MSCLocAPI.dll',
      knownVersions: MSCLOC_API_PREVIOUS,
      // 1.x писала рядом версию в отдельном файле.
      leftovers: ['MSCLocAPI.version'],
      processes: ['mysummercar.exe'],
      locate: locateMods,
    },
  ],
  // Не только exe: в 1.x подходила любая папка с mysummercar.exe (MSC-13).
  validateGamePath: async (path) =>
    (await hasAnyFile(path, ['mysummercar.exe'])) && (await isDir(join(path, 'mysummercar_Data'))),
};
