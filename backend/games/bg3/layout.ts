// Где файл перевода должен лежать внутри пака (перенесено из 1.x `localizationLayout.js`).
//
// Проверено в игре (Patch 8, русский клиент, сборка DIQ, декабрь 2026): BG3 берёт перевод,
// только если он лежит по точному пути и с тем же именем, что и файл локализации мода,
// а меняется лишь папка языка:
//
//   Mods/HomebrewSpells/Localization/English/HomebrewSpells.loca
//   Mods/HomebrewSpells/Localization/Russian/HomebrewSpells.loca   ← работает
//
//   Localization/English/KvCampEvents.loca
//   Localization/Russian/KvCampEvents.loca                         ← работает
//
// Любое другое имя или папка (своё имя файла, папка Mods/ самого перевода, корневой
// Localization/ для мода, который держит текст в Mods/, большая `version`) загружается,
// но проигрывает английской записи мода.

const LANG_SEGMENT_RE = /(^|\/)Localization\/([^/]+)\//i;
const LOCA_FILE_RE = /(^|\/)Localization\/[^/]+\/.+\.(loca|xml)$/i;

const unify = (path: string): string => path.replace(/\\/g, '/');

/** Файл локализации внутри пака: `…/Localization/<Язык>/…/<имя>.loca|.xml`. */
export function isLocalizationFile(path: string): boolean {
  return LOCA_FILE_RE.test(unify(path));
}

/** Папка языка пути локализации (`English` для …/Localization/English/…) или `null`. */
export function languageOf(path: string): string | null {
  return LANG_SEGMENT_RE.exec(unify(path))?.[2] ?? null;
}

/**
 * Тот же путь с другой папкой языка.
 * `Mods/X/Localization/English/x.xml` + `Russian` → `Mods/X/Localization/Russian/x.xml`
 */
export function mirrorLocalizationPath(path: string, languageFolder: string): string {
  const unified = unify(path);
  if (!LANG_SEGMENT_RE.test(unified)) throw new Error(`Not a localization path: ${path}`);
  return unified.replace(
    LANG_SEGMENT_RE,
    (_match, lead: string) => `${lead}Localization/${languageFolder}/`,
  );
}

/** Базовое имя для пары близнецов `X.loca`, `X.xml` и `X.loca.xml`. */
export function locaBaseName(path: string): string {
  const name = unify(path).split('/').pop() ?? '';
  return name
    .replace(/\.loca\.xml$/i, '')
    .replace(/\.(loca|xml)$/i, '')
    .toLowerCase();
}

/**
 * Записи пака, которые хранят ту же таблицу в другом формате (`X.loca` рядом с `X.xml`).
 * Каждую нужно зеркалить: нетронутый близнец продолжит отдавать оригинальный текст.
 */
export function findSourceTwins(sourcePath: string, pakPaths: readonly string[]): string[] {
  const source = unify(sourcePath);
  const dir = source.slice(0, source.lastIndexOf('/') + 1).toLowerCase();
  const base = locaBaseName(source);
  return pakPaths
    .map(unify)
    .filter(
      (path) =>
        path !== source &&
        path.toLowerCase().startsWith(dir) &&
        !path.slice(dir.length).includes('/') &&
        /\.(loca|xml)$/i.test(path) &&
        locaBaseName(path) === base,
    );
}
