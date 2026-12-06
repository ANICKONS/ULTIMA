// ─────────────────────────────────────────────────────────────────────────────
//  metaLsx.js — minimal reader/writer for meta.lsx and modsettings.lsx.
//  Only the fields the modpack pipeline needs: module identity and load order.
// ─────────────────────────────────────────────────────────────────────────────

const { decodeEntities, encodeText } = require('./locaXml');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function readAttributes(block) {
  const out = {};
  const re = /<attribute\b[^>]*\bid="([^"]+)"[^>]*\bvalue="([^"]*)"[^>]*\/?>/g;
  let m;
  while ((m = re.exec(block)) !== null) {
    if (!(m[1] in out)) out[m[1]] = decodeEntities(m[2]);
  }
  return out;
}

/**
 * Read the ModuleInfo attributes of a meta.lsx file.
 * @returns {{ uuid: string, folder: string, name: string, author: string, version64: string } | null}
 */
function parseMetaLsx(xml) {
  const text = String(xml || '');
  const start = text.search(/<node\s+id="ModuleInfo"\s*>/i);
  if (start === -1) return null;
  // ModuleInfo's own attributes come before its <children> block
  // (PublishVersion / TargetModes / Scripts nodes carry their own attributes).
  const rest = text.slice(start);
  const childrenAt = rest.search(/<children\s*>/i);
  const block = childrenAt === -1 ? rest : rest.slice(0, childrenAt);
  const a = readAttributes(block);
  return {
    uuid: a.UUID || '',
    folder: a.Folder || '',
    name: a.Name || '',
    author: a.Author || '',
    version64: a.Version64 || a.Version || '',
  };
}

/**
 * Read the module load order from modsettings.lsx (first entry loads first).
 * @returns {Array<{ uuid: string, folder: string, name: string }>}
 */
function parseModSettings(xml) {
  const text = String(xml || '');
  const modsAt = text.search(/<node\s+id="Mods"\s*>/i);
  const scope = modsAt === -1 ? text : text.slice(modsAt);
  const order = [];
  const re = /<node\s+id="ModuleShortDesc"\s*>([\s\S]*?)<\/node>/gi;
  let m;
  while ((m = re.exec(scope)) !== null) {
    const a = readAttributes(m[1]);
    if (a.UUID) order.push({ uuid: a.UUID.toLowerCase(), folder: a.Folder || '', name: a.Name || '' });
  }
  return order;
}

/** Encode "major.minor.revision.build" as BG3 Version64. */
function encodeVersion64(major, minor, revision, build) {
  const v = (BigInt(major) << 55n) | (BigInt(minor) << 47n) | (BigInt(revision) << 31n) | BigInt(build);
  return v.toString();
}

function attr(value) {
  return encodeText(value).replace(/"/g, '&quot;');
}

/**
 * Standalone meta.lsx for a translation pack. It declares no dependencies: a
 * modpack translation covers hundreds of mods and must not be disabled by the
 * game when one of them is missing or has a different version.
 */
function buildMetaLsx({ name, folder, uuid, author = '', description = '', version64 }) {
  return `<?xml version="1.0" encoding="utf-8"?>
<save>
  <version major="4" minor="8" revision="0" build="500" />
  <region id="Config">
    <node id="root">
      <children>
        <node id="Dependencies" />
        <node id="ModuleInfo">
          <attribute id="Author" type="LSString" value="${attr(author)}" />
          <attribute id="CharacterCreationLevelName" type="FixedString" value="" />
          <attribute id="Description" type="LSString" value="${attr(description)}" />
          <attribute id="Folder" type="LSString" value="${attr(folder)}" />
          <attribute id="LobbyLevelName" type="FixedString" value="" />
          <attribute id="MD5" type="LSString" value="" />
          <attribute id="MainMenuBackgroundVideo" type="FixedString" value="" />
          <attribute id="MenuLevelName" type="FixedString" value="" />
          <attribute id="Name" type="LSString" value="${attr(name)}" />
          <attribute id="NumPlayers" type="uint8" value="4" />
          <attribute id="PhotoBooth" type="FixedString" value="" />
          <attribute id="PublishHandle" type="uint64" value="0" />
          <attribute id="StartupLevelName" type="FixedString" value="" />
          <attribute id="Tags" type="LSString" value="" />
          <attribute id="Type" type="FixedString" value="Add-on" />
          <attribute id="UUID" type="FixedString" value="${attr(uuid)}" />
          <attribute id="Version64" type="int64" value="${attr(version64)}" />
          <children>
            <node id="PublishVersion">
              <attribute id="Version64" type="int64" value="${attr(version64)}" />
            </node>
            <node id="TargetModes">
              <children>
                <node id="Target">
                  <attribute id="Object" type="FixedString" value="Story" />
                </node>
              </children>
            </node>
          </children>
        </node>
      </children>
    </node>
  </region>
</save>
`;
}

module.exports = { parseMetaLsx, parseModSettings, buildMetaLsx, encodeVersion64, UUID_RE };
