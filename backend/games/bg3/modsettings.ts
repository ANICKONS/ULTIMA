// Порядок загрузки BG3: `PlayerProfiles/Public/modsettings.lsx`, формат Patch 7+ — плоский
// список `<node id="Mods"><children><node id="ModuleShortDesc">…</node>…`. Правка идёт по
// тексту: всё, кроме записи перевода, остаётся байт в байт (отступы, переводы строк,
// порядок, кодировка). Запись перевода оформляется по образцу записи оригинала.
import type { InstallOrder } from '@shared/projects';
import { AppError } from '../../core/errors';
import { decodeEntities, encodeAttr } from './loca-xml';

export interface ModuleEntry {
  folder: string;
  md5: string;
  name: string;
  publishHandle: string;
  uuid: string;
  version64: string;
}

/** Что стало с записью перевода (`InstallOrder`): см. `placeAfterOriginal`. */
export type PlaceStatus = InstallOrder;

interface Block {
  /** Начало пробелов перед узлом (конец предыдущего элемента). */
  lead: number;
  start: number;
  end: number;
  text: string;
  attrs: Record<string, string>;
}

const ATTRIBUTE_IDS: readonly (keyof ModuleEntry)[] = [
  'folder',
  'md5',
  'name',
  'publishHandle',
  'uuid',
  'version64',
];
const XML_ID: Record<keyof ModuleEntry, string> = {
  folder: 'Folder',
  md5: 'MD5',
  name: 'Name',
  publishHandle: 'PublishHandle',
  uuid: 'UUID',
  version64: 'Version64',
};
const XML_TYPE: Record<keyof ModuleEntry, string> = {
  folder: 'LSString',
  md5: 'LSString',
  name: 'LSString',
  publishHandle: 'uint64',
  uuid: 'guid',
  version64: 'int64',
};

const formatError = (message: string): AppError =>
  new AppError('UNSUPPORTED_FORMAT', message, { reason: 'modsettings-format' });

function readAttrs(block: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const match of block.matchAll(/<attribute\b([^>]*?)\/?>/g)) {
    const raw = match[1] ?? '';
    const id = /\bid="([^"]*)"/.exec(raw)?.[1];
    const value = /\bvalue="([^"]*)"/.exec(raw)?.[1];
    if (id !== undefined && value !== undefined) out[id] = decodeEntities(value);
  }
  return out;
}

/** Записи списка `Mods` по порядку. `null` — списка нет или он пуст (`<node id="Mods" />`). */
function readMods(xml: string): { blocks: Block[]; insertAt: number } | null {
  if (/<node\s+id="ModOrder"/i.test(xml)) {
    throw formatError('modsettings.lsx uses the pre-Patch 7 ModOrder format');
  }
  return parseMods(xml);
}

/**
 * Модули порядка загрузки по порядку, только для чтения (профиль MO2). Старый узел `ModOrder`
 * рядом с `Mods` допускается: плагин BG3 для MO2 пишет оба, порядок у них один.
 */
export function listModules(xml: string): ModuleEntry[] {
  return (parseMods(xml)?.blocks ?? []).map(({ attrs }) => ({
    folder: attrs.Folder ?? '',
    md5: attrs.MD5 ?? '',
    name: attrs.Name ?? '',
    publishHandle: attrs.PublishHandle ?? '',
    uuid: (attrs.UUID ?? '').toLowerCase(),
    version64: attrs.Version64 ?? '',
  }));
}

function parseMods(xml: string): { blocks: Block[]; insertAt: number } | null {
  const open = /<node\s+id="Mods"\s*(\/?)>/i.exec(xml);
  if (open === null) throw formatError('modsettings.lsx has no Mods node');
  if (open[1] === '/') return null;
  let at = open.index + open[0].length;
  const skip = () => {
    while (at < xml.length && /\s/.test(xml[at] ?? '')) at += 1;
  };
  skip();
  if (xml.startsWith('</node>', at)) return null;
  const children = /^<children\s*>/i.exec(xml.slice(at, at + 32));
  if (children === null) throw formatError('Mods node has no children list');
  at += children[0].length;
  const blocks: Block[] = [];
  for (;;) {
    const lead = at;
    skip();
    if (/^<\/children\s*>/i.test(xml.slice(at, at + 16))) return { blocks, insertAt: lead };
    if (!/^<node\s+id="ModuleShortDesc"\s*>/i.test(xml.slice(at, at + 48))) {
      throw formatError('Unexpected element in the Mods list');
    }
    // У записи нет вложенных узлов: её конец — первый закрывающий тег.
    const close = xml.indexOf('</node>', at);
    if (close === -1) throw formatError('ModuleShortDesc is not closed');
    const end = close + '</node>'.length;
    const text = xml.slice(at, end);
    blocks.push({ lead, start: at, end, text, attrs: readAttrs(text) });
    at = end;
  }
}

const uuidOf = (block: Block): string => (block.attrs.UUID ?? '').toLowerCase();

