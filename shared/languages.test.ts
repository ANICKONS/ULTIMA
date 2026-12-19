import { describe, expect, it } from 'vitest';
import { withLanguageSuffix } from './languages';

describe('withLanguageSuffix', () => {
  it('добавляет суффикс языка', () => {
    expect(withLanguageSuffix('Fount of Moonlight', 'ru')).toBe('Fount of Moonlight_RU');
  });

  it('заменяет суффикс другого языка, а не дописывает второй', () => {
    expect(withLanguageSuffix('Mod_RU', 'de')).toBe('Mod_DE');
    expect(withLanguageSuffix('Mod_ru', 'uk')).toBe('Mod_UK');
  });

  it('неизвестный язык не меняет имя', () => {
    expect(withLanguageSuffix('Mod', 'xx')).toBe('Mod');
  });
});
