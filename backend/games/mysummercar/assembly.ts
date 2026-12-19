// Имя, версия и описание сборки .NET прямо из PE-файла, без dnlib и MscLocTool. Имя и версия —
// из таблицы Assembly метаданных CLI (ECMA-335 II.22.2): по имени патчер MSCLoc API находит
// загруженный мод, поэтому `targetAssembly` таблицы должен совпадать с ним точно. Описание — из
// ресурса версии (RT_VERSION), куда компилятор C# кладёт атрибуты сборки.
// В 1.x было два разборщика PE (assemblyName.js, assemblyInfo.js) без проверок границ, версию
// сборки 1.x не читала. Здесь один разборщик, и каждое чтение проверяет границы.
import { open, type FileHandle } from 'node:fs/promises';

export interface AssemblyInfo {
  /** CLI Assembly name (e.g. "MSCQualityTweaks"), null if not a .NET assembly. */
  name: string | null;
  /** "1.2.3.4" from the Assembly table, null if unavailable. */
  version: string | null;
  /** RT_VERSION Comments || FileDescription || ProductName, null if none. */
  description: string | null;
}

// Моды MSC обычно весят сотни килобайт; файл больше предела в память не читается.
const MAX_FILE_SIZE = 64 * 1024 * 1024;

const empty = (): AssemblyInfo => ({ name: null, version: null, description: null });

/**
 * Сведения о сборке из файла. Как в 1.x, без исключений: нет файла, ошибка чтения или файл
 * больше 64 МБ — все null.
 */
export async function readAssemblyInfo(path: string): Promise<AssemblyInfo> {
  let handle: FileHandle | undefined;
  try {
    handle = await open(path, 'r');
    const info = await handle.stat();
    if (!info.isFile() || info.size > MAX_FILE_SIZE) return empty();
    // Читается не больше размера из stat: файл, выросший во время чтения, не обойдёт предел.
    const bytes = new Uint8Array(info.size);
    let read = 0;
    while (read < bytes.length) {
      const { bytesRead } = await handle.read(bytes, read, bytes.length - read, read);
      if (bytesRead === 0) break;
      read += bytesRead;
    }
    return parseAssemblyInfo(bytes.subarray(0, read));
  } catch {
    return empty();
  } finally {
    await handle?.close();
  }
}

/** Same, from a buffer (for tests). Never throws on garbage: returns all nulls. */
export function parseAssemblyInfo(bytes: Uint8Array): AssemblyInfo {
  const info = empty();
  const reader = new Reader(bytes);
  let pe: Pe | null;
  try {
    pe = parsePe(reader);
  } catch {
    return info;
  }
  if (pe === null) return info;
  // Части независимы: битые метаданные не мешают прочитать описание, и наоборот.
  try {
    const row = readAssemblyRow(reader, pe);
    if (row !== null) {
      info.name = row.name;
      info.version = row.version;
    }
  } catch {
    // Битые метаданные: имя и версия остаются null.
  }
  try {
    info.description = readDescription(reader, pe);
  } catch {
    // Битый ресурс версии: описание остаётся null.
  }
  return info;
}

// ── Чтение с проверкой границ ───────────────────────────────────────────────────────────────

/** Выход за границы буфера: файл битый, разбор этой части прерывается. */
class Malformed extends Error {}

const utf8 = new TextDecoder('utf-8');
const utf16 = new TextDecoder('utf-16le');

class Reader {
  readonly length: number;
  private readonly bytes: Uint8Array;
  private readonly view: DataView;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.length = bytes.byteLength;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  check(offset: number, size: number): void {
    if (!Number.isSafeInteger(offset) || offset < 0 || size < 0 || offset + size > this.length) {
      throw new Malformed();
    }
  }

  u8(offset: number): number {
    this.check(offset, 1);
    return this.view.getUint8(offset);
  }

  u16(offset: number): number {
    this.check(offset, 2);
    return this.view.getUint16(offset, true);
  }

  u32(offset: number): number {
    this.check(offset, 4);
    return this.view.getUint32(offset, true);
  }

  /** Позиция завершающего нулевого байта (или `end`, если нуля нет). */
  end8(start: number, end: number): number {
    let stop = start;
    while (stop < end && this.u8(stop) !== 0) stop++;
    return stop;
  }

  /** Позиция завершающего нуля UTF-16 (или `end`, если нуля нет). */
  end16(start: number, end: number): number {
    let stop = start;
    while (stop + 2 <= end && this.u16(stop) !== 0) stop += 2;
    return Math.min(stop, end);
  }

  utf8(start: number, stop: number): string {
    this.check(start, stop - start);
    return utf8.decode(this.bytes.subarray(start, stop));
  }

  utf16(start: number, stop: number): string {
    this.check(start, stop - start);
    return utf16.decode(this.bytes.subarray(start, stop));
  }
}

