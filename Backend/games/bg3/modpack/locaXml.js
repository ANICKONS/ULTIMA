// ─────────────────────────────────────────────────────────────────────────────
//  locaXml.js — read/write BG3 localization XML (the `.loca` text form).
//
//    <contentList>
//      <content contentuid="h…" version="1">Text with &lt;LSTag …&gt;</content>
//    </contentList>
//
//  A tolerant regex reader is used instead of a DOM parser: mod authors ship
//  hand-written files with stray characters, and the modpack scanner has to
//  read hundreds of them (plus the 30 MB vanilla file) quickly. Entity
//  decoding yields the in-game markup (`<LSTag …>`), the writer escapes it back.
// ─────────────────────────────────────────────────────────────────────────────

const CONTENT_RE = /<content\b([^>]*?)(?:\/>|>([\s\S]*?)<\/content\s*>)/g;
const ATTR_RE = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
// Characters that are not allowed in XML 1.0 documents.
// eslint-disable-next-line no-control-regex
const XML_INVALID_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decodeEntities(text) {
  return String(text).replace(/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g, (match, ent) => {
    if (ent[0] === '#') {
      const code = ent[1] === 'x' || ent[1] === 'X' ? parseInt(ent.slice(2), 16) : parseInt(ent.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    return NAMED[ent] ?? match;
  });
}

function encodeText(text) {
  return String(text)
    .replace(XML_INVALID_RE, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function encodeAttr(text) {
  return encodeText(text).replace(/"/g, '&quot;');
}

function parseAttrs(raw) {
  const attrs = {};
  let m;
  ATTR_RE.lastIndex = 0;
  while ((m = ATTR_RE.exec(raw)) !== null) attrs[m[1]] = m[2] ?? m[3] ?? '';
  return attrs;
}

/**
 * @param {string} xml
 * @returns {Array<{ uid: string, version: string, text: string }>} in file order;
 *          a handle repeated inside one file keeps its last occurrence.
 */
function parseLocaXml(xml) {
  const byUid = new Map();
  let m;
  CONTENT_RE.lastIndex = 0;
  while ((m = CONTENT_RE.exec(String(xml))) !== null) {
    const attrs = parseAttrs(m[1]);
    const uid = attrs.contentuid;
    if (!uid) continue;
    byUid.set(uid, { uid, version: attrs.version || '1', text: decodeEntities(m[2] ?? '') });
  }
  return [...byUid.values()];
}

/**
 * @param {Iterable<{ uid: string, version?: string, text: string }>} entries
 * @returns {string}
 */
function buildLocaXml(entries) {
  const lines = ['<?xml version="1.0" encoding="utf-8"?>', '<contentList>'];
  for (const e of entries) {
    lines.push(`  <content contentuid="${encodeAttr(e.uid)}" version="${encodeAttr(e.version || '1')}">${encodeText(e.text ?? '')}</content>`);
  }
  lines.push('</contentList>', '');
  return lines.join('\n');
}

function hasXmlInvalidChars(text) {
  XML_INVALID_RE.lastIndex = 0;
  return XML_INVALID_RE.test(String(text));
}

/** Drop characters that cannot be stored in a .loca (the writer drops them too). */
function sanitizeText(text) {
  return String(text ?? '').replace(XML_INVALID_RE, '');
}

module.exports = { parseLocaXml, buildLocaXml, decodeEntities, encodeText, hasXmlInvalidChars, sanitizeText };
