import { describe, expect, it } from 'vitest';
import { parseDisplayAdapters } from './gpu';

const EXPORT = [
  'Windows Registry Editor Version 5.00',
  '',
  '[HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}]',
  '',
  '[HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0000]',
  '"DriverDesc"="NVIDIA GeForce RTX 5070 Ti"',
  '"HardwareInformation.MemorySize"=dword:fff00000',
  '"HardwareInformation.qwMemorySize"=hex(b):00,00,f0,fa,03,00,00,00',
  '',
  '[HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0000\\Settings]',
  '"DriverDesc"="should be ignored"',
  '',
  '[HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0001]',
  '"DriverDesc"="Intel(R) UHD Graphics 770"',
  '"HardwareInformation.MemorySize"=dword:80000000',
  '',
  '[HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0002]',
  '"DriverDesc"="Microsoft Basic Display Adapter"',
  '"HardwareInformation.MemorySize"=dword:10000000',
].join('\r\n');

describe('видеокарта из реестра', () => {
  it('64-битная память, запасная 32-битная, программные адаптеры пропускаются', () => {
    expect(parseDisplayAdapters(EXPORT)).toEqual([
      { name: 'NVIDIA GeForce RTX 5070 Ti', vramBytes: 17_094_934_528 },
      { name: 'Intel(R) UHD Graphics 770', vramBytes: 2_147_483_648 },
    ]);
  });
});
