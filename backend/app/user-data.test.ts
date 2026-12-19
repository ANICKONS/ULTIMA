import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveUserDataDir, type UserDataInput } from './user-data';

const appDataDir = join('C:', 'Users', 'user', 'AppData', 'Roaming');
const base: UserDataInput = {
  appDataDir,
  isPackaged: true,
  commandLineDir: undefined,
  envOverride: undefined,
};

describe('resolveUserDataDir', () => {
  it('установленная версия пишет в %APPDATA%\\ULTIMA, как 1.x', () => {
    expect(resolveUserDataDir(base)).toBe(join(appDataDir, 'ULTIMA'));
  });

  it('установленная версия игнорирует ULTIMA_USER_DATA', () => {
    expect(resolveUserDataDir({ ...base, envOverride: join('D:', 'elsewhere') })).toBe(
      join(appDataDir, 'ULTIMA'),
    );
  });

  it('явный --user-data-dir работает и в установленной версии', () => {
    const custom = join('D:', 'portable', 'ULTIMA');
    expect(resolveUserDataDir({ ...base, commandLineDir: custom })).toBe(custom);
  });

  it('разработка не трогает настоящие данные', () => {
    expect(resolveUserDataDir({ ...base, isPackaged: false })).toBe(join(appDataDir, 'ULTIMA-dev'));
  });

  it('разработка принимает ULTIMA_USER_DATA, но только абсолютный путь', () => {
    const custom = join('D:', 'tmp', 'ultima-e2e');
    expect(resolveUserDataDir({ ...base, isPackaged: false, envOverride: custom })).toBe(custom);
    expect(resolveUserDataDir({ ...base, isPackaged: false, envOverride: 'relative' })).toBe(
      join(appDataDir, 'ULTIMA-dev'),
    );
  });

  it('пустой или относительный --user-data-dir игнорируется', () => {
    expect(resolveUserDataDir({ ...base, commandLineDir: '' })).toBe(join(appDataDir, 'ULTIMA'));
    expect(resolveUserDataDir({ ...base, commandLineDir: 'data' })).toBe(
      join(appDataDir, 'ULTIMA'),
    );
  });
});
