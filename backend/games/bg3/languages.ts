// Папки языков Larian внутри паков (`Localization/<папка>/`). Понятие BG3, поэтому живёт
// в модуле игры, а не в общей таблице языков (shared/languages.ts).
// В игре проверена только Russian; остальные имена взяты из 1.x и не сверены с клиентом.
import { AppError } from '../../core/errors';

const LARIAN_FOLDERS: Readonly<Record<string, string>> = {
  ru: 'Russian',
  uk: 'Ukrainian',
  en: 'English',
  de: 'German',
  fr: 'French',
  es: 'Spanish',
  it: 'Italian',
  pl: 'Polish',
  pt: 'Portuguese',
  tr: 'Turkish',
  ja: 'Japanese',
  ko: 'Korean',
  zh: 'Chinese',
};

/** Язык, с которого переводят моды: его папку ищем в паке первой. */
export const SOURCE_LANGUAGE_FOLDER = 'English';

export function larianFolder(languageCode: string): string {
  const folder = LARIAN_FOLDERS[languageCode];
  if (folder === undefined) {
    throw new AppError('NOT_SUPPORTED', 'Language is not supported by the game', {
      language: languageCode,
    });
  }
  return folder;
}
