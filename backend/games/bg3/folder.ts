// Имя папки мода (`Folder` в meta.lsx, `Mods/<Folder>`, `<Folder>.pak`): только
// `[A-Za-z0-9_-]`. Латинские имена переводятся как в 1.x (замена прочих символов на `_`),
// поэтому повторная сборка проекта 1.x даёт ту же папку. Кириллица транслитерируется:
// в 1.x имя «Перевод» давало `_______`, и переводы разных модов делили одну папку (BG3-11).

const TRANSLIT: Readonly<Record<string, string>> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  ґ: 'g',
  д: 'd',
  е: 'e',
  ё: 'e',
  є: 'ye',
  ж: 'zh',
  з: 'z',
  и: 'i',
  і: 'i',
  ї: 'yi',
  й: 'y',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'kh',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'shch',
  ъ: '',
  ы: 'y',
  ь: '',
  э: 'e',
  ю: 'yu',
  я: 'ya',
};

const MAX_LENGTH = 64;

function transliterate(text: string): string {
  let out = '';
  for (const char of text) {
    const lower = char.toLowerCase();
    const mapped = TRANSLIT[lower];
    if (mapped === undefined) {
      out += char;
      continue;
    }
    out += char !== lower ? mapped.charAt(0).toUpperCase() + mapped.slice(1) : mapped;
  }
  return out;
}

/**
 * Папка мода-перевода из его имени. `seed` (UUID перевода) нужен, когда от имени ничего
 * не осталось: тогда папка `Translation_<8 символов UUID>`, уникальная для проекта.
 */
export function toLarianFolder(name: string, seed: string): string {
  const folder = transliterate(name.normalize('NFC').trim())
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, MAX_LENGTH);
  if (/[a-zA-Z0-9]/.test(folder)) return folder;
  const suffix = seed.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || 'mod';
  return `Translation_${suffix}`;
}