const align4 = (value: number) => (value + 3) & ~3;

// ── PE ──────────────────────────────────────────────────────────────────────────────────────

interface Section {
  virtualAddress: number;
  rawSize: number;
  rawPointer: number;
}

interface Pe {
  /** Каталог данных PE по номеру (2 — ресурсы, 14 — заголовок CLI); null, если его нет. */
  directory(index: number): { rva: number; size: number } | null;
  /** RVA → смещение в файле. */
  offset(rva: number): number;
}

function parsePe(r: Reader): Pe | null {
  if (r.length < 0x40 || r.u16(0) !== 0x5a4d) return null; // 'MZ'
  const header = r.u32(0x3c);
  if (r.u32(header) !== 0x00004550) return null; // 'PE\0\0'
  const sectionCount = r.u16(header + 6);
  const optionalSize = r.u16(header + 20);
  const optional = header + 24;
  const magic = r.u16(optional);
  if (magic !== 0x10b && magic !== 0x20b) return null; // PE32 / PE32+
  const directoryCount = r.u32(optional + (magic === 0x20b ? 108 : 92));
  const directories = optional + (magic === 0x20b ? 112 : 96);

  const sections: Section[] = [];
  for (let i = 0; i < sectionCount; i++) {
    const at = optional + optionalSize + i * 40;
    sections.push({
      virtualAddress: r.u32(at + 12),
      rawSize: r.u32(at + 16),
      rawPointer: r.u32(at + 20),
    });
  }

  return {
    directory(index) {
      const at = directories + index * 8;
      // Каталог должен быть и объявлен, и помещаться в необязательный заголовок.
      if (index >= directoryCount || at + 8 > optional + optionalSize) return null;
      const rva = r.u32(at);
      return rva === 0 ? null : { rva, size: r.u32(at + 4) };
    },
    offset(rva) {
      // Только байты, которые есть в файле: хвост секции сверх rawSize — нули в памяти.
      for (const section of sections) {
        const delta = rva - section.virtualAddress;
        if (delta >= 0 && delta < section.rawSize) return section.rawPointer + delta;
      }
      throw new Malformed();
    },
  };
}

// ── Метаданные CLI ──────────────────────────────────────────────────────────────────────────

const ASSEMBLY_TABLE = 0x20;

/**
 * Колонка таблицы: число — фиксированный размер в байтах; 's'/'g'/'b' — индекс в кучу
 * #Strings/#GUID/#Blob; [таблицы, биты тега] — индекс в таблицу (простой — одна таблица, 0 бит).
 */
type Column = 2 | 4 | 's' | 'g' | 'b' | readonly [tables: readonly number[], tagBits: number];

const ref = (table: number): Column => [[table], 0];
const TYPE_DEF_OR_REF: Column = [[0x02, 0x01, 0x1b], 2];
const HAS_CONSTANT: Column = [[0x04, 0x08, 0x17], 2];
const HAS_CUSTOM_ATTRIBUTE: Column = [
  [
    0x06, 0x04, 0x01, 0x02, 0x08, 0x09, 0x0a, 0x00, 0x0e, 0x17, 0x14, 0x11, 0x1a, 0x1b, 0x20, 0x23,
    0x26, 0x27, 0x28, 0x2a, 0x2c, 0x2b,
  ],
  5,
];
const HAS_FIELD_MARSHAL: Column = [[0x04, 0x08], 1];
const HAS_DECL_SECURITY: Column = [[0x02, 0x06, 0x20], 2];
const MEMBER_REF_PARENT: Column = [[0x02, 0x01, 0x1a, 0x06, 0x1b], 3];
const HAS_SEMANTICS: Column = [[0x14, 0x17], 1];
const METHOD_DEF_OR_REF: Column = [[0x06, 0x0a], 1];
const MEMBER_FORWARDED: Column = [[0x04, 0x06], 1];
const CUSTOM_ATTRIBUTE_TYPE: Column = [[0x06, 0x0a], 3];
const RESOLUTION_SCOPE: Column = [[0x00, 0x1a, 0x23, 0x01], 2];

