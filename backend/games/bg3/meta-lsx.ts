// meta.lsx мода BG3: чтение сведений об оригинале и сборка meta.lsx перевода
// (перенесено из 1.x `metaInfoUtils.js` и `modpack/metaLsx.js`). Все функции чистые:
// в 1.x сборка meta.lsx переносила папки внутри рабочей копии мода, и после повторного
// открытия перевод зависел сам от себя (BG3-1).
import { AppError } from '../../core/errors';
import { decodeEntities, encodeAttr } from './loca-xml';

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Заголовок `<save><version …/>` по умолчанию — Patch 8. Обычно берётся у оригинала. */
export const DEFAULT_SAVE_VERSION: SaveVersion = { major: 4, minor: 8, revision: 0, build: 500 };
/** Version64 1.0.0.0. */
export const DEFAULT_VERSION64 = '36028797018963968';

export interface SaveVersion {
  major: number;
  minor: number;
  revision: number;
  build: number;
}

export interface ModuleInfo {
  name: string;
  author: string;
  description: string;
  folder: string;
  uuid: string;
  version64: string;
  md5: string;
  publishHandle: string;
  saveVersion: SaveVersion;
}

function readAttributes(block: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const match of block.matchAll(/<attribute\b([^>]*?)\/?>/g)) {
    const raw = match[1] ?? '';
    const id = /\bid="([^"]*)"/.exec(raw)?.[1];
    const value = /\bvalue="([^"]*)"/.exec(raw)?.[1];
    if (id !== undefined && value !== undefined && !(id in out)) out[id] = decodeEntities(value);
  }
  return out;
}

function readSaveVersion(xml: string): SaveVersion {
  const raw = /<save\b[\s\S]*?<version\b([^>]*)\/?>/i.exec(xml)?.[1];
  if (raw === undefined) return { ...DEFAULT_SAVE_VERSION };
  const part = (name: keyof SaveVersion): number => {
    const value = new RegExp(`\\b${name}="(\\d{1,6})"`).exec(raw)?.[1];
    return value === undefined ? DEFAULT_SAVE_VERSION[name] : Number(value);
  };
  return {
    major: part('major'),
    minor: part('minor'),
    revision: part('revision'),
    build: part('build'),
  };
}

/** Атрибуты ModuleInfo из meta.lsx или `null`, если узла нет. */
export function parseMetaLsx(xml: string): ModuleInfo | null {
  const start = xml.search(/<node\s+id="ModuleInfo"\s*>/i);
  if (start === -1) return null;
  // Собственные атрибуты ModuleInfo идут до его <children>: у PublishVersion, TargetModes
  // и Scripts свои атрибуты с теми же именами.
  const rest = xml.slice(start);
  const childrenAt = rest.search(/<children\s*>/i);
  const attrs = readAttributes(childrenAt === -1 ? rest : rest.slice(0, childrenAt));
  return {
    name: attrs.Name ?? '',
    author: attrs.Author ?? '',
    description: attrs.Description ?? '',
    folder: attrs.Folder ?? '',
    uuid: attrs.UUID ?? '',
    version64: attrs.Version64 ?? attrs.Version ?? '',
    md5: attrs.MD5 ?? '',
    publishHandle: attrs.PublishHandle ?? '',
    saveVersion: readSaveVersion(xml),
  };
}

/** `major.minor.revision.build` → Version64: `major<<55 | minor<<47 | revision<<31 | build`. */
export function encodeVersion64(
  major: number,
  minor: number,
  revision: number,
  build: number,
): string {
  return (
    (BigInt(major) << 55n) |
    (BigInt(minor) << 47n) |
    (BigInt(revision) << 31n) |
    BigInt(build)
  ).toString();
}

export function decodeVersion64(version64: string): string {
  const value = /^\d+$/.test(version64) ? BigInt(version64) : 0n;
  const major = (value >> 55n) & 0xffn;
  const minor = (value >> 47n) & 0xffn;
  const revision = (value >> 31n) & 0xffffn;
  const build = value & 0x7fffffffn;
  return `${major}.${minor}.${revision}.${build}`;
}

export function isVersion64(value: string): boolean {
  return /^\d{1,19}$/.test(value) && BigInt(value) <= 0x7fffffffffffffffn;
}

export interface TranslationMetaInput {
  name: string;
  folder: string;
  uuid: string;
  author: string;
  description: string;
  /** Version64 перевода — как у оригинала. */
  version64: string;
  saveVersion: SaveVersion;
  /** Оригинальный мод: перевод объявляет его зависимостью. */
  dependency: ModuleInfo | null;
}

/**
 * Тип UUID в зависимости — по заголовку (он у перевода как у оригинала). Не тот тип — игра
 * «не находит» зависимость, и мод пропадает из меню «Моды». Проверено в игре: при старом
 * заголовке (4.0.6.5) `guid` читается с переставленными байтами — мода нет, `FixedString` —
 * есть; при новом (4.8.0.500) `guid` — есть, `FixedString` — мода нет (Fix Stragglers, декабрь
 * 2026). Новые meta.lsx (Toolkit, сами моды) так и пишут: `guid` в зависимостях.
 */
export function dependencyUuidType(version: SaveVersion): 'guid' | 'FixedString' {
  return version.major > 4 || (version.major === 4 && version.minor >= 1) ? 'guid' : 'FixedString';
}

