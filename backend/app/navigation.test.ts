import { describe, expect, it } from 'vitest';
import { isAllowedNavigation, originOf } from './navigation';

describe('originOf', () => {
  it('собирает происхождение для нестандартной схемы app://', () => {
    expect(originOf('app://ultima/index.html')).toBe('app://ultima');
  });

  it('учитывает порт dev-сервера', () => {
    expect(originOf('http://127.0.0.1:5273/src/main.tsx')).toBe('http://127.0.0.1:5273');
  });

  it('возвращает null для адресов без хоста и мусора', () => {
    expect(originOf('about:blank')).toBeNull();
    expect(originOf('not a url')).toBeNull();
  });
});

describe('isAllowedNavigation', () => {
  const appOrigin = 'app://ultima';

  it('разрешает переходы внутри приложения', () => {
    expect(isAllowedNavigation('app://ultima/index.html#/projects', appOrigin)).toBe(true);
  });

  it.each([
    'https://example.com/',
    'http://ultima/',
    'file:///C:/Windows/win.ini',
    'app://evil/index.html',
    'javascript:alert(1)',
    'about:blank',
    '',
  ])('запрещает %s', (target) => {
    expect(isAllowedNavigation(target, appOrigin)).toBe(false);
  });
});
