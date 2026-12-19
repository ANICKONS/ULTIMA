// Записи проектов 1.x (schema 3) → schema 4. Чистые функции: файл переписывается только
// при первом сохранении, и перед этим старая запись копируется в `<id>.v3.bak.json`.
//
// schema 3 (1.x `normalizer.js`): { id, name, author, pakPath, targetLanguage, game,
//   workspaceDirName, translations: { <ключ>: текст, name, author, uuid, description,
//   _bookmarks, _hidden, _techOverride, _view, _custom }, createdAt, updatedAt, lastModified }
// Время в мс. Мета мода и состояние редактора лежали внутри `translations`.
import { createHash } from 'node:crypto';
import { extname } from 'node:path';
import type { GameId } from '@shared/games';
import { DEFAULT_TARGET_LANGUAGE, findLanguage, withLanguageSuffix } from '@shared/languages';
import {
  PROJECT_SCHEMA_VERSION,
  SourceFormatSchema,
  type Project,
  type SourceFormat,
} from '@shared/projects';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Мета мода внутри `translations` 1.x: это не переводы строк. */
const META_KEYS = new Set(['name', 'author', 'uuid', 'description']);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

export type RecordVersion = 'v4' | 'v3' | 'future' | 'unknown';

/** Какой схеме принадлежит прочитанная запись. */
export function recordVersion(value: unknown): RecordVersion {
  if (!isRecord(value)) return 'unknown';
  const version = value.schemaVersion;
  if (version === PROJECT_SCHEMA_VERSION) return 'v4';
  if (typeof version === 'number' && version > PROJECT_SCHEMA_VERSION) return 'future';
  if (typeof value.pakPath === 'string' || isRecord(value.translations)) return 'v3';
  return 'unknown';
}

export function sourceFormatOf(path: string): SourceFormat {
  const parsed = SourceFormatSchema.safeParse(extname(path).slice(1).toLowerCase());
  return parsed.success ? parsed.data : 'pak';
}

function isoTime(value: unknown, fallback: Date): string {
  const date =
    typeof value === 'number' || typeof value === 'string' ? new Date(value) : new Date(Number.NaN);
  return Number.isNaN(date.getTime()) ? fallback.toISOString() : date.toISOString();
}

function flaggedKeys(value: unknown): string[] {
  if (!isRecord(value)) return [];
  return Object.entries(value)
    .filter(([, flag]) => flag === true)
    .map(([key]) => key);
}

function baseName(path: string): string {
  const unified = path.replace(/\\/g, '/');
  const name = unified.slice(unified.lastIndexOf('/') + 1);
  const extension = extname(name);
  return extension === '' ? name : name.slice(0, -extension.length);
}

/**
 * Запись 1.x в виде schema 4 или `null`, если записи без исходника (в 1.x такие
 * отбрасывались тоже). UUID перевода, которого не было, создаётся здесь один раз.
 */
/**
 * UUID из строки-зерна. Миграция детерминирована: запись 1.x читается заново при каждом
 * открытии списка, и новые id и UUID перевода должны получаться те же самые, пока запись
 * не будет сохранена в schema 4.
 */
export function seededUuid(seed: string): string {
  const hex = createHash('sha256').update(seed, 'utf8').digest('hex');
  const variant = ((Number.parseInt(hex[16] ?? '0', 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export function migrateV3(
  value: unknown,
  gameId: GameId,
  now: Date,
  /** Имя файла записи: зерно для id, если в записи его нет или он не UUID. */
  fileName: string,
): Project | null {
  if (!isRecord(value)) return null;
  const seed = `${gameId}:${text(value.id) || fileName}`;
  let customIndex = 0;
  const newId = (kind: string): string => seededUuid(`${seed}:${kind}`);
  const source = isRecord(value.source) ? value.source : {};
  const path = text(value.pakPath) || text(source.path);
  if (path === '') return null;

  const raw = isRecord(value.translations) ? value.translations : {};
  const translations: Record<string, string> = {};
  for (const [key, item] of Object.entries(raw)) {
    if (key.startsWith('_') || META_KEYS.has(key) || typeof item !== 'string') continue;
    translations[key] = item;
  }
  const technical: Record<string, boolean> = {};
  if (isRecord(raw._techOverride)) {
    // 1.x хранил выбор строкой: 'technical' | 'text' | 'uncertain'. 'uncertain' 1.x писала,
    // когда человек возвращал техническую строку в видимые, — это выбор «текст».
    for (const [key, flag] of Object.entries(raw._techOverride)) {
      if (flag === true || flag === 'technical') technical[key] = true;
      else if (flag === false || flag === 'text' || flag === 'uncertain') technical[key] = false;
    }
  }
  const custom = (Array.isArray(raw._custom) ? raw._custom : [])
    .filter(isRecord)
    .filter((item) => text(item.source) !== '')
    .map((item) => ({
      id: newId(`custom:${(customIndex += 1)}`),
      source: text(item.source),
      target: text(item.translation),
    }));

  const language = findLanguage(text(value.targetLanguage))?.code ?? DEFAULT_TARGET_LANGUAGE;
  const originalName = text(value.name) || baseName(path);
  const createdAt = isoTime(value.createdAt, now);
  const stats = isRecord(value.stats) ? value.stats : {};
  const total = typeof stats.total === 'number' && stats.total >= 0 ? Math.floor(stats.total) : 0;
  const id = text(value.id);
  const uuid = text(raw.uuid);

  return {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    id: UUID_RE.test(id) ? id.toLowerCase() : newId('id'),
    gameId,
    revision: 1,
    createdAt,
    updatedAt: isoTime(value.updatedAt ?? value.lastModified, new Date(createdAt)),
    source: { path, format: sourceFormatOf(path), sha256: null, size: null, entry: null },
    target: { language },
    meta: {
      name: text(raw.name).trim() || withLanguageSuffix(originalName, language),
      author: text(raw.author) || text(value.author),
      description: text(raw.description),
      uuid: UUID_RE.test(uuid) ? uuid.toLowerCase() : newId('translation-uuid'),
    },
    translations,
    rows: {
      bookmarked: flaggedKeys(raw._bookmarks),
      hidden: flaggedKeys(raw._hidden),
      technical,
      machine: [],
    },
    custom,
    // Сколько переводов попадает в строки мода, станет известно при первом чтении снимка.
    stats: { total, translated: null },
  };
}
