// Языки перевода. Одна таблица на приложение: суффикс имени мода, папка Larian и
// подпись берутся отсюда (в 1.x суффикс `_RU` был зашит в нескольких местах).
export interface TargetLanguage {
  /** Код ISO 639-1. */
  readonly code: string;
  /** Название на языке интерфейса — во frontend берётся из локали; здесь родное имя. */
  readonly nativeName: string;
  /** Суффикс имени перевода: `Mod_RU`. Повторная смена языка заменяет суффикс, а не дописывает. */
  readonly suffix: string;
  /** Английское название: для подсказок ИИ-переводчику. */
  readonly englishName: string;
}

export const TARGET_LANGUAGES: readonly TargetLanguage[] = [
  { code: 'ru', nativeName: 'Русский', suffix: '_RU', englishName: 'Russian' },
  { code: 'uk', nativeName: 'Українська', suffix: '_UK', englishName: 'Ukrainian' },
  { code: 'en', nativeName: 'English', suffix: '_EN', englishName: 'English' },
  { code: 'de', nativeName: 'Deutsch', suffix: '_DE', englishName: 'German' },
  { code: 'fr', nativeName: 'Français', suffix: '_FR', englishName: 'French' },
  { code: 'es', nativeName: 'Español', suffix: '_ES', englishName: 'Spanish' },
  { code: 'it', nativeName: 'Italiano', suffix: '_IT', englishName: 'Italian' },
  { code: 'pl', nativeName: 'Polski', suffix: '_PL', englishName: 'Polish' },
  { code: 'pt', nativeName: 'Português', suffix: '_PT', englishName: 'Portuguese' },
  { code: 'tr', nativeName: 'Türkçe', suffix: '_TR', englishName: 'Turkish' },
  { code: 'ja', nativeName: '日本語', suffix: '_JA', englishName: 'Japanese' },
  { code: 'ko', nativeName: '한국어', suffix: '_KO', englishName: 'Korean' },
  { code: 'zh', nativeName: '中文', suffix: '_ZH', englishName: 'Simplified Chinese' },
];

export const DEFAULT_TARGET_LANGUAGE = 'ru';

export function findLanguage(code: string): TargetLanguage | undefined {
  return TARGET_LANGUAGES.find((language) => language.code === code);
}

/** Имя перевода с суффиксом языка; старый суффикс другого языка заменяется. */
export function withLanguageSuffix(name: string, code: string): string {
  const language = findLanguage(code);
  if (language === undefined) return name;
  const base = TARGET_LANGUAGES.reduce(
    (result, item) =>
      result.toUpperCase().endsWith(item.suffix) ? result.slice(0, -item.suffix.length) : result,
    name.trim(),
  );
  return `${base}${language.suffix}`;
}