/**
 * meta.lsx мода-перевода по шаблону рабочих переводов сообщества. Зависимость
 * `ModuleShortDesc` копирует Folder, MD5, Name, PublishHandle, UUID и Version64 оригинала:
 * по MD5 и PublishHandle BG3 Mod Manager сопоставляет моды из мастерской.
 */
export function buildTranslationMetaLsx(input: TranslationMetaInput): string {
  if (!UUID_RE.test(input.uuid)) {
    throw new AppError('VALIDATION', 'Translation UUID is invalid', { uuid: input.uuid });
  }
  if (!/^[A-Za-z0-9_-]+$/.test(input.folder)) {
    throw new AppError('VALIDATION', 'Mod folder is invalid', { folder: input.folder });
  }
  const version = isVersion64(input.version64) ? input.version64 : DEFAULT_VERSION64;
  const sv = input.saveVersion;
  const dependency = input.dependency;
  const dependencyBlock =
    dependency === null || !UUID_RE.test(dependency.uuid)
      ? '        <node id="Dependencies" />'
      : [
          '        <node id="Dependencies">',
          '          <children>',
          '            <node id="ModuleShortDesc">',
          `              <attribute id="Folder" type="LSString" value="${encodeAttr(dependency.folder)}" />`,
          `              <attribute id="MD5" type="LSString" value="${encodeAttr(dependency.md5)}" />`,
          `              <attribute id="Name" type="LSString" value="${encodeAttr(dependency.name)}" />`,
          `              <attribute id="PublishHandle" type="uint64" value="${/^\d+$/.test(dependency.publishHandle) ? dependency.publishHandle : '0'}" />`,
          `              <attribute id="UUID" type="${dependencyUuidType(sv)}" value="${dependency.uuid}" />`,
          `              <attribute id="Version64" type="int64" value="${isVersion64(dependency.version64) ? dependency.version64 : '0'}" />`,
          '            </node>',
          '          </children>',
          '        </node>',
        ].join('\n');
  return `<?xml version="1.0" encoding="utf-8"?>
<save>
  <version major="${sv.major}" minor="${sv.minor}" revision="${sv.revision}" build="${sv.build}" />
  <region id="Config">
    <node id="root">
      <children>
${dependencyBlock}
        <node id="ModuleInfo">
          <attribute id="Author" type="LSString" value="${encodeAttr(input.author)}" />
          <attribute id="CharacterCreationLevelName" type="FixedString" value="" />
          <attribute id="Description" type="LSString" value="${encodeAttr(input.description)}" />
          <attribute id="Folder" type="LSString" value="${input.folder}" />
          <attribute id="LobbyLevelName" type="FixedString" value="" />
          <attribute id="MD5" type="LSString" value="" />
          <attribute id="MainMenuBackgroundVideo" type="FixedString" value="" />
          <attribute id="MenuLevelName" type="FixedString" value="" />
          <attribute id="Name" type="LSString" value="${encodeAttr(input.name)}" />
          <attribute id="NumPlayers" type="uint8" value="4" />
          <attribute id="PhotoBooth" type="FixedString" value="" />
          <attribute id="PublishHandle" type="uint64" value="0" />
          <attribute id="StartupLevelName" type="FixedString" value="" />
          <attribute id="Tags" type="LSString" value="" />
          <attribute id="Type" type="FixedString" value="Add-on" />
          <attribute id="UUID" type="FixedString" value="${input.uuid}" />
          <attribute id="Version64" type="int64" value="${version}" />
          <children>
            <node id="PublishVersion">
              <attribute id="Version64" type="int64" value="${version}" />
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

/** Зависимости модуля из `<node id="Dependencies">` (UUID в нижнем регистре). */
export function parseDependencies(xml: string): string[] {
  const block = /<node\s+id="Dependencies"\s*>([\s\S]*?)<node\s+id="ModuleInfo"/i.exec(xml)?.[1];
  if (block === undefined) return [];
  return [...block.matchAll(/<node\s+id="ModuleShortDesc"\s*>([\s\S]*?)<\/node>/gi)]
    .map((match) => readAttributes(match[1] ?? '').UUID?.toLowerCase() ?? '')
    .filter((uuid) => uuid !== '');
}

/** `info.json` для BG3 Mod Manager рядом с паком в zip. */
export function buildInfoJson(
  mod: {
    name: string;
    folder: string;
    uuid: string;
    author: string;
    description: string;
    version64: string;
  },
  original: ModuleInfo | null,
  created: Date,
): unknown {
  return {
    Mods: [
      {
        Author: mod.author,
        Name: mod.name,
        Folder: mod.folder,
        Version: decodeVersion64(mod.version64),
        Description: mod.description,
        UUID: mod.uuid,
        Created: created.toISOString(),
        Dependencies:
          original === null || !UUID_RE.test(original.uuid)
            ? []
            : [
                {
                  UUID: original.uuid,
                  Name: original.name,
                  Folder: original.folder,
                  Version64: isVersion64(original.version64) ? original.version64 : '0',
                  MD5: original.md5,
                  PublishHandle: /^\d+$/.test(original.publishHandle)
                    ? original.publishHandle
                    : '0',
                },
              ],
        Group: mod.uuid,
        MD5: '',
      },
    ],
    MD5: '',
  };
}
