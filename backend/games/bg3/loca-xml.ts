// Текстовая форма локализации BG3 (то, во что Divine переводит `.loca`):
//
//   <contentList>
//     <content contentuid="h…" version="1">Text with &lt;LSTag …&gt;</content>
//   </contentList>
//
// Читается терпимым разбором по регулярному выражению, а не DOM: авторы модов присылают
// файлы, написанные руками, с лишними символами (перенесено из 1.x `modpack/locaXml.js`).
// Сущности раскрываются в игровую разметку (`<LSTag …>`), запись экранирует обратно.

export interface LocaEntry {
  uid: string;
  version: string;
  text: string;
}

const CONTENT_RE = /<content\b([^>]*?)(?:\/>|>([\s\S]*?)<\/content\s*>)/g;
const ATTR_RE = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
/** Символы, недопустимые в документах XML 1.0. */
// eslint-disable-next-line no-control-regex -- управляющие символы и есть то, что ищем
const XML_INVALID_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;
const NAMED: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

export function decodeEntities(text: string): string {
  return text.replace(
    /&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g,
    (match, entity: string) => {
      if (entity.startsWith('#')) {
        const hex = entity[1] === 'x' || entity[1] === 'X';
        const code = hex
          ? Number.parseInt(entity.slice(2), 16)
          : Number.parseInt(entity.slice(1), 10);
        return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : match;
      }
      return NAMED[entity] ?? match;
    },
  );
}

export function encodeText(text: string): string {
  return (
    text
      .replace(XML_INVALID_RE, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      // Голый \r парсер XML превратил бы в \n: строка изменилась бы после упаковки.
      .replace(/\r/g, '&#xD;')
  );
}

export function encodeAttr(text: string): string {
  return encodeText(text).replace(/"/g, '&quot;');
}

function parseAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const match of raw.matchAll(ATTR_RE)) {
    const name = match[1];
    if (name !== undefined) attrs[name] = match[2] ?? match[3] ?? '';
  }
  return attrs;
}

/**
 * Все записи файла в исходном порядке, включая повторы одного хэндла: при сборке
 * перевода повторы сохраняются, как в оригинале.
 */
export function parseLocaXml(xml: string): LocaEntry[] {
  const entries: LocaEntry[] = [];
  for (const match of xml.matchAll(CONTENT_RE)) {
    const attrs = parseAttrs(match[1] ?? '');
    const uid = attrs.contentuid;
    if (uid === undefined || uid === '') continue;
    // Переводы строк — как у парсера XML: голые \r\n и \r становятся \n (Divine пишет \r\n,
    // а в самой игре строка хранится с \n); \r, записанный сущностью &#xD;, сохраняется.
    const raw = (match[2] ?? '').replace(/\r\n?/g, '\n');
    entries.push({ uid, version: attrs.version ?? '1', text: decodeEntities(raw) });
  }
  return entries;
}

export function buildLocaXml(entries: Iterable<LocaEntry>): string {
  const lines = ['<?xml version="1.0" encoding="utf-8"?>', '<contentList>'];
  for (const entry of entries) {
    lines.push(
      `  <content contentuid="${encodeAttr(entry.uid)}" version="${encodeAttr(entry.version)}">${encodeText(entry.text)}</content>`,
    );
  }
  lines.push('</contentList>', '');
  return lines.join('\n');
}

export function hasXmlInvalidChars(text: string): boolean {
  XML_INVALID_RE.lastIndex = 0;
  const found = XML_INVALID_RE.test(text);
  XML_INVALID_RE.lastIndex = 0;
  return found;
}

/** Убирает символы, которые нельзя сохранить в `.loca` (запись убирает их тоже). */
export function sanitizeLocaText(text: string): string {
  return text.replace(XML_INVALID_RE, '');
}
