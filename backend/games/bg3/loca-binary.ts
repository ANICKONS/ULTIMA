// Двоичный `.loca` (LSLib `LocaReader` / `LocaWriter`): заголовок `LOCA`, число записей, смещение текстов;
// записи по 70 байт — ключ (64 байта, UTF-8 до нуля), версия (u16), длина текста с нулём (u32);
// затем тексты подряд. Читается без Divine: в сборке тысячи файлов, а запуск Divine на каждый
// стоит ≈ 0,2 с. Чтение сверено с `convert-loca` Divine 1.20.4 на `english.loca` игры (232 876
// записей), запись — обратным `convert-loca` (loca-binary.test.ts).
import { AppError } from '../../core/errors';
import type { LocaEntry } from './loca-xml';

const SIGNATURE = 'LOCA';
const HEADER_SIZE = 12;
const ENTRY_SIZE = 70;
const KEY_SIZE = 64;

const corrupt = (message: string) =>
  new AppError('UNSUPPORTED_FORMAT', message, { reason: 'loca-format' });

export function isLocaBinary(data: Buffer): boolean {
  return data.length >= 4 && data.toString('latin1', 0, 4) === SIGNATURE;
}

/** Записи файла по порядку; переводы строк — `\n`, как у разбора XML (`parseLocaXml`). */
export function parseLocaBinary(data: Buffer): LocaEntry[] {
  if (data.length < HEADER_SIZE || !isLocaBinary(data)) throw corrupt('Not a .loca file');
  const count = data.readUInt32LE(4);
  const textsAt = data.readUInt32LE(8);
  if (HEADER_SIZE + count * ENTRY_SIZE > data.length || textsAt > data.length) {
    throw corrupt('.loca header does not match the file size');
  }
  const entries: LocaEntry[] = [];
  let text = textsAt;
  for (let index = 0; index < count; index += 1) {
    const at = HEADER_SIZE + index * ENTRY_SIZE;
    const zero = data.indexOf(0, at);
    const keyEnd = zero === -1 || zero > at + KEY_SIZE ? at + KEY_SIZE : zero;
    const version = data.readUInt16LE(at + KEY_SIZE);
    const length = data.readUInt32LE(at + KEY_SIZE + 2);
    if (length === 0 || text + length > data.length) throw corrupt('.loca text is out of bounds');
    entries.push({
      uid: data.toString('utf8', at, keyEnd),
      version: String(version),
      text: data.toString('utf8', text, text + length - 1).replace(/\r\n?/g, '\n'),
    });
    text += length;
  }
  return entries;
}

/** Ключ длиннее поля записи (63 байта и ноль) двоичный формат не вмещает. */
export function fitsLocaBinary(entries: readonly LocaEntry[]): boolean {
  return entries.every(
    (entry) =>
      Buffer.byteLength(entry.uid, 'utf8') < KEY_SIZE &&
      /^\d{1,5}$/.test(entry.version) &&
      Number(entry.version) <= 0xffff,
  );
}

/** Записи в двоичный `.loca`; переводы строк — как у игры (`\n`). Не влезает — VALIDATION. */
export function buildLocaBinary(entries: readonly LocaEntry[]): Buffer {
  if (!fitsLocaBinary(entries)) {
    throw new AppError('VALIDATION', 'Entry does not fit the .loca format', { reason: 'loca-key' });
  }
  const texts = entries.map((entry) => Buffer.from(`${entry.text}\0`, 'utf8'));
  const header = Buffer.alloc(HEADER_SIZE + entries.length * ENTRY_SIZE);
  header.write(SIGNATURE, 0, 'latin1');
  header.writeUInt32LE(entries.length, 4);
  header.writeUInt32LE(header.length, 8);
  entries.forEach((entry, index) => {
    const at = HEADER_SIZE + index * ENTRY_SIZE;
    header.write(entry.uid, at, KEY_SIZE, 'utf8');
    header.writeUInt16LE(Number(entry.version), at + KEY_SIZE);
    header.writeUInt32LE(texts[index]?.length ?? 1, at + KEY_SIZE + 2);
  });
  return Buffer.concat([header, ...texts]);
}
