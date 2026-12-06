// ─────────────────────────────────────────────────────────────────────────────
//  games/bg3/toolConfig.js — Baldur's Gate 3 tooling (foundation §3).
//
//  LSLib Divine is downloaded on demand from the official Norbyte release; only
//  `Packed/Tools/` of the archive is installed. Version and SHA-256 are pinned
//  (the SHA-256 equals the GitHub API `digest` of the asset): there is no
//  "latest" lookup because the `list-package` output is parsed by hand
//  (divineCliUtils.js) and an LSLib update must pass the Divine tests first.
//  Divine.runtimeconfig.json requires Microsoft.NETCore.App 8.x.
// ─────────────────────────────────────────────────────────────────────────────
const { deepFreeze } = require('../../core/tools/manifest');

const DIVINE = deepFreeze({
  id: 'bg3-divine',
  name: 'LSLib Divine',
  kind: 'tool',
  required: true,
  version: '1.20.4',
  description: 'Распаковка и упаковка .pak',
  sources: [
    'https://github.com/Norbyte/lslib/releases/download/v1.20.4/ExportTool-v1.20.4.zip',
  ],
  sha256: '5e02368fb8acafda9b45acba37a3f3bf507fc3d65a083a159abbeab06337190e',
  sizeBytes: 5792327,
  archive: { type: 'zip', subdir: 'Packed/Tools/' },
  entry: 'Divine.exe',
  requires: [{ runtime: 'dotnet', framework: 'Microsoft.NETCore.App', major: 8 }],
});

/** .NET 8 shared framework needed by Divine (checked/installed, never downloaded by us). */
const DOTNET8 = deepFreeze({
  id: 'dotnet-8',
  name: '.NET 8 Runtime',
  kind: 'runtime',
  required: true,
  runtime: 'dotnet',
  framework: 'Microsoft.NETCore.App',
  major: 8,
  description: 'Нужен для LSLib Divine',
});

/** In display order. */
const TOOLS = Object.freeze([DIVINE, DOTNET8]);

module.exports = { DIVINE, DOTNET8, TOOLS };
