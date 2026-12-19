import { readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import type { BrowserWindow, Dialog, OpenDialogOptions, SaveDialogOptions } from 'electron';
import { AppError } from '../../core/errors';
import type { OperationRegistry } from '../../core/operations';
import type { DictionaryService } from '../../services/dictionary/dictionary-service';
import type { EventPublisher } from '../events';
import type { IpcRouter } from '../router';

export interface DictionaryHandlerDeps {
  dictionary: DictionaryService;
  operations: OperationRegistry;
  events: EventPublisher;
  dialog: Pick<Dialog, 'showOpenDialog' | 'showSaveDialog'>;
  window: () => BrowserWindow | null;
  /** Папка для первого сохранения словаря (Документы). */
  defaultOutputDir: string;
}

/** Файл словаря больше этого — не словарь. */
const MAX_FILE_BYTES = 64 * 1024 * 1024;
const FILTER = { name: 'ULTIMA', extensions: ['json'] };

/** Словарь игры: официальный (сборка из файлов игры) и термины пользователя. */
export function registerDictionaryHandlers(router: IpcRouter, deps: DictionaryHandlerDeps): void {
  const { dictionary } = deps;
  let lastDir = deps.defaultOutputDir;

  async function openDialog(options: OpenDialogOptions): Promise<string> {
    const window = deps.window();
    const result =
      window === null
        ? await deps.dialog.showOpenDialog(options)
        : await deps.dialog.showOpenDialog(window, options);
    const path = result.filePaths[0];
    if (result.canceled || path === undefined) throw new AppError('ABORTED', 'Dialog was closed');
    return path;
  }
  async function saveDialog(options: SaveDialogOptions): Promise<string> {
    const window = deps.window();
    const result =
      window === null
        ? await deps.dialog.showSaveDialog(options)
        : await deps.dialog.showSaveDialog(window, options);
    if (result.canceled || result.filePath === undefined || result.filePath === '') {
      throw new AppError('ABORTED', 'Dialog was closed');
    }
    return result.filePath;
  }

  router.handle('dictionary:status', ({ gameId, language }) => dictionary.status(gameId, language));
  router.handle('dictionary:build', async ({ gameId, language, opId }) => {
    const operation = deps.operations.begin(opId);
    try {
      return await dictionary.build(gameId, language, {
        signal: operation.signal,
        onProgress: (phase, done, total) =>
          deps.events.publish('op:progress', { opId, phase, done, total }),
      });
    } finally {
      operation.end();
    }
  });
  router.handle('dictionary:search', ({ gameId, language, query, limit }) =>
    dictionary.search(gameId, language, query, limit),
  );
  router.handle('dictionary:save', ({ gameId, language, term }) =>
    dictionary.save(gameId, language, term),
  );
  router.handle('dictionary:delete', async ({ gameId, language, id }) => {
    await dictionary.remove(gameId, language, id);
    return {};
  });
  router.handle('dictionary:match', ({ gameId, language, text }) =>
    dictionary.match(gameId, language, text),
  );
  router.handle('dictionary:export', async ({ gameId, language }) => {
    const file = await dictionary.exportFile(gameId, language);
    const fileName = `ULTIMA-dictionary-${gameId}-${language}.json`;
    const path = await saveDialog({
      title: fileName,
      defaultPath: join(lastDir, fileName),
      filters: [FILTER],
      properties: ['showOverwriteConfirmation', 'dontAddToRecent'],
    });
    lastDir = dirname(path);
    await writeFile(path, `${JSON.stringify(file, null, 1)}\n`, 'utf8');
    return { path, terms: file.terms.length, names: file.official?.names.length ?? 0 };
  });
  router.handle('dictionary:import', async ({ gameId, language }) => {
    const path = await openDialog({
      defaultPath: lastDir,
      properties: ['openFile', 'dontAddToRecent'],
      filters: [FILTER],
    });
    lastDir = dirname(path);
    const raw = await readFile(path);
    if (raw.byteLength > MAX_FILE_BYTES) {
      throw new AppError('VALIDATION', 'Dictionary file is too large', { reason: 'bad-file' });
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw.toString('utf8').replace(/^\uFEFF/, ''));
    } catch {
      throw new AppError('VALIDATION', 'Not a dictionary file', { reason: 'bad-file' });
    }
    const result = await dictionary.importFile(gameId, language, parsed);
    return {
      ...result,
      fileName: basename(path),
      status: await dictionary.status(gameId, language),
    };
  });
}
