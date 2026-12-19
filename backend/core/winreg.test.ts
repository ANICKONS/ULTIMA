import { describe, expect, it } from 'vitest';
import { decodeRegFile, parseRegExport } from './winreg';

const exported = [
  'Windows Registry Editor Version 5.00',
  '',
  '[HKEY_CURRENT_USER\\Software\\Valve\\Steam]',
  '"SteamPath"="d:/игры/steam"',
  '"SteamExe"="d:/игры/steam/steam.exe"',
  '"Language"="russian"',
  '"AutoLoginUser"="user \\"quoted\\""',
  '"RunningAppID"=dword:00000000',
  '"Blob"=hex:01,02,\\',
  '  03,04',
  '@="default value"',
  '',
  '[HKEY_CURRENT_USER\\Software\\Valve\\Steam\\Apps]',
  '"Count"=dword:00000001',
  '',
].join('\r\n');

describe('parseRegExport', () => {
  it('читает строковые значения, в том числе с кириллицей и кавычками', () => {
    const values = parseRegExport(exported).get('hkey_current_user\\software\\valve\\steam');
    expect(values?.get('SteamPath')).toBe('d:/игры/steam');
    expect(values?.get('AutoLoginUser')).toBe('user "quoted"');
    expect(values?.get('')).toBe('default value');
  });

  it('пропускает dword и hex', () => {
    const values = parseRegExport(exported).get('hkey_current_user\\software\\valve\\steam');
    expect(values?.has('RunningAppID')).toBe(false);
    expect(values?.has('Blob')).toBe(false);
    expect(
      parseRegExport(exported).get('hkey_current_user\\software\\valve\\steam\\apps')?.size,
    ).toBe(0);
  });
});

describe('decodeRegFile', () => {
  it('reg export пишет UTF-16LE с BOM — кириллица не теряется (MSC-12)', () => {
    const buffer = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(exported, 'utf16le')]);
    expect(decodeRegFile(buffer)).toBe(exported);
  });
});
