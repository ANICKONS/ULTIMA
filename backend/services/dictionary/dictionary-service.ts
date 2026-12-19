// Словарь игры: официальный (собирается из файлов установленной игры) и термины пользователя.
// Хранение — `dictionary\<GAME>\official.<язык>.json` и `user.<язык>.json`. Термин
// пользователя побеждает официальный (решение владельца). Папка игры только читается.
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import {
  DICTIONARY_FILE_FORMAT,
  DictionaryFileSchema,
  OFFICIAL_DICTIONARY_VERSION,
  OfficialDictionarySchema,
  type DictionaryFile,
  type DictionaryImportResult,
  UserDictionarySchema,
  UserTermInputSchema,
  type DictionaryEntry,
  type DictionaryStatus,
  type OfficialDictionary,
  type TermMatch,
  type UserTerm,
  type UserTermInput,
} from '@shared/dictionary';
import type { GameId } from '@shared/games';
import { readJsonFile, writeJsonAtomic } from '../../core/atomic';
import { AppError } from '../../core/errors';
import type { Logger } from '../../core/log-types';
import type { AppPaths } from '../../core/paths';
import type { GameModule } from '../../games/contract';
import type { GameRegistry } from '../../games/registry';
import { createGlossary } from '../../translation/glossary';
import { englishStem, minePhrases, PHRASE_WORD, type Phrase } from '../../translation/phrases';
import type { Glossary } from '../../translation/types';
import type { IntegrationService } from '../integration/integration-service';
import type { OperationOptions } from '../projects/project-service';
import type { ToolManager } from '../tools/tool-manager';

export interface DictionaryService {
  status(gameId: GameId, language: string): Promise<DictionaryStatus>;
  /** Собрать официальный словарь заново из файлов игры. */
  build(gameId: GameId, language: string, operation: OperationOptions): Promise<DictionaryStatus>;
  search(
    gameId: GameId,
    language: string,
    query: string,
    limit: number,
  ): Promise<{ items: DictionaryEntry[]; total: number }>;
  save(gameId: GameId, language: string, input: UserTermInput): Promise<UserTerm>;
  remove(gameId: GameId, language: string, id: string): Promise<void>;
  match(gameId: GameId, language: string, text: string): Promise<TermMatch[]>;
  /**
   * Словарь для авто-перевода. Официального нет или игра обновилась — сначала собирает его
   * (без ошибки: не вышло — переводим с тем, что есть). Словаря нет совсем — `null`.
   */
  glossaryFor(gameId: GameId, language: string, signal: AbortSignal): Promise<Glossary | null>;
  /**
   * Тексты описаний игры (английский → перевод) из собранного официального словаря — память
   * переводов для авто-перевода. Не собран — пусто (сборку запускает `glossaryFor`).
   */
  officialTexts(gameId: GameId, language: string): Promise<readonly (readonly [string, string])[]>;
  /** Словарь для файла обмена: термины пользователя и официальные названия, без текстов игры. */
  exportFile(gameId: GameId, language: string): Promise<DictionaryFile>;
  /**
   * Импорт файла обмена. Термины добавляются, совпадающие по английскому с вашими не меняют
   * ваш перевод. Официальные названия встают вместо словаря, только если его нет или он сам
   * импортирован: собранный из своей игры главнее.
   */
  importFile(gameId: GameId, language: string, file: unknown): Promise<DictionaryImportResult>;
}

export interface DictionaryServiceOptions {
  games: GameRegistry;
  integration: Pick<IntegrationService, 'status'>;
  tools: Pick<ToolManager, 'resolve'>;
  paths: Pick<AppPaths, 'forGame' | 'temp'>;
  log: Logger;
  now?: () => Date;
}

const LANGUAGE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/;

