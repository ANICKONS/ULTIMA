// Чтение INI (doorstop_config.ini у MSCLoader): секции и ключи без учёта регистра, значения
// без пробелов по краям; строки-комментарии (`;`, `#`) и строки без `=` пропускаются.
export type IniData = ReadonlyMap<string, ReadonlyMap<string, string>>;

export function parseIni(text: string): IniData {
  const sections = new Map<string, Map<string, string>>();
  let current = new Map<string, string>();
  sections.set('', current);
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '' || line.startsWith(';') || line.startsWith('#')) continue;
    const section = /^\[(.+)\]$/.exec(line);
    if (section !== null) {
      const name = (section[1] ?? '').trim().toLowerCase();
      current = sections.get(name) ?? new Map<string, string>();
      sections.set(name, current);
      continue;
    }
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    current.set(line.slice(0, eq).trim().toLowerCase(), line.slice(eq + 1).trim());
  }
  return sections;
}

export function iniValue(data: IniData, section: string, key: string): string | null {
  return data.get(section.toLowerCase())?.get(key.toLowerCase()) ?? null;
}
