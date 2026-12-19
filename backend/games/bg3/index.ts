// Baldur's Gate 3. Моды — `.pak` (и архивы с ними); локализация — `.loca`/`.xml`.
// Распаковка и сборка паков — LSLib Divine (Norbyte), ему нужен .NET 8.
import type { GameModule } from '../contract';
import { hasAnyFile } from '../shared/paths';
import { dotnetRuntime } from '../shared/runtimes';
import { tagGrammar } from '../../translation/markup';
import { bg3Modpacks } from './mo2';
import { bg3OfficialDictionary } from './official-dictionary';
import { bg3Pipeline } from './pipeline';
import { bg3Style } from './style';
import { DIVINE } from './tools';

export const bg3: GameModule = {
  folder: 'BG3',
  pipeline: bg3Pipeline,
  // Строки модов BG3 — английские; разметка — LSTag, b, i, font, br и плейсхолдеры [1].
  translation: { source: 'en', grammar: tagGrammar, style: bg3Style },
  // Официальные термины — из английской и русской локализации игры и её Stats.
  dictionary: bg3OfficialDictionary,
  // Сборки — профили Mod Organizer 2.
  modpacks: bg3Modpacks,
  // Пробный мод для обучения: исходники — assets-src/samples/bg3, сборка — scripts/build-sample.mjs.
  sampleMod: 'bg3/UltimaSample.pak',
  descriptor: {
    id: 'bg3',
    name: "Baldur's Gate 3",
    developer: 'Larian Studios',
    steamAppId: 1086940,
    sourceExtensions: ['.pak', '.zip', '.rar'],
    features: {
      modpacks: true,
      dictionary: true,
      classifier: false,
      customStrings: false,
      install: true,
      autoTranslate: true,
      modUuid: true,
      xmlExchange: true,
      sampleMod: true,
    },
    tools: [
      {
        id: DIVINE.id,
        name: DIVINE.name,
        kind: 'tool',
        version: DIVINE.version,
        sizeBytes: DIVINE.sizeBytes,
        requiredFor: 'open',
      },
      {
        id: 'dotnet8',
        name: '.NET 8 Runtime',
        kind: 'runtime',
        version: '8.0',
        sizeBytes: 0,
        requiredFor: 'open',
        homepage: 'https://dotnet.microsoft.com/download/dotnet/8.0',
        installVia: 'winget',
      },
    ],
    components: [],
    packModes: [],
  },
  packages: [DIVINE],
  runtimes: [dotnetRuntime('dotnet8', 8, { wingetId: 'Microsoft.DotNet.Runtime.8' })],
  components: [],
  validateGamePath: (path) => hasAnyFile(path, ['bin/bg3.exe', 'bin/bg3_dx11.exe']),
};
