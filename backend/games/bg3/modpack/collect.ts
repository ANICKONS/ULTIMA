// Строки сборки из прочитанных паков (перенос 1.x `modpackService.scan` с поправками).
//
// - Паки идут в порядке загрузки модулей профиля, затем по приоритету MO2; пак без meta.lsx
//   или вне порядка загрузки — раньше всех.
// - Файл на одном пути в двух паках: игра видит только последний, поэтому и строки, и зеркало
//   перевода берутся из него (1.x зеркалил оба и получал два файла на одном пути).
// - Строка — последний английский текст contentuid. Совпадает с текстом игры — пропускается:
//   перевод даёт игра (при сборке — официальный). Тот же contentuid с другим текстом —
//   строка перекрывает игру (`vanilla`).
// - Перевод на язык проекта, который уже есть в модах (`native`), запоминается вместе с
//   версией: по нему анализатор сверки найдёт перевод, сделанный под старый английский.
// - Свой перевод и прежний перевод сборки (ULTIMA 1.x: автор ULTIMA, «Перевод сборки…»;
//   пак с паспортом перевода на язык проекта) не читаются как моды. Паспорта уходят сервису:
//   по ним продолжается перевод.
// - Меню модов MCM: blueprint на одном пути — тоже из последнего пака. Его тексты, у которых
//   нет строки в локализации модов и игры, — строки сборки с хэндлом из blueprint или
//   придуманным (mcm.ts).
import { createHash } from 'node:crypto';
import { basename } from 'node:path';
import type { ModpackScan, ModpackUnit } from '../../contract';
import { larianFolder } from '../languages';
import { mirrorLocalizationPath } from '../layout';
import { blueprintStrings, mcmLocaPath, mcmOwner, parseBlueprint } from '../mcm';
import type { PakFile, PakScan } from './pak-scan';
import type { VanillaTexts } from './vanilla';

export interface ScannedPak {
  scan: PakScan;
  mod: string;
  category: string | null;
  priority: number;
}

/** Английский файл мода. */
export interface ModpackSourceFile {
  mod: number;
  pak: string;
  path: string;
  /**
   * Тот же путь с папкой языка проекта: там лежит перевод самого мода, если он есть. Путь
   * нашего файла перевода выбирает сборка (layout.ts `translationPlacer`).
   */
  mirror: string;
  /** Пак, где уже лежит файл перевода мода (`mirror`, `<мод> / <пак>`), или `null`. */
  native: string | null;
  /**
   * Записи этого файла перевода мода. Корневой файл наш пак перекрывает (тот же путь), поэтому
   * записи, которых нет в английском файле, переносятся как есть.
   */
  nativeEntries: PakFile['entries'] | null;
  entries: PakFile['entries'];
}

/** Что уже занято в сборке: пак перевода не должен это перекрыть. */
export interface ModpackIndex {
  /** Файлы локализации на языке проекта: путь в нижнем регистре → `<мод> / <пак>`. */
  paths: Record<string, string>;
  /** Папки модулей (`Mods/<папка>/`) в нижнем регистре. */
  folders: Record<string, string>;
  uuids: Record<string, string>;
  /** Файлы локализации самой игры. */
  vanilla: string[];
}

/**
 * Blueprint меню модов MCM, который действует в игре (последний пак с этим путём), и его строки
 * в скане (mcm.ts).
 */
export interface ModpackBlueprint {
  mod: number;
  /** Путь blueprint в паке: по нему пак перевода кладёт свой. */
  path: string;
  /** Папка мода (`Mods/<папка>/`). */
  owner: string;
  /** Blueprint как есть. */
  text: string;
  /** Строки скана из этого blueprint; `generated` — с придуманными хэндлами. */
  keys: string[];
  generated: string[];
  /** Наш файл локализации меню модов (`mcmLocaPath`). */
  mirror: string;
  /** Описание мода из его meta.lsx: в blueprint нет своего — его переводит хэндл (mcm.ts). */
  description?: string | null;
  /** Записи файла на том же пути, если он уже есть в сборке (пак перевода мода ULTIMA). */
  nativeEntries: PakFile['entries'] | null;
}

export interface Bg3ModpackData {
  sources: ModpackSourceFile[];
  index: ModpackIndex;
  /** Меню модов; нет — скан старше перевода меню модов. */
  mcm?: ModpackBlueprint[];
}

export const textHash = (text: string): string =>
  createHash('sha256').update(text).digest('hex').slice(0, 16);

/**
 * Перевод игры по английскому тексту: один текст бывает под многими contentuid, перевод —
 * самый частый (как в 1.x `buildVanillaMemory`).
 */
export function officialByText(vanilla: VanillaTexts): Map<string, string> {
  const counts = new Map<string, Map<string, number>>();
  for (const [key, english] of vanilla.english) {
    const target = vanilla.target.get(key)?.trim();
    const source = english.trim();
    if (target === undefined || target === '' || source === '') continue;
    const byTarget = counts.get(source) ?? new Map<string, number>();
    byTarget.set(target, (byTarget.get(target) ?? 0) + 1);
    counts.set(source, byTarget);
  }
  const result = new Map<string, string>();
  for (const [source, byTarget] of counts) {
    let best = '';
    let bestCount = 0;
    for (const [target, count] of byTarget) {
      if (count > bestCount) {
        best = target;
        bestCount = count;
      }
    }
    result.set(source, best);
  }
  return result;
}