/** Запись по образцу соседней: подставляются только значения атрибутов. */
function fromTemplate(template: string, entry: ModuleEntry, newline: string): string {
  let text = template;
  let complete = true;
  for (const key of ATTRIBUTE_IDS) {
    const pattern = new RegExp(`(<attribute\\s+id="${XML_ID[key]}"[^>]*?\\bvalue=")[^"]*(")`);
    if (!pattern.test(text)) complete = false;
    text = text.replace(
      pattern,
      (_, head: string, tail: string) => `${head}${encodeAttr(entry[key])}${tail}`,
    );
  }
  if (complete) return text;
  // Образец без какого-то атрибута — запись целиком по правилам игры, отступы образца.
  const indent = /\n([ \t]*)<attribute/.exec(template)?.[1] ?? '    ';
  const closeIndent = /\n([ \t]*)<\/node>\s*$/.exec(template)?.[1] ?? '';
  const lines = ATTRIBUTE_IDS.map(
    (key) =>
      `${indent}<attribute id="${XML_ID[key]}" type="${XML_TYPE[key]}" value="${encodeAttr(entry[key])}"/>`,
  );
  return ['<node id="ModuleShortDesc">', ...lines, `${closeIndent}</node>`].join(newline);
}

function sameEntry(block: Block, entry: ModuleEntry): boolean {
  return ATTRIBUTE_IDS.every((key) => (block.attrs[XML_ID[key]] ?? '') === entry[key]);
}

/**
 * Поставить перевод в порядок загрузки сразу после оригинала. Повторная установка
 * обновляет запись на месте; запись не там — переносится к оригиналу. Чужой мод с той же
 * папкой — конфликт: игра не различила бы два пака `<Folder>.pak`.
 */
export function placeAfterOriginal(
  xml: string,
  entry: ModuleEntry,
  /** `null` — у оригинала нет meta.lsx: перевод ставится в конец списка. */
  originalUuid: string | null,
): { xml: string; status: PlaceStatus } {
  const mods = readMods(xml);
  const uuid = entry.uuid.toLowerCase();
  const blocks = mods?.blocks ?? [];
  const taken = blocks.find(
    (block) =>
      (block.attrs.Folder ?? '').toLowerCase() === entry.folder.toLowerCase() &&
      uuidOf(block) !== uuid,
  );
  if (taken !== undefined) {
    throw new AppError('CONFLICT', 'Another mod in the load order uses the same folder', {
      reason: 'folder-taken',
      name: taken.attrs.Name ?? taken.attrs.Folder ?? '',
    });
  }
  const originalIndex =
    originalUuid === null
      ? blocks.findIndex((block) => uuidOf(block) === uuid) - 1
      : blocks.findIndex((block) => uuidOf(block) === originalUuid.toLowerCase());
  if (originalUuid === null && originalIndex === -2) {
    // Перевода ещё нет: в конец, по образцу последней записи.
    const last = blocks.at(-1);
    if (last === undefined) return { xml, status: 'not-listed' };
    const newline = xml.includes('\r\n') ? '\r\n' : '\n';
    const insertion = xml.slice(last.lead, last.start) + fromTemplate(last.text, entry, newline);
    return { xml: xml.slice(0, last.end) + insertion + xml.slice(last.end), status: 'added' };
  }
  const original = blocks[originalIndex];
  if (original === undefined) {
    // Без meta.lsx оригинала запись перевода — первая в списке: обновить на месте.
    const first = blocks[0];
    if (originalUuid === null && first !== undefined && uuidOf(first) === uuid) {
      if (sameEntry(first, entry)) return { xml, status: 'unchanged' };
      const updated = fromTemplate(first.text, entry, xml.includes('\r\n') ? '\r\n' : '\n');
      return { xml: xml.slice(0, first.start) + updated + xml.slice(first.end), status: 'updated' };
    }
    return { xml, status: 'not-listed' };
  }

  const newline = xml.includes('\r\n') ? '\r\n' : '\n';
  const lead = xml.slice(original.lead, original.start);
  const ownIndex = blocks.findIndex((block) => uuidOf(block) === uuid);
  const own = blocks[ownIndex];

  if (own !== undefined && ownIndex === originalIndex + 1) {
    if (sameEntry(own, entry)) return { xml, status: 'unchanged' };
    const updated = fromTemplate(own.text, entry, newline);
    return { xml: xml.slice(0, own.start) + updated + xml.slice(own.end), status: 'updated' };
  }

  const insertion = lead + fromTemplate(original.text, entry, newline);
  if (own === undefined) {
    return {
      xml: xml.slice(0, original.end) + insertion + xml.slice(original.end),
      status: 'added',
    };
  }
  // Запись перевода есть, но не сразу после оригинала: убрать её вместе с отступом перед ней.
  const moved =
    ownIndex < originalIndex
      ? xml.slice(0, own.lead) +
        xml.slice(own.end, original.end) +
        insertion +
        xml.slice(original.end)
      : xml.slice(0, original.end) +
        insertion +
        xml.slice(original.end, own.lead) +
        xml.slice(own.end);
  return { xml: moved, status: 'moved' };
}