// Схемы таблиц 0x00–0x20 (ECMA-335 II.22): чтобы найти Assembly, надо знать размеры строк
// всех таблиц перед ней.
const SCHEMA: readonly (readonly Column[])[] = [
  [2, 's', 'g', 'g', 'g'], // 0x00 Module
  [RESOLUTION_SCOPE, 's', 's'], // 0x01 TypeRef
  [4, 's', 's', TYPE_DEF_OR_REF, ref(0x04), ref(0x06)], // 0x02 TypeDef
  [ref(0x04)], // 0x03 FieldPtr
  [2, 's', 'b'], // 0x04 Field
  [ref(0x06)], // 0x05 MethodPtr
  [4, 2, 2, 's', 'b', ref(0x08)], // 0x06 MethodDef
  [ref(0x08)], // 0x07 ParamPtr
  [2, 2, 's'], // 0x08 Param
  [ref(0x02), TYPE_DEF_OR_REF], // 0x09 InterfaceImpl
  [MEMBER_REF_PARENT, 's', 'b'], // 0x0a MemberRef
  [2, HAS_CONSTANT, 'b'], // 0x0b Constant
  [HAS_CUSTOM_ATTRIBUTE, CUSTOM_ATTRIBUTE_TYPE, 'b'], // 0x0c CustomAttribute
  [HAS_FIELD_MARSHAL, 'b'], // 0x0d FieldMarshal
  [2, HAS_DECL_SECURITY, 'b'], // 0x0e DeclSecurity
  [2, 4, ref(0x02)], // 0x0f ClassLayout
  [4, ref(0x04)], // 0x10 FieldLayout
  ['b'], // 0x11 StandAloneSig
  [ref(0x02), ref(0x14)], // 0x12 EventMap
  [ref(0x14)], // 0x13 EventPtr
  [2, 's', TYPE_DEF_OR_REF], // 0x14 Event
  [ref(0x02), ref(0x17)], // 0x15 PropertyMap
  [ref(0x17)], // 0x16 PropertyPtr
  [2, 's', 'b'], // 0x17 Property
  [2, ref(0x06), HAS_SEMANTICS], // 0x18 MethodSemantics
  [ref(0x02), METHOD_DEF_OR_REF, METHOD_DEF_OR_REF], // 0x19 MethodImpl
  ['s'], // 0x1a ModuleRef
  ['b'], // 0x1b TypeSpec
  [2, MEMBER_FORWARDED, 's', ref(0x1a)], // 0x1c ImplMap
  [4, ref(0x04)], // 0x1d FieldRVA
  [4, 4], // 0x1e EncLog
  [4], // 0x1f EncMap
  [4, 2, 2, 2, 2, 4, 'b', 's', 's'], // 0x20 Assembly
];

interface Stream {
  offset: number;
  size: number;
}

/** Заголовки потоков метаданных ('#~', '#Strings', …) со смещениями от начала файла. */
function readStreams(r: Reader, pe: Pe): Map<string, Stream> | null {
  const cli = pe.directory(14);
  if (cli === null) return null; // не сборка .NET
  const root = pe.offset(r.u32(pe.offset(cli.rva) + 8));
  if (r.u32(root) !== 0x424a5342) return null; // 'BSJB'
  let at = root + 16 + align4(r.u32(root + 12)); // за строкой версии среды
  const count = r.u16(at + 2);
  at += 4;
  const streams = new Map<string, Stream>();
  for (let i = 0; i < count; i++) {
    const offset = r.u32(at);
    const size = r.u32(at + 4);
    // Имя — ASCII до 32 байт с нулём, выровнено до 4 байт.
    const nameEnd = r.end8(at + 8, at + 8 + 32);
    // Повтор имени перекрывает прежний поток, как в 1.x.
    streams.set(r.utf8(at + 8, nameEnd), { offset: root + offset, size });
    at += 8 + align4(nameEnd - (at + 8) + 1);
  }
  return streams;
}

function readAssemblyRow(r: Reader, pe: Pe): { name: string | null; version: string } | null {
  const streams = readStreams(r, pe);
  const tables = streams?.get('#~') ?? streams?.get('#-');
  const strings = streams?.get('#Strings');
  if (tables === undefined || strings === undefined) return null;

  const heapSizes = r.u8(tables.offset + 6);
  const validLow = r.u32(tables.offset + 8);
  const validHigh = r.u32(tables.offset + 12);
  const rows = new Array<number>(64).fill(0);
  let at = tables.offset + 24;
  for (let table = 0; table < 64; table++) {
    const valid = table < 32 ? validLow >>> table : validHigh >>> (table - 32);
    if ((valid & 1) === 0) continue;
    rows[table] = r.u32(at);
    at += 4;
  }
  // Флаг 0x40: после числа строк лишние 4 байта (так пишут некоторые обфускаторы).
  if ((heapSizes & 0x40) !== 0) at += 4;
  if ((rows[ASSEMBLY_TABLE] ?? 0) === 0) return null; // модуль без манифеста сборки

  const heap = (bit: number) => ((heapSizes & bit) !== 0 ? 4 : 2);
  const sizes = { s: heap(0x01), g: heap(0x02), b: heap(0x04) };
  const columnSize = (column: Column): number => {
    if (typeof column === 'number') return column;
    if (typeof column === 'string') return sizes[column];
    const [refs, tagBits] = column;
    const most = Math.max(...refs.map((table) => rows[table] ?? 0));
    return most < 2 ** (16 - tagBits) ? 2 : 4;
  };
  const rowSize = (table: number) =>
    (SCHEMA[table] ?? []).reduce((sum, column) => sum + columnSize(column), 0);

  let row = at;
  for (let table = 0; table < ASSEMBLY_TABLE; table++) row += (rows[table] ?? 0) * rowSize(table);
  // Строка Assembly должна лежать внутри потока таблиц.
  if (row + rowSize(ASSEMBLY_TABLE) > tables.offset + tables.size) throw new Malformed();

  // HashAlgId(4) Major(2) Minor(2) Build(2) Revision(2) Flags(4) PublicKey Name Culture
  const version = [4, 6, 8, 10].map((field) => r.u16(row + field)).join('.');
  const nameAt = row + 16 + sizes.b;
  const index = sizes.s === 2 ? r.u16(nameAt) : r.u32(nameAt);
  if (index >= strings.size) throw new Malformed();
  const start = strings.offset + index;
  const name = r.utf8(start, r.end8(start, strings.offset + strings.size)).trim();
  return { name: name === '' ? null : name, version };
}

