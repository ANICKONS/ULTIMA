/**
 * Сайты, которые приложение может открыть в браузере: профили автора, сообщество,
 * страницы инструментов и игр. Всё остальное отклоняется (SEC-7).
 */
export const ALLOWED_EXTERNAL_HOSTS: ReadonlySet<string> = new Set([
  'github.com',
  'discord.gg',
  'discord.com',
  'boosty.to',
  'www.nexusmods.com',
  'nexusmods.com',
  'ollama.com',
  // Где взять ключ облачной модели (shared/cloud.ts).
  'platform.openai.com',
  'aistudio.google.com',
  'platform.deepseek.com',
  'dotnet.microsoft.com',
  'learn.microsoft.com',
  'store.steampowered.com',
  'steamcommunity.com',
]);

/** Только https, без логина в адресе, хост — точно из списка. */
export function isAllowedExternalUrl(url: string): boolean {
  if (!URL.canParse(url)) return false;
  const parsed = new URL(url);
  return (
    parsed.protocol === 'https:' &&
    parsed.username === '' &&
    parsed.password === '' &&
    parsed.port === '' &&
    ALLOWED_EXTERNAL_HOSTS.has(parsed.hostname.toLowerCase())
  );
}
