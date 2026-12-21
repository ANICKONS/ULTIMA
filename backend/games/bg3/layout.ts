// Где файл перевода лежит внутри пака перевода (основа — 1.x `localizationLayout.js`).
//
// Проверено в игре (Patch 8, русский клиент, декабрь 2026; сторонние переводы и наши
// тестовые паки):
// - Пак, у которого есть хоть один файл в папке чужого модуля (`Mods/<папка мода>/…`), игра
//   грузит, но в списке модов не показывает: Axi Dyes RU и Berry's Head RU (новый
//   `russian.xml` в папке мода), сам MCM (файлы в `Mods/MainUI/`), наш пак с blueprint MCM.
//   Видны паки с файлами только в своей папке `Mods/<папка перевода>/` и в корневой
//   `Localization/<язык>/`: 5eSpells RU, Tav's Hairpack Russian, Mod Configuration Menu RU,
//   наш пак без blueprint.
// - Перевод действует и из своей папки, и под своим именем: 5eSpells RU держит текст в
//   `Mods/5eSpells_RU/Localization/Russian/localization.xml` (у мода —
//   `Mods/5eSpells/Localization/English/`), Tav's Hairpack Russian — в корневом
//   `Localization/Russian/` под другим именем. Все проверенные переводы грузятся после мода;
//   наш зависит от мода и ставится сразу после него (install.ts). 1.x по тесту на DIQ считал,
//   что работает только путь мода со сменой папки языка; почему у него вышло так, неизвестно.
//
// Раскладка:
//
//   Localization/English/KvCampEvents.loca
//   Localization/Russian/KvCampEvents.loca                       ← зеркало: сменилась папка языка
//
//   Mods/HomebrewSpells/Localization/English/HomebrewSpells.loca
//   Mods/<папка перевода>/Localization/Russian/HomebrewSpells.loca   ← в своей папке, то же имя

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

const MODULE_LOCA_RE = /^Mods\/([^/]+)\/Localization\/[^/]+\/(.+)$/i;

/** Папка модуля файла локализации (`X` для `Mods/X/Localization/…`); корневой — `null`. */
export function localizationModule(path: string): string | null {
  return MODULE_LOCA_RE.exec(unify(path))?.[1] ?? null;
}

/** Имя с номером перед расширением: `a.loca.xml` → `a_2.loca.xml`. */
function numbered(path: string, index: number): string {
  const match = /^(.*?)((?:\.loca)?\.(?:loca|xml))$/i.exec(path);
  return match === null ? `${path}_${index}` : `${match[1] ?? ''}_${index}${match[2] ?? ''}`;
}

/**
 * Пути файлов перевода в паке перевода (раскладка в шапке): корневой файл — зеркало, файл из
 * папки модуля — в `Mods/<folder>/Localization/<язык>/` под тем же именем (подпапки — через
 * `_`). `prefix` — к имени спереди папка модуля (`<модуль>_<имя>`): у сборки и у пака с
 * несколькими модулями имена иначе совпадут. Путь, который уже выдан (без учёта регистра),
 * получает номер.
 */
export function translationPlacer(options: {
  languageFolder: string;
  folder: string;
  prefix: boolean;
}): (path: string) => string {
  const used = new Set<string>();
  return (path) => {
    const unified = unify(path);
    const module = MODULE_LOCA_RE.exec(unified);
    let target = mirrorLocalizationPath(unified, options.languageFolder);
    if (module !== null) {
      const name = (module[2] ?? '').replace(/\//g, '_');
      const file = options.prefix ? `${module[1] ?? ''}_${name}` : name;
      target = `Mods/${options.folder}/Localization/${options.languageFolder}/${file}`;
    }
    let unique = target;
    for (let index = 2; used.has(unique.toLowerCase()); index += 1) {
      unique = numbered(target, index);
    }
    used.add(unique.toLowerCase());
    return unique;
  };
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