// ── Ресурс версии ───────────────────────────────────────────────────────────────────────────

const RT_VERSION = 16;
// [AssemblyDescription] → Comments, [AssemblyTitle] → FileDescription, [AssemblyProduct] → ProductName.
const WANTED: readonly string[] = ['Comments', 'FileDescription', 'ProductName'];
// VS_VERSIONINFO → StringFileInfo → StringTable → String: глубже ничего нужного нет.
const MAX_DEPTH = 4;

/** Смещение потомка в каталоге ресурсов: с числовым `id` или первого (`id` = null). */
function resourceChild(r: Reader, directory: number, id: number | null): number | null {
  const named = r.u16(directory + 12);
  const ids = r.u16(directory + 14);
  // Записи с числовым id идут после именованных.
  for (let i = id === null ? 0 : named; i < named + ids; i++) {
    const entry = directory + 16 + i * 8;
    if (id === null || r.u32(entry) === id) return r.u32(entry + 4);
  }
  return null;
}

const SUBDIRECTORY = 0x80000000;
const isSubdirectory = (offset: number) => offset >= SUBDIRECTORY;

/** Первый ресурс RT_VERSION: тип → имя → язык → данные. */
function findVersionResource(r: Reader, pe: Pe): { start: number; end: number } | null {
  const resources = pe.directory(2);
  if (resources === null) return null;
  const base = pe.offset(resources.rva);
  const type = resourceChild(r, base, RT_VERSION);
  if (type === null || !isSubdirectory(type)) return null;
  const name = resourceChild(r, base + (type - SUBDIRECTORY), null);
  if (name === null || !isSubdirectory(name)) return null;
  const language = resourceChild(r, base + (name - SUBDIRECTORY), null);
  if (language === null || isSubdirectory(language)) return null;
  const start = pe.offset(r.u32(base + language));
  const size = r.u32(base + language + 4);
  return { start, end: Math.min(start + size, r.length) };
}

/** Обход узлов VS_VERSIONINFO; узлы выровнены на 4 байта от начала ресурса. */
function collectStrings(
  r: Reader,
  start: number,
  end: number,
  base: number,
  depth: number,
  out: Map<string, string>,
): void {
  const align = (offset: number) => base + align4(offset - base);
  let node = start;
  while (node + 6 <= end) {
    const length = r.u16(node);
    if (length < 6) break;
    const valueLength = r.u16(node + 2);
    const isText = r.u16(node + 4) === 1;
    const nodeEnd = Math.min(node + length, end);
    const keyEnd = r.end16(node + 6, nodeEnd);
    const key = r.utf16(node + 6, keyEnd);
    const value = align(keyEnd + 2);
    if (valueLength > 0 && WANTED.includes(key) && !out.has(key)) {
      // У текста длина в символах; конец берётся не дальше узла.
      const stop = r.end16(value, Math.min(value + valueLength * 2, nodeEnd));
      const text = value < stop ? r.utf16(value, stop).trim() : '';
      if (text !== '') out.set(key, text);
    }
    const children = align(value + (isText ? valueLength * 2 : valueLength));
    if (children < nodeEnd && depth < MAX_DEPTH) {
      collectStrings(r, children, nodeEnd, base, depth + 1, out);
    }
    node = align(nodeEnd);
  }
}

function readDescription(r: Reader, pe: Pe): string | null {
  const resource = findVersionResource(r, pe);
  if (resource === null) return null;
  const strings = new Map<string, string>();
  collectStrings(r, resource.start, resource.end, resource.start, 1, strings);
  // Пустые после trim значения уже отброшены. В 1.x значение из одного пробела (так компилятор
  // пишет FileDescription без [AssemblyTitle]) закрывало следующий ключ, и описание было пустым.
  for (const key of WANTED) {
    const text = strings.get(key);
    if (text !== undefined) return text;
  }
  return null;
}
