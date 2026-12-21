// Перенесено из 1.x `bg3TranslationLayout.test.js` (часть без Divine).
import { describe, expect, it } from 'vitest';
import {
  findSourceTwins,
  isLocalizationFile,
  languageOf,
  locaBaseName,
  localizationModule,
  mirrorLocalizationPath,
  translationPlacer,
} from './layout';

describe('раскладка локализации BG3', () => {
  it('зеркало меняет только папку языка', () => {
    expect(
      mirrorLocalizationPath('Mods/Homebrew/Localization/English/Homebrew.loca', 'Russian'),
    ).toBe('Mods/Homebrew/Localization/Russian/Homebrew.loca');
    expect(mirrorLocalizationPath('Localization/English/KvCampEvents.loca', 'Russian')).toBe(
      'Localization/Russian/KvCampEvents.loca',
    );
    expect(mirrorLocalizationPath('Mods/X/Localization/English/english.xml', 'German')).toBe(
      'Mods/X/Localization/German/english.xml',
    );
    expect(
      mirrorLocalizationPath('Mods\\X\\localization\\english\\Sub\\a.loca.xml', 'Russian'),
    ).toBe('Mods/X/Localization/Russian/Sub/a.loca.xml');
    expect(() => mirrorLocalizationPath('Mods/X/meta.lsx', 'Russian')).toThrow();
  });

  it('файл перевода: корневой — зеркало, из папки модуля — в своей папке под тем же именем', () => {
    const place = translationPlacer({ languageFolder: 'Russian', folder: 'Mod_RU', prefix: false });
    expect(place('Localization/English/KvCampEvents.loca')).toBe(
      'Localization/Russian/KvCampEvents.loca',
    );
    // В папке чужого модуля файлов нет: такой пак игра в списке модов не показывает.
    expect(place('Mods/Homebrew/Localization/English/Homebrew.loca')).toBe(
      'Mods/Mod_RU/Localization/Russian/Homebrew.loca',
    );
    expect(place('Mods\\Homebrew\\localization\\english\\Sub\\a.loca.xml')).toBe(
      'Mods/Mod_RU/Localization/Russian/Sub_a.loca.xml',
    );
    // Имя уже выдано (без учёта регистра) — номер перед расширением.
    expect(place('Mods/Homebrew/Localization/English/sub/A.loca.xml')).toBe(
      'Mods/Mod_RU/Localization/Russian/sub_A_2.loca.xml',
    );
    expect(() => place('Mods/X/meta.lsx')).toThrow();

    const prefixed = translationPlacer({ languageFolder: 'German', folder: 'Pack', prefix: true });
    expect(prefixed('Mods/A/Localization/English/english.xml')).toBe(
      'Mods/Pack/Localization/German/A_english.xml',
    );
    expect(prefixed('Mods/B/Localization/English/english.xml')).toBe(
      'Mods/Pack/Localization/German/B_english.xml',
    );
    expect(prefixed('Localization/English/x.loca')).toBe('Localization/German/x.loca');
    expect(localizationModule('mods/A/Localization/English/a.xml')).toBe('A');
    expect(localizationModule('Localization/English/a.xml')).toBeNull();
  });

  it('язык и файлы локализации определяются без учёта регистра', () => {
    expect(languageOf('Mods/X/Localization/English/a.xml')).toBe('English');
    expect(languageOf('mods/x/localization/russian/a.loca')).toBe('russian');
    expect(languageOf('Mods/X/meta.lsx')).toBeNull();
    expect(isLocalizationFile('Mods/X/Localization/English/a.LOCA')).toBe(true);
    expect(isLocalizationFile('Mods/X/Localization/English/a.lsx')).toBe(false);
    expect(isLocalizationFile('Localization/a.loca')).toBe(false);
  });

  it('близнецы — та же папка и то же базовое имя', () => {
    const pak = [
      'Mods/G/Localization/English/G.loca',
      'Mods/G/Localization/English/G.xml',
      'Mods/G/Localization/English/G.loca.xml',
      'Mods/G/Localization/English/Other.xml',
      'Mods/G/Localization/English/Sub/G.xml',
      'Localization/English/G.loca',
    ];
    expect(findSourceTwins('Mods/G/Localization/English/G.loca', pak)).toEqual([
      'Mods/G/Localization/English/G.xml',
      'Mods/G/Localization/English/G.loca.xml',
    ]);
    expect(locaBaseName('a/B.loca.xml')).toBe('b');
  });
});