const LEGACY_AUTHOR = 'ULTIMA';
const LEGACY_DESCRIPTION = 'Перевод сборки';

function isOwn(scan: PakScan, own: { uuid: string; folder: string }, target: string): boolean {
  if (scan.passport !== null && larianFolder(scan.passport.language).toLowerCase() === target) {
    return true;
  }
  const file = basename(scan.pak).toLowerCase();
  if (file === `${own.folder}.pak`.toLowerCase()) return true;
  const meta = scan.meta;
  if (meta === null) return false;
  return (
    meta.uuid === own.uuid.toLowerCase() ||
    meta.folder.toLowerCase() === own.folder.toLowerCase() ||
    (meta.author === LEGACY_AUTHOR && meta.description.startsWith(LEGACY_DESCRIPTION))
  );
}

export function collectModpack(input: {
  paks: readonly ScannedPak[];
  loadOrder: readonly { uuid: string }[];
  vanilla: VanillaTexts;
  /** Папка языка проекта (`Russian`). */
  targetFolder: string;
  own: { uuid: string; folder: string };
}): ModpackScan {
  const target = input.targetFolder.toLowerCase();
  const previous = new Set<string>();
  const passports: ModpackScan['passports'] = [];
  const orderOf = new Map(input.loadOrder.map((module, index) => [module.uuid, index]));
  const paks = input.paks
    .filter((pak) => {
      if (!isOwn(pak.scan, input.own, target)) return true;
      previous.add(pak.mod);
      if (pak.scan.passport !== null) passports.push({ mod: pak.mod, passport: pak.scan.passport });
      return false;
    })
    .map((pak) => {
      const uuid = pak.scan.meta?.uuid;
      return { ...pak, order: uuid === undefined ? -1 : (orderOf.get(uuid) ?? -1) };
    })
    .sort(
      (a, b) =>
        a.order - b.order || a.priority - b.priority || a.scan.pak.localeCompare(b.scan.pak),
    );

  // Последний пак с файлом на этом пути; сколько путей есть в нескольких паках.
  const winner = new Map<string, number>();
  const seen = new Map<string, number>();
  paks.forEach((pak, index) => {
    for (const file of pak.scan.files) {
      const path = file.path.toLowerCase();
      winner.set(path, index);
      seen.set(path, (seen.get(path) ?? 0) + 1);
    }
  });
  const wins = (file: PakFile, index: number) => winner.get(file.path.toLowerCase()) === index;
  const owner = (index: number): string => {
    const pak = paks[index];
    return pak === undefined ? '' : `${pak.mod} / ${basename(pak.scan.pak)}`;
  };

  const mods: ModpackScan['mods'] = [];
  const modIndex = new Map<string, number>();
  const effective = new Map<string, { text: string; version: string; mods: number[] }>();
  const native = new Map<string, NonNullable<ModpackUnit['native']>>();
  const sources: ModpackSourceFile[] = [];
  const index: ModpackIndex = { paths: {}, folders: {}, uuids: {}, vanilla: input.vanilla.paths };
  const nativeFiles = new Map<string, PakFile['entries']>();

  paks.forEach((pak, at) => {
    let mod = modIndex.get(pak.mod);
    if (mod === undefined) {
      mod = mods.length;
      modIndex.set(pak.mod, mod);
      mods.push({ name: pak.mod, category: pak.category, fingerprint: '' });
    }
    for (const folder of pak.scan.folders) index.folders[folder.toLowerCase()] = owner(at);
    if (pak.scan.meta !== null) index.uuids[pak.scan.meta.uuid] = owner(at);
    for (const file of pak.scan.files) {
      if (!wins(file, at)) continue;
      if (file.language === target) {
        index.paths[file.path.toLowerCase()] = owner(at);
        nativeFiles.set(file.path.toLowerCase(), file.entries);
        for (const [key, text, version] of file.entries) {
          if (text.trim() !== '') native.set(key, { text, version, mod });
        }
      }
      if (file.language !== 'english') continue;
      for (const [key, text, version] of file.entries) {
        const entry = effective.get(key) ?? { text, version, mods: [] };
        entry.text = text;
        entry.version = version;
        entry.mods = [...entry.mods.filter((item) => item !== mod), mod];
        effective.set(key, entry);
      }
      if (file.entries.length > 0) {
        sources.push({
          mod,
          pak: pak.scan.pak,
          path: file.path,
          mirror: mirrorLocalizationPath(file.path, input.targetFolder),
          native: null,
          nativeEntries: null,
          entries: file.entries,
        });
      }
    }
  });
  for (const source of sources) {
    source.native = index.paths[source.mirror.toLowerCase()] ?? null;
    source.nativeEntries = nativeFiles.get(source.mirror.toLowerCase()) ?? null;
  }
  // Отпечаток мода — по всем его пакам, в том числе без текста (обновили текстуры — тоже обновление).
  const parts = new Map<number, string[]>();
  for (const pak of paks) {
    const mod = modIndex.get(pak.mod);
    if (mod === undefined) continue;
    const list = parts.get(mod) ?? [];
    list.push(`${basename(pak.scan.pak).toLowerCase()}:${pak.scan.size}:${pak.scan.mtimeMs}`);
    parts.set(mod, list);
  }
  mods.forEach((mod, index) => {
    mod.fingerprint = textHash((parts.get(index) ?? []).sort().join('|'));
  });

  const official = officialByText(input.vanilla);
  const units: ModpackUnit[] = [];
  let vanillaSame = 0;
  for (const [key, entry] of effective) {
    if (entry.text.trim() === '') continue;
    const original = input.vanilla.english.get(key);
    if (original !== undefined && original.trim() === entry.text.trim()) {
      vanillaSame += 1;
      continue;
    }
    units.push({
      key,
      text: entry.text,
      hash: textHash(entry.text),
      version: entry.version,
      mods: entry.mods,
      vanilla: original !== undefined,
      native: native.get(key) ?? null,
      official: official.get(entry.text.trim()) ?? null,
    });
  }

  // Меню модов: blueprint на одном пути — из последнего пака, как и файлы локализации. Строка с
  // хэндлом из локализации мода или самой игры уже переведена там; строка сборки с таким
  // хэндлом — тоже строка меню (у неё ставится место в меню).
  const blueprintWinner = new Map<string, number>();
  paks.forEach((pak, at) => {
    for (const blueprint of pak.scan.blueprints)
      blueprintWinner.set(blueprint.path.toLowerCase(), at);
  });
  const known = new Set(units.map((unit) => unit.key));
  const unitByKey = new Map(units.map((unit) => [unit.key, unit]));
  const blueprints: ModpackBlueprint[] = [];
  let mcmStrings = 0;
  paks.forEach((pak, at) => {
    const mod = modIndex.get(pak.mod) ?? 0;
    for (const file of pak.scan.blueprints) {
      if (blueprintWinner.get(file.path.toLowerCase()) !== at) continue;
      const owner = mcmOwner(file.path);
      const parsed = parseBlueprint(file.text);
      if (owner === null || parsed === null) continue;
      // Описание мода — из meta.lsx того же пака и той же папки: его MCM и показывает.
      const meta = pak.scan.meta;
      const description =
        meta !== null && meta.folder.toLowerCase() === owner.toLowerCase()
          ? meta.description
          : null;
      const items = blueprintStrings(parsed, owner, { description });
      for (const item of items) {
        const unit = unitByKey.get(item.key);
        if (unit !== undefined && unit.menu === undefined) unit.menu = item.menu;
      }
      const fresh = items.filter(
        (item) =>
          !known.has(item.key) &&
          (item.generated || (!effective.has(item.key) && !input.vanilla.english.has(item.key))),
      );
      if (fresh.length === 0) continue;
      for (const item of fresh) {
        known.add(item.key);
        units.push({
          key: item.key,
          text: item.text,
          hash: textHash(item.text),
          version: '1',
          mods: [mod],
          vanilla: false,
          native: native.get(item.key) ?? null,
          official: official.get(item.text.trim()) ?? null,
          menu: item.menu,
        });
      }
      mcmStrings += fresh.length;
      const mirror = mcmLocaPath(owner, input.targetFolder);
      blueprints.push({
        mod,
        path: file.path,
        owner,
        text: file.text,
        keys: fresh.map((item) => item.key),
        generated: fresh.filter((item) => item.generated).map((item) => item.key),
        mirror,
        nativeEntries: nativeFiles.get(mirror.toLowerCase()) ?? null,
        description,
      });
    }
  });

  const failed = paks.filter((pak) => pak.scan.errors.length > 0);
  return {
    passports,
    mods,
    units,
    data: { sources, index, mcm: blueprints } satisfies Bg3ModpackData,
    summary: {
      paks: paks.length,
      paksWithText: paks.filter((pak) =>
        pak.scan.files.some((file) => file.language === 'english' && file.entries.length > 0),
      ).length,
      notInLoadOrder: paks.filter((pak) => pak.scan.meta !== null && pak.order === -1).length,
      strings: units.length,
      mcm: mcmStrings,
      vanillaSame,
      native: units.filter((unit) => unit.native !== null).length,
      loadOrder: input.loadOrder.length > 0,
      conflicts: [...seen.values()].filter((count) => count > 1).length,
      sourceFiles: sources.length,
      nativeFiles: sources.filter((source) => source.native !== null).length,
      previous: [...previous],
      errors: failed.slice(0, 50).map((pak) => ({
        pak: `${pak.mod} / ${basename(pak.scan.pak)}`,
        message: (pak.scan.errors[0] ?? '').slice(0, 300),
      })),
      errorCount: failed.length,
    },
  };
}
