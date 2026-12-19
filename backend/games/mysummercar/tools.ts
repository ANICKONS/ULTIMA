import type { ToolPackage } from '../../services/tools/tool-manager';

/**
 * MscLocTool 1.1.0: self-contained single-file (net8.0, win-x64), .NET не нужен.
 * Хэш сверен с digest ассета в GitHub API. Релиз пока помечен prerelease — это не мешает:
 * версия и SHA-256 закреплены здесь, «последний релиз» не запрашивается.
 */
export const MSCLOC_TOOL: ToolPackage = {
  id: 'mscloc-tool',
  name: 'MscLocTool',
  version: '1.1.0',
  sources: [
    'https://github.com/ANICKONS/ULTIMA_TOOLS/releases/download/msc-tools-v1.1.0/MscLocTool.exe',
  ],
  sha256: '39fe1c81e22bc309d56ea71f4f0e2664ad82049c25afac06182376a1b6da9828',
  sizeBytes: 68_670_291,
  archive: null,
  entry: 'MscLocTool.exe',
};

/**
 * MSCLoc API 1.1.1 — мод MSCLoader, который показывает перевод модов в игре по таблицам
 * `Mods\Config\MSCLocAPI\<мод>.json`. Ставится в папку модов (`components`). Хэш сверен с
 * digest ассета в GitHub API и с самим файлом (декабрь 2026); версии в файле нет (0.0.0.0),
 * поэтому копии в игре узнаются по SHA-256.
 */
export const MSCLOC_API: ToolPackage = {
  id: 'mscloc-api',
  name: 'MSCLoc API',
  version: '1.1.1',
  sources: [
    'https://github.com/ANICKONS/ULTIMA_TOOLS/releases/download/MSCLoc-API-v1.1.1/MSCLocAPI.dll',
  ],
  sha256: '4fb9bf4e1b66f4c01c2edf0d893ed7a888e4e701541dec07b379f478d651a67f',
  sizeBytes: 18_432,
  archive: null,
  entry: 'MSCLocAPI.dll',
};

/** Прежние выпуски MSCLoc API (ставила 1.x): SHA-256 → версия. */
export const MSCLOC_API_PREVIOUS: Readonly<Record<string, string>> = {
  '92395175f102601599694d1ce1b4828ac24814e9098333d8f6aeb9a55a9a899a': '1.1.0',
};
