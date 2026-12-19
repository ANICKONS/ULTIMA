import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { OfficialDictionary } from '@shared/dictionary';
import type { IntegrationStatus } from '@shared/games';
import { createMemoryLogger, createTempDir } from '../../../tests/helpers/temp';
import { createAppPaths } from '../../core/paths';
import { bg3 } from '../../games/bg3';
import type { OfficialDictionarySource } from '../../games/contract';
import { mysummercar } from '../../games/mysummercar';
import { createGameRegistry } from '../../games/registry';
import { createDictionaryService } from './dictionary-service';

const dictionary = (fingerprint: string): OfficialDictionary => ({
  version: 3,
  texts: [['Cannot cast or concentrate on spells.', 'Не может творить заклинания.']],
  language: 'ru',
  builtAt: '2026-12-12T00:00:00.000Z',
  fingerprint,
  names: [
    { source: 'Battlerager', target: 'Бронеборец', kinds: ['class'], lower: true },
    { source: 'Rage', target: 'Ярость', kinds: ['status'], lower: true },
    { source: 'Reckless Attack', target: 'Безрассудная атака', kinds: ['spell'], lower: true },
  ],
  tags: { BLINDED: { blinded: 'ослеплен' } },
});

describe('словарь игры', () => {
  let temp: Awaited<ReturnType<typeof createTempDir>>;
  let fingerprint: string;
  let gameValid: boolean;
  let source: OfficialDictionarySource & { build: Mock<OfficialDictionarySource['build']> };

  beforeEach(async () => {
    temp = await createTempDir();
    fingerprint = 'v1';
    gameValid = true;
    source = {
      languages: ['ru'],
      fingerprint: () => Promise.resolve(fingerprint),
      taggedSpans: bg3.dictionary?.taggedSpans ?? (() => []),
      build: vi.fn<OfficialDictionarySource['build']>((_gamePath, _language, context) => {
        context.progress('terms', 1, 1);
        return Promise.resolve(dictionary(fingerprint));
      }),
    };
  });
  afterEach(() => temp.cleanup());

  const service = () => {
    const paths = createAppPaths(temp.dir);
    return createDictionaryService({
      games: createGameRegistry([{ ...bg3, dictionary: source }, mysummercar]),
      integration: {
        status: (gameId): Promise<IntegrationStatus> =>
          Promise.resolve({
            gameId,
            gamePath: { path: 'D:\\Games\\BG3', source: 'auto', valid: gameValid },
            tools: [],
            components: [],
            canOpen: true,
            canPack: true,
          }),
      },
      tools: { resolve: () => Promise.resolve('Divine.exe') },
      paths,
      log: createMemoryLogger(),
    });
  };
  const operation = () => ({ signal: new AbortController().signal, onProgress: vi.fn() });

  it('не собран → собран → игра обновилась: «устарел»', async () => {
    const terms = service();
    expect((await terms.status('bg3', 'ru')).official).toMatchObject({
      state: 'missing',
      names: 0,
    });
    const built = await terms.build('bg3', 'ru', operation());
    expect(built.official).toMatchObject({ state: 'ready', names: 3, tags: 1 });
    // Новый экземпляр читает словарь с диска.
    fingerprint = 'v2';
    expect((await service().status('bg3', 'ru')).official.state).toBe('outdated');
  });

  it('словарь прошлой версии (без текстов описаний) — «устарел», перевод соберёт новый', async () => {
    const paths = createAppPaths(temp.dir);
    const dir = paths.forGame('dictionary', 'BG3');
    await mkdir(dir, { recursive: true });
    const old: Record<string, unknown> = { ...dictionary(fingerprint), version: 1 };
    delete old.texts;
    await writeFile(join(dir, 'official.ru.json'), JSON.stringify(old), 'utf8');
    const terms = service();
    expect((await terms.status('bg3', 'ru')).official).toMatchObject({
      state: 'outdated',
      texts: 0,
    });
    expect(await terms.officialTexts('bg3', 'ru')).toEqual([]);
    await terms.glossaryFor('bg3', 'ru', new AbortController().signal);
    expect(source.build).toHaveBeenCalledTimes(1);
    expect(await terms.officialTexts('bg3', 'ru')).toEqual([
      ['Cannot cast or concentrate on spells.', 'Не может творить заклинания.'],
    ]);
  });

  it('словарь версии 2 (слова в тегах в самой частой форме) — «устарел»', async () => {
    const dir = createAppPaths(temp.dir).forGame('dictionary', 'BG3');
    await mkdir(dir, { recursive: true });
    const old = { ...dictionary(fingerprint), version: 2 };
    await writeFile(join(dir, 'official.ru.json'), JSON.stringify(old), 'utf8');
    expect((await service().status('bg3', 'ru')).official.state).toBe('outdated');
  });

  it('без папки игры собранный словарь работает, собрать новый нельзя', async () => {
    const terms = service();
    await terms.build('bg3', 'ru', operation());
    gameValid = false;
    expect((await terms.status('bg3', 'ru')).official).toMatchObject({
      state: 'ready',
      reason: 'no-game',
    });
    await expect(terms.build('bg3', 'ru', operation())).rejects.toMatchObject({
      details: { reason: 'no-game' },
    });
    expect((await service().status('bg3', 'de')).supported).toBe(false);
  });

  it('перевод сам собирает официальный словарь; не вышло — переводит со своими терминами', async () => {
    const terms = service();
    const glossary = await terms.glossaryFor('bg3', 'ru', new AbortController().signal);
    expect(source.build).toHaveBeenCalledTimes(1);
    expect(glossary?.exact('Rage')).toBe('Ярость');

    source.build.mockRejectedValueOnce(new Error('Divine failed'));
    const broken = service();
    fingerprint = 'v3';
    await broken.save('bg3', 'ru', { source: 'Spirit Shield', target: 'Духовный щит' });
    const fallback = await broken.glossaryFor('bg3', 'ru', new AbortController().signal);
    expect(fallback?.exact('Spirit Shield')).toBe('Духовный щит');
  });

  it('свой термин заменяет официальный: в поиске, в строке и после перезапуска', async () => {
    const terms = service();
    await terms.build('bg3', 'ru', operation());
    const saved = await terms.save('bg3', 'ru', {
      source: 'battlerager',
      target: 'Боевой берсерк',
      note: 'как в сообществе',
    });
    const found = await terms.search('bg3', 'ru', 'battle', 10);
    expect(found).toEqual({
      total: 1,
      items: [
        {
          source: 'battlerager',
          target: 'Боевой берсерк',
          origin: 'user',
          kinds: [],
          id: saved.id,
          note: 'как в сообществе',
          replaces: 'Бронеборец',
        },
      ],
    });
    expect(await terms.match('bg3', 'ru', 'The Battlerager is in a Rage.')).toEqual([
      { source: 'Battlerager', target: 'Боевой берсерк', origin: 'user', tagged: false },
      { source: 'Rage', target: 'ярость', origin: 'official', tagged: false },
    ]);

    // Тот же английский — тот же термин: перевод меняется, второй записи нет.
    await terms.save('bg3', 'ru', { source: 'Battlerager', target: 'Бронеборец-берсерк' });
    const again = await service().search('bg3', 'ru', '', 10);
    // Правка перевода из строки (без заметки) заметку не стирает.
    expect(again.items.filter((item) => item.origin === 'user')).toEqual([
      expect.objectContaining({
        id: saved.id,
        target: 'Бронеборец-берсерк',
        note: 'как в сообществе',
      }),
    ]);

    await terms.remove('bg3', 'ru', saved.id);
    expect((await service().status('bg3', 'ru')).user).toBe(0);
    await expect(terms.remove('bg3', 'ru', saved.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('поиск: начало слова и короткие имена выше, список обрезается до limit', async () => {
    const terms = service();
    await terms.build('bg3', 'ru', operation());
    const found = await terms.search('bg3', 'ru', 'ra', 2);
    expect(found.total).toBe(2);
    expect(found.items.map((item) => item.source)).toEqual(['Rage', 'Battlerager']);
  });

  it('экспорт: термины и официальные названия с тегами, без текстов описаний игры', async () => {
    const terms = service();
    await terms.build('bg3', 'ru', operation());
    await terms.save('bg3', 'ru', { source: 'Owlbear', target: 'Совомедведь', note: 'зверь' });
    const file = await terms.exportFile('bg3', 'ru');
    expect(file).toMatchObject({ format: 'ultima-dictionary', version: 1, game: 'bg3' });
    expect(file.terms).toEqual([{ source: 'Owlbear', target: 'Совомедведь', note: 'зверь' }]);
    expect(file.official?.names).toHaveLength(3);
    expect(file.official?.tags).toEqual({ BLINDED: { blinded: 'ослеплен' } });
    expect(JSON.stringify(file)).not.toContain('Cannot cast');
  });

  it('импорт без игры: названия становятся словарём, ваши термины не меняются', async () => {
    const shared = service();
    await shared.build('bg3', 'ru', operation());
    await shared.save('bg3', 'ru', { source: 'Owlbear', target: 'Совомедведь' });
    await shared.save('bg3', 'ru', { source: 'Wild Shape', target: 'Дикий облик' });
    const file = await shared.exportFile('bg3', 'ru');

    // Другой компьютер: игры нет, свой перевод одного термина уже есть.
    await temp.cleanup();
    temp = await createTempDir();
    gameValid = false;
    const mine = service();
    await mine.save('bg3', 'ru', { source: 'owlbear', target: 'Совомед' });
    expect((await mine.status('bg3', 'ru')).official.state).toBe('unavailable');
    const result = await mine.importFile('bg3', 'ru', file);
    expect(result).toEqual({ added: 1, same: 0, kept: 1, names: 3, officialSkipped: false });
    const status = await service().status('bg3', 'ru');
    expect(status.official).toMatchObject({ state: 'ready', imported: true, names: 3, texts: 0 });
    expect(status.user).toBe(2);
    expect((await mine.match('bg3', 'ru', 'An owlbear attacks.'))[0]?.target).toBe('Совомед');
    // Повторный импорт ничего не добавляет.
    expect(await mine.importFile('bg3', 'ru', file)).toMatchObject({ added: 0, same: 1, kept: 1 });
  });

  it('импорт: собранный из своей игры словарь главнее; чужой файл и мусор — ошибка', async () => {
    const terms = service();
    await terms.build('bg3', 'ru', operation());
    const file = await terms.exportFile('bg3', 'ru');
    expect(await terms.importFile('bg3', 'ru', file)).toMatchObject({ officialSkipped: true });
    expect((await terms.status('bg3', 'ru')).official).toMatchObject({ imported: false });
    await expect(terms.importFile('bg3', 'ru', { hello: 1 })).rejects.toMatchObject({
      code: 'VALIDATION',
      details: { reason: 'bad-file' },
    });
    await expect(
      terms.importFile('mysummercar', 'ru', { ...file, game: 'bg3' }),
    ).rejects.toMatchObject({ details: { reason: 'other-game' } });
    await expect(terms.importFile('bg3', 'uk', file)).rejects.toMatchObject({
      details: { reason: 'other-language' },
    });
  });
});
