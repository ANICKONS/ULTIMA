// ─────────────────────────────────────────────────────────────────────────────
//  toolConfig.js — My Summer Car downloadable tooling.
//
//  MSC needs two per-game tools, neither bundled in the installer. Both are
//  release assets of the ULTIMA_TOOLS repo, downloaded on demand by the core
//  tool manager into <userData>/Tools/MSC/<toolId>/<version>/:
//
//    • MscLocTool.exe  — dnlib CLI (extract / inject). Required to open and to
//                        build (replace mode) any MSC mod.
//    • MSCLocAPI.dll   — MSCLoader runtime patcher (MSCLoc API), installed once
//                        into <game>/Mods by the game integration.
//
//  Versions, SHA-256 and sizes are pinned here (review T1/T2): a new tool
//  release reaches users only through an app release. The digests come from the
//  GitHub API `digest` field of each release asset.
//  scripts/release-tool.js bumps `version` and the tag inside each block, but
//  does not yet update `sha256`/`sizeBytes`: update those by hand (or in the
//  script) on every tool release, otherwise installs fail with CHECKSUM_MISMATCH.
//
//  `versionFile`, `sizeMb` and `downloadUrl` are read only by the 1.x modules
//  (dll_utils/*, legacyModule.js) that are not ported yet.
// ─────────────────────────────────────────────────────────────────────────────

// The repository moved from N1ko-Pro to ANICKONS; GitHub redirects the old
// URLs, which stay as the fallback source.
const releaseAsset = (tag, file) =>
  `https://github.com/ANICKONS/ULTIMA_TOOLS/releases/download/${tag}/${file}`;
const legacyReleaseAsset = (tag, file) =>
  `https://github.com/N1ko-Pro/ULTIMA_TOOLS/releases/download/${tag}/${file}`;

// ── GitHub coordinates (1.x dynamic "latest patcher" lookup, not used by 2.0) ─
const GH_TOOLS_OWNER = 'N1ko-Pro';
const GH_TOOLS_REPO = 'ULTIMA_TOOLS';
const PATCHER_TAG_PREFIX = 'MSCLoc-API-v';

// ── MscLocTool (dnlib extract/inject) ────────────────────────────────────────
const MSC_TOOL = Object.freeze({
  id: 'msc-tool',
  name: 'MscLocTool',
  version: '1.1.0',
  kind: 'tool',
  required: true,
  description: 'Извлечение и внедрение строк в .dll',
  fileName: 'MscLocTool.exe',
  archive: null,
  sources: Object.freeze([
    releaseAsset('msc-tools-v1.1.0', 'MscLocTool.exe'),
    legacyReleaseAsset('msc-tools-v1.1.0', 'MscLocTool.exe'),
  ]),
  sha256: '39fe1c81e22bc309d56ea71f4f0e2664ad82049c25afac06182376a1b6da9828',
  sizeBytes: 68670291,
  versionFile: 'MscLocTool.version',
  sizeMb: 65,
  downloadUrl: legacyReleaseAsset('msc-tools-v1.1.0', 'MscLocTool.exe'),
});

// ── MSCLoc API (runtime MSCLoader patcher) ───────────────────────────────────
const MSC_PATCHER = Object.freeze({
  id: 'msc-patcher',
  name: 'MSCLoc API',
  version: '1.1.1',
  kind: 'tool',
  required: false,
  description: 'Патчер перевода для MSCLoader',
  fileName: 'MSCLocAPI.dll',
  archive: null,
  sources: Object.freeze([
    releaseAsset('MSCLoc-API-v1.1.1', 'MSCLocAPI.dll'),
    legacyReleaseAsset('MSCLoc-API-v1.1.1', 'MSCLocAPI.dll'),
  ]),
  sha256: '4fb9bf4e1b66f4c01c2edf0d893ed7a888e4e701541dec07b379f478d651a67f',
  sizeBytes: 18432,
  versionFile: 'MSCLocAPI.version',
  sizeMb: 1,
  downloadUrl: legacyReleaseAsset('MSCLoc-API-v1.1.1', 'MSCLocAPI.dll'),
});

// All MSC tools, in display order.
const TOOLS = Object.freeze([MSC_TOOL, MSC_PATCHER]);

function getTool(id) {
  return TOOLS.find((t) => t.id === id) || null;
}

module.exports = {
  MSC_TOOL,
  MSC_PATCHER,
  TOOLS,
  getTool,
  GH_TOOLS_OWNER,
  GH_TOOLS_REPO,
  PATCHER_TAG_PREFIX,
  // ── 1.x exports (MscLocTool) kept for the unported modules ─────────────────
  TOOL_VERSION: MSC_TOOL.version,
  EXE_NAME: MSC_TOOL.fileName,
  VERSION_FILE: MSC_TOOL.versionFile,
  DOWNLOAD_URL: MSC_TOOL.downloadUrl,
  SIZE_MB: MSC_TOOL.sizeMb,
};
