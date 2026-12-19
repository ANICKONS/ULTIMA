import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildLocaBinary } from '../../../tests/helpers/loca';
import { createTempDir } from '../../../tests/helpers/temp';
import { createDivine } from './divine';
import {
  buildLocaBinary as writeLoca,
  fitsLocaBinary,
  isLocaBinary,
  parseLocaBinary,
} from './loca-binary';
import { parseLocaXml } from './loca-xml';

describe('двоичный .loca', () => {
  it('ключи, версии и тексты по порядку; \\r\\n — \\n', () => {
    const data = buildLocaBinary([
      { uid: 'h1', version: 3, text: 'Deals <LSTag Tooltip="Damage">damage</LSTag>.' },
      { uid: 'h2', text: '' },
      { uid: 'h3', text: 'Строка\r\nдве' },
    ]);
    expect(isLocaBinary(data)).toBe(true);
    expect(parseLocaBinary(data)).toEqual([
      { uid: 'h1', version: '3', text: 'Deals <LSTag Tooltip="Damage">damage</LSTag>.' },
      { uid: 'h2', version: '1', text: '' },
      { uid: 'h3', version: '1', text: 'Строка\nдве' },
    ]);
    expect(parseLocaBinary(buildLocaBinary([]))).toEqual([]);
  });

  it('запись и чтение — те же записи; длинный ключ не влезает', () => {
    const entries = [
      {
        uid: 'h1',
        version: '4',
        text: 'Наносит <LSTag Tooltip="Damage">урон</LSTag>.\nВторая строка',
      },
      { uid: 'h2', version: '1', text: '' },
    ];
    expect(parseLocaBinary(writeLoca(entries))).toEqual(entries);
    expect(fitsLocaBinary([{ uid: 'h'.repeat(64), version: '1', text: '' }])).toBe(false);
    expect(() => writeLoca([{ uid: 'h'.repeat(64), version: '1', text: '' }])).toThrow(
      expect.objectContaining({ code: 'VALIDATION' }),
    );
  });

  it('не .loca и обрезанный файл — UNSUPPORTED_FORMAT', () => {
    expect(() => parseLocaBinary(Buffer.from('<?xml version="1.0"?>'))).toThrow(
      expect.objectContaining({ code: 'UNSUPPORTED_FORMAT' }),
    );
    const data = buildLocaBinary([{ uid: 'h1', text: 'Long enough text' }]);
    expect(() => parseLocaBinary(data.subarray(0, data.length - 4))).toThrow(
      expect.objectContaining({ code: 'UNSUPPORTED_FORMAT' }),
    );
  });
});

// Сверка с Divine на файле самой игры (только чтение папки игры).
const DIVINE_EXE = [
  process.env.APPDATA &&
    join(process.env.APPDATA, 'ULTIMA-dev', 'Tools', 'BG3', 'divine', '1.20.4', 'Divine.exe'),
].find((path) => path !== undefined && path !== '' && existsSync(path));
const RUSSIAN_PAK =
  'D:/SteamLibrary/steamapps/common/Baldurs Gate 3/Data/Localization/Russian/Russian.pak';

describe.skipIf(DIVINE_EXE === undefined || !existsSync(RUSSIAN_PAK))(
  'двоичный .loca и Divine',
  { timeout: 120_000 },
  () => {
    let temp: Awaited<ReturnType<typeof createTempDir>>;
    beforeAll(async () => {
      temp = await createTempDir();
    });
    afterAll(() => temp.cleanup());

    it('то же, что convert-loca', async () => {
      const divine = createDivine(DIVINE_EXE ?? '');
      await divine.extract(
        RUSSIAN_PAK,
        temp.dir,
        '(?i)^Localization/Russian/Gender/Neutral/russian_X_to_M\\.loca$',
      );
      const loca = join(
        temp.dir,
        'Localization',
        'Russian',
        'Gender',
        'Neutral',
        'russian_X_to_M.loca',
      );
      await divine.convertLoca(loca, join(temp.dir, 'out.xml'));
      const native = parseLocaBinary(await readFile(loca));
      expect(native.length).toBeGreaterThan(100);
      expect(native).toEqual(parseLocaXml(await readFile(join(temp.dir, 'out.xml'), 'utf8')));
    });

    it('свой .loca Divine читает так же', async () => {
      const divine = createDivine(DIVINE_EXE ?? '');
      const entries = [
        {
          uid: 'h1aaaa',
          version: '3',
          text: 'Огненный <LSTag Tooltip="Fire">шар</LSTag> & «кавычки»\nстрока',
        },
        { uid: 'h2bbbb', version: '1', text: '' },
        { uid: 'h3cccc', version: '12', text: 'Ёлка [1] {0}' },
      ];
      const file = join(temp.dir, 'own.loca');
      await writeFile(file, writeLoca(entries));
      await divine.convertLoca(file, join(temp.dir, 'own.xml'));
      expect(parseLocaXml(await readFile(join(temp.dir, 'own.xml'), 'utf8'))).toEqual(entries);
    });
  },
);