export function createDictionaryService(options: DictionaryServiceOptions): DictionaryService {
  const { games, integration, tools, paths, log } = options;
  const now = options.now ?? (() => new Date());
  const official = new Map<string, OfficialDictionary | null>();
  const user = new Map<string, UserTerm[]>();
  const glossaries = new Map<string, Glossary>();
  const builds = new Map<string, Promise<OfficialDictionary>>();
  /** Запись в файл пользователя — по очереди: две правки подряд не теряют друг друга. */
  let writes: Promise<unknown> = Promise.resolve();

  function fileOf(game: GameModule, kind: 'official' | 'user', language: string): string {
    if (!LANGUAGE.test(language)) throw new AppError('VALIDATION', 'Invalid language');
    return join(paths.forGame('dictionary', game.folder), `${kind}.${language}.json`);
  }
  const keyOf = (game: GameModule, language: string) => `${game.folder}:${language}`;
  const supported = (game: GameModule, language: string) =>
    game.dictionary?.languages.includes(language) === true;

  async function loadOfficial(
    game: GameModule,
    language: string,
  ): Promise<OfficialDictionary | null> {
    const key = keyOf(game, language);
    if (official.has(key)) return official.get(key) ?? null;
    if (!supported(game, language)) return null;
    const result = await readJsonFile(fileOf(game, 'official', language), OfficialDictionarySchema);
    if (result.status === 'corrupt') {
      log.warn('dictionary: official file is damaged, it will be rebuilt', {
        game: game.folder,
        quarantinedTo: result.quarantinedTo,
      });
    }
    const value = result.status === 'ok' ? result.value : null;
    official.set(key, value);
    return value;
  }

  async function loadUser(game: GameModule, language: string): Promise<UserTerm[]> {
    const key = keyOf(game, language);
    const cached = user.get(key);
    if (cached !== undefined) return cached;
    const result = await readJsonFile(fileOf(game, 'user', language), UserDictionarySchema);
    if (result.status === 'corrupt') {
      log.warn('dictionary: user file is damaged and was set aside', {
        game: game.folder,
        quarantinedTo: result.quarantinedTo,
      });
    }
    const terms = result.status === 'ok' ? result.value.terms : [];
    user.set(key, terms);
    return terms;
  }

  async function storeUser(game: GameModule, language: string, terms: UserTerm[]): Promise<void> {
    await mkdir(paths.forGame('dictionary', game.folder), { recursive: true });
    await writeJsonAtomic(fileOf(game, 'user', language), { version: 1, terms });
    user.set(keyOf(game, language), terms);
    glossaries.delete(keyOf(game, language));
  }

  /** Папка игры и Divine: можно ли собрать официальный словарь сейчас. */
  async function buildable(
    game: GameModule,
  ): Promise<{ gamePath: string } | { reason: 'no-game' | 'no-tool' }> {
    const status = await integration.status(game.descriptor.id);
    if (status.gamePath === null || !status.gamePath.valid) return { reason: 'no-game' };
    // Инструменты для чтения модов (BG3 — Divine и .NET) читают и паки самой игры.
    if (!status.canOpen) return { reason: 'no-tool' };
    return { gamePath: status.gamePath.path };
  }

  async function status(game: GameModule, language: string): Promise<DictionaryStatus> {
    const terms = await loadUser(game, language);
    const base = { language, user: terms.length };
    const source = game.dictionary;
    if (source === undefined || !supported(game, language)) {
      return {
        ...base,
        supported: false,
        official: {
          state: 'unavailable',
          reason: null,
          imported: false,
          builtAt: null,
          names: 0,
          tags: 0,
          texts: 0,
        },
      };
    }
    const current = await loadOfficial(game, language);
    const ready = await buildable(game);
    const counts =
      current === null
        ? { builtAt: null, names: 0, tags: 0, texts: 0 }
        : {
            builtAt: current.builtAt,
            names: current.names.length,
            tags: Object.keys(current.tags).length,
            texts: current.texts.length,
          };
    if ('reason' in ready) {
      // Собранный словарь работает и без папки игры; проверить, не устарел ли, нельзя.
      return {
        ...base,
        supported: true,
        official: {
          state: current === null ? 'unavailable' : 'ready',
          reason: ready.reason,
          imported: current?.origin === 'import',
          ...counts,
        },
      };
    }
    let state: DictionaryStatus['official']['state'] = 'missing';
    // Импортированный словарь не сверяется с игрой: его собрали на другом компьютере.
    if (current?.origin === 'import') state = 'ready';
    else if (current !== null) {
      const fingerprint = await source.fingerprint(ready.gamePath, language);
      // Словарь старой версии (без текстов описаний) или другой версии игры — собрать заново.
      state =
        fingerprint === current.fingerprint && current.version === OFFICIAL_DICTIONARY_VERSION
          ? 'ready'
          : 'outdated';
    }
    return {
      ...base,
      supported: true,
      official: { state, reason: null, imported: current?.origin === 'import', ...counts },
    };
  }

  async function build(
    game: GameModule,
    language: string,
    operation: OperationOptions,
  ): Promise<OfficialDictionary> {
    const source = game.dictionary;
    if (source === undefined || !supported(game, language)) {
      throw new AppError('NOT_SUPPORTED', 'The game has no official dictionary for the language', {
        language,
      });
    }
    const key = keyOf(game, language);
    const running = builds.get(key);
    if (running !== undefined) return running;
    const task = (async () => {
      const ready = await buildable(game);
      if ('reason' in ready) {
        throw new AppError(
          ready.reason === 'no-game' ? 'NOT_FOUND' : 'TOOL_MISSING',
          'Cannot build the dictionary',
          {
            reason: ready.reason,
          },
        );
      }
      await mkdir(paths.temp, { recursive: true });
      const tempDir = await mkdtemp(join(paths.temp, 'dict-'));
      const started = Date.now();
      try {
        const dictionary = await source.build(ready.gamePath, language, {
          tempDir,
          signal: operation.signal,
          progress: operation.onProgress,
          resolveTool: async (toolId) => {
            const pkg = game.packages.find((item) => item.id === toolId);
            if (pkg === undefined) throw new AppError('NOT_FOUND', 'Unknown tool', { toolId });
            return tools.resolve(game.folder, pkg);
          },
        });
        await mkdir(paths.forGame('dictionary', game.folder), { recursive: true });
        await writeJsonAtomic(fileOf(game, 'official', language), dictionary);
        official.set(key, dictionary);
        glossaries.delete(key);
        log.info('dictionary: official built', {
          game: game.folder,
          language,
          names: dictionary.names.length,
          tags: Object.keys(dictionary.tags).length,
          texts: dictionary.texts.length,
          ms: Date.now() - started,
        });
        return dictionary;
      } finally {
        await rm(tempDir, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
      }
    })();
    builds.set(key, task);
    try {
      return await task;
    } finally {
      builds.delete(key);
    }
  }

  /**
   * Выражения из текстов игры (phrases.ts): считаются по собранному словарю один раз и живут,
   * пока словарь тот же. Имена словаря выражениями не дублируются.
   */
  const phraseCache = new Map<string, { builtAt: string; phrases: readonly Phrase[] }>();
  function phrasesOf(key: string, official: OfficialDictionary | null): readonly Phrase[] {
    if (official === null || official.texts.length === 0) return [];
    const cached = phraseCache.get(key);
    if (cached?.builtAt === official.builtAt) return cached.phrases;
    const started = Date.now();
    const known = new Set(
      official.names.map((name) =>
        [...name.source.matchAll(PHRASE_WORD)].map((match) => englishStem(match[0])).join(' '),
      ),
    );
    const phrases = minePhrases(official.texts, known);
    phraseCache.set(key, { builtAt: official.builtAt, phrases });
    log.info('dictionary: phrases', { key, phrases: phrases.length, ms: Date.now() - started });
    return phrases;
  }

  async function glossary(game: GameModule, language: string): Promise<Glossary | null> {
    const key = keyOf(game, language);
    const cached = glossaries.get(key);
    if (cached !== undefined) return cached;
    const [officialTerms, userTerms] = await Promise.all([
      loadOfficial(game, language),
      loadUser(game, language),
    ]);
    if (officialTerms === null && userTerms.length === 0) return null;
    const created = createGlossary({
      official: officialTerms,
      user: userTerms,
      taggedSpans: game.dictionary?.taggedSpans ?? (() => []),
      phrases: phrasesOf(key, officialTerms),
    });
    glossaries.set(key, created);
    return created;
  }

  const queue = <T>(task: () => Promise<T>): Promise<T> => {
    const result = writes.then(task, task);
    writes = result.catch(() => undefined);
    return result;
  };

  return {
    status: (gameId, language) => status(games.get(gameId), language),

    async build(gameId, language, operation) {
      const game = games.get(gameId);
      await build(game, language, operation);
      return status(game, language);
    },

    async search(gameId, language, query, limit) {
      const game = games.get(gameId);
      const [officialTerms, userTerms] = await Promise.all([
        loadOfficial(game, language),
        loadUser(game, language),
      ]);
      const needle = query.trim().toLowerCase();
      const hit = (source: string, target: string) =>
        needle === '' ||
        source.toLowerCase().includes(needle) ||
        target.toLowerCase().includes(needle);
      const officialBySource = new Map(
        (officialTerms?.names ?? []).map((name) => [name.source.toLowerCase(), name]),
      );
      const own = userTerms
        .filter((term) => hit(term.source, term.target))
        .sort((a, b) => a.source.localeCompare(b.source, 'en'))
        .map((term): DictionaryEntry => ({
          source: term.source,
          target: term.target,
          origin: 'user',
          kinds: [],
          id: term.id,
          note: term.note,
          replaces: officialBySource.get(term.source.toLowerCase())?.target ?? null,
        }));
      const replaced = new Set(userTerms.map((term) => term.source.toLowerCase()));
      // Совпадение с начала слова — выше, короткие имена — выше длинных.
      const rank = (source: string) => {
        const lower = source.toLowerCase();
        return needle === ''
          ? 1
          : lower.startsWith(needle)
            ? 0
            : lower.includes(` ${needle}`)
              ? 1
              : 2;
      };
      const names = (officialTerms?.names ?? [])
        .filter((name) => !replaced.has(name.source.toLowerCase()) && hit(name.source, name.target))
        .sort(
          (a, b) =>
            rank(a.source) - rank(b.source) ||
            a.source.length - b.source.length ||
            a.source.localeCompare(b.source, 'en'),
        );
      // Выражения из текстов игры — после имён: их можно заменить своим термином.
      const officialSources = new Set(names.map((name) => name.source.toLowerCase()));
      const phrases = phrasesOf(keyOf(game, language), officialTerms)
        .filter(
          (phrase) =>
            !replaced.has(phrase.source) &&
            !officialSources.has(phrase.source) &&
            hit(phrase.source, phrase.target),
        )
        .sort((a, b) => rank(a.source) - rank(b.source) || b.texts - a.texts);
      const items = [
        ...own,
        ...names.map((name): DictionaryEntry => ({
          source: name.source,
          target: name.target,
          origin: 'official',
          kinds: name.kinds,
          id: null,
          note: '',
          replaces: null,
        })),
        ...phrases.map((phrase): DictionaryEntry => ({
          source: phrase.source,
          target: phrase.target,
          origin: 'official',
          kinds: [],
          id: null,
          note: '',
          replaces: null,
        })),
      ];
      return { items: items.slice(0, limit), total: items.length };
    },

    save(gameId, language, input) {
      const game = games.get(gameId);
      return queue(async () => {
        const term = UserTermInputSchema.parse(input);
        const terms = [...(await loadUser(game, language))];
        const at =
          term.id !== undefined
            ? terms.findIndex((item) => item.id === term.id)
            : terms.findIndex((item) => item.source.toLowerCase() === term.source.toLowerCase());
        if (term.id !== undefined && at === -1) {
          throw new AppError('NOT_FOUND', 'Term not found', { id: term.id });
        }
        // Другой термин с тем же английским — заменяется: у слова один перевод.
        const duplicate = terms.findIndex(
          (item, index) => index !== at && item.source.toLowerCase() === term.source.toLowerCase(),
        );
        const saved: UserTerm = {
          id: at === -1 ? randomUUID() : (terms[at]?.id ?? randomUUID()),
          source: term.source,
          target: term.target,
          // Правка перевода термина из строки (без id и заметки) прежнюю заметку не стирает.
          note:
            term.id === undefined && term.note === '' && at !== -1
              ? (terms[at]?.note ?? '')
              : term.note,
          updatedAt: now().toISOString(),
        };
        if (at === -1) terms.push(saved);
        else terms[at] = saved;
        if (duplicate !== -1) terms.splice(duplicate, 1);
        await storeUser(game, language, terms);
        return saved;
      });
    },

    remove(gameId, language, id) {
      const game = games.get(gameId);
      return queue(async () => {
        const terms = await loadUser(game, language);
        const next = terms.filter((term) => term.id !== id);
        if (next.length === terms.length) throw new AppError('NOT_FOUND', 'Term not found', { id });
        await storeUser(game, language, next);
      });
    },

    async officialTexts(gameId, language) {
      return (await loadOfficial(games.get(gameId), language))?.texts ?? [];
    },

    async exportFile(gameId, language) {
      const game = games.get(gameId);
      const [terms, current] = await Promise.all([
        loadUser(game, language),
        loadOfficial(game, language),
      ]);
      return {
        format: DICTIONARY_FILE_FORMAT,
        version: 1,
        game: gameId,
        language,
        exportedAt: now().toISOString(),
        terms: terms.map(({ source, target, note }) => ({ source, target, note })),
        // Тексты описаний игры не выгружаются (решение владельца): только названия и теги.
        official: current === null ? null : { names: current.names, tags: current.tags },
      };
    },

    importFile(gameId, language, input) {
      const game = games.get(gameId);
      return queue(async () => {
        const parsed = DictionaryFileSchema.safeParse(input);
        if (!parsed.success) {
          throw new AppError('VALIDATION', 'Not a dictionary file', { reason: 'bad-file' });
        }
        const file = parsed.data;
        if (file.game !== gameId) {
          throw new AppError('VALIDATION', 'Dictionary of another game', {
            reason: 'other-game',
            game: file.game,
          });
        }
        if (file.language !== language) {
          throw new AppError('VALIDATION', 'Dictionary of another language', {
            reason: 'other-language',
            language: file.language,
          });
        }
        const result: DictionaryImportResult = {
          added: 0,
          same: 0,
          kept: 0,
          names: 0,
          officialSkipped: false,
        };
        const terms = [...(await loadUser(game, language))];
        const bySource = new Map(terms.map((term) => [term.source.toLowerCase(), term]));
        for (const item of file.terms) {
          const mine = bySource.get(item.source.toLowerCase());
          if (mine !== undefined) {
            if (mine.target === item.target) result.same += 1;
            else result.kept += 1;
            continue;
          }
          const term: UserTerm = {
            id: randomUUID(),
            source: item.source,
            target: item.target,
            note: item.note,
            updatedAt: now().toISOString(),
          };
          terms.push(term);
          bySource.set(term.source.toLowerCase(), term);
          result.added += 1;
        }
        if (result.added > 0) await storeUser(game, language, terms);
        if (file.official !== null && supported(game, language)) {
          const current = await loadOfficial(game, language);
          if (current !== null && current.origin !== 'import') {
            result.officialSkipped = true;
          } else {
            const dictionary: OfficialDictionary = {
              version: OFFICIAL_DICTIONARY_VERSION,
              language,
              builtAt: now().toISOString(),
              fingerprint: 'imported',
              names: file.official.names,
              tags: file.official.tags,
              texts: [],
              origin: 'import',
            };
            await mkdir(paths.forGame('dictionary', game.folder), { recursive: true });
            await writeJsonAtomic(fileOf(game, 'official', language), dictionary);
            official.set(keyOf(game, language), dictionary);
            glossaries.delete(keyOf(game, language));
            result.names = dictionary.names.length;
          }
        }
        log.info('dictionary: imported', { game: game.folder, language, ...result });
        return result;
      });
    },

    async match(gameId, language, text) {
      return (await glossary(games.get(gameId), language))?.find(text) ?? [];
    },

    async glossaryFor(gameId, language, signal) {
      const game = games.get(gameId);
      if (supported(game, language)) {
        try {
          const current = await status(game, language);
          if (current.official.state === 'missing' || current.official.state === 'outdated') {
            await build(game, language, { signal, onProgress: () => undefined });
          }
        } catch (error) {
          if (signal.aborted) throw error;
          log.warn('dictionary: official was not built, translating without it', {
            game: game.folder,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
      return glossary(game, language);
    },
  };
}
