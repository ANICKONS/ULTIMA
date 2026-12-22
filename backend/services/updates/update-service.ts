// Обновления (этап 8). Порядок:
// - автообновление включено — проверка через несколько секунд после запуска (окно уже открыто,
//   вход проверен; в 2.0 — через минуту, и обновление казалось ненайденным) и раз в 6 часов; новая версия
//   скачивается в фоне, установка — только по кнопке «Перезапустить и обновить» (установщик
//   ставит ULTIMA для всех пользователей и спрашивает права администратора: такое окно не
//   должно появляться само при выходе);
// - выключено — только по кнопкам в настройках «Обновления»;
// - в разработке обновлений нет (`unsupported`).
// Сам механизм — electron-updater (electron-updater.ts): адрес выпусков из сборки, SHA-512
// скачанного установщика из `latest.yml` того же выпуска.
import type { UpdateStatus } from '@shared/updates';
import type { Logger } from '../../core/log-types';

export const FIRST_CHECK_DELAY_MS = 5_000;
export const CHECK_EVERY_MS = 6 * 60 * 60_000;
const NOTES_LIMIT = 8000;

export interface UpdateInfo {
  version: string;
  releaseNotes?: string | readonly { version: string; note: string | null }[] | null;
}

/** То, что сервису нужно от electron-updater. */
export interface Updater {
  /** Есть ли версия новее установленной. */
  check(): Promise<{ available: boolean; info: UpdateInfo }>;
  /** Скачать найденную версию; прогресс — в байтах. */
  download(onProgress: (done: number, total: number) => void): Promise<void>;
  /** Закрыть ULTIMA и запустить установщик; после установки ULTIMA откроется сама. */
  install(): void;
}

export interface UpdateService {
  status(): UpdateStatus;
  /** Проверить сейчас (кнопка «Проверить»). */
  check(): Promise<UpdateStatus>;
  download(): Promise<UpdateStatus>;
  /** Установить скачанное обновление: ULTIMA закроется. */
  install(): void;
  /** Автопроверка по расписанию; сразу — если автообновление только что включили. */
  start(): void;
  checkInBackground(): Promise<void>;
  subscribe(listener: (status: UpdateStatus) => void): () => void;
  dispose(): void;
}

/** Текст выпуска GitHub (HTML) → простой текст: окно показывает его без разметки. */
export function releaseNotesText(notes: UpdateInfo['releaseNotes']): string | null {
  const raw =
    typeof notes === 'string'
      ? notes
      : Array.isArray(notes)
        ? notes.map((item) => item.note ?? '').join('\n\n')
        : '';
  const text = raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<\/(p|div|li|ul|ol|pre|blockquote|h[1-6])>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text === '' ? null : text.slice(0, NOTES_LIMIT);
}

const NETWORK = /net::|ENOTFOUND|ECONNRE|ETIMEDOUT|EAI_AGAIN|socket hang up|network/i;
const errorKind = (error: unknown): 'network' | 'failed' =>
  NETWORK.test(error instanceof Error ? error.message : String(error)) ? 'network' : 'failed';

export function createUpdateService(options: {
  /** `null` — обновлений нет (разработка). */
  updater: Updater | null;
  current: string;
  /** Включено ли автообновление (настройки). */
  auto: () => boolean;
  log: Logger;
  now?: () => number;
}): UpdateService {
  const { updater, log } = options;
  const now = options.now ?? Date.now;
  let state: UpdateStatus = {
    state: updater === null ? 'unsupported' : 'idle',
    current: options.current,
    version: null,
    notes: null,
    progress: null,
    checkedAt: null,
    error: null,
  };
  let checking: Promise<UpdateStatus> | null = null;
  let downloading: Promise<UpdateStatus> | null = null;
  const timers: ReturnType<typeof setTimeout>[] = [];
  const listeners = new Set<(status: UpdateStatus) => void>();

  const set = (patch: Partial<UpdateStatus>): UpdateStatus => {
    state = { ...state, ...patch };
    for (const listener of listeners) listener(state);
    return state;
  };

  function check(): Promise<UpdateStatus> {
    if (updater === null) return Promise.resolve(state);
    // Скачивается или уже скачано — проверять нечего.
    if (state.state === 'downloading' || state.state === 'ready') return Promise.resolve(state);
    checking ??= (async () => {
      set({ state: 'checking', error: null });
      try {
        const result = await updater.check();
        const checkedAt = new Date(now()).toISOString();
        if (!result.available) {
          log.info('updates: latest', { current: options.current });
          return set({ state: 'latest', version: null, notes: null, checkedAt });
        }
        log.info('updates: available', { version: result.info.version });
        return set({
          state: 'available',
          version: result.info.version.slice(0, 64),
          notes: releaseNotesText(result.info.releaseNotes),
          checkedAt,
        });
      } catch (error) {
        log.warn('updates: check failed', {
          message: error instanceof Error ? error.message : String(error),
        });
        return set({ state: 'error', error: errorKind(error) });
      }
    })().finally(() => {
      checking = null;
    });
    return checking;
  }

  function download(): Promise<UpdateStatus> {
    if (updater === null || state.state !== 'available') return Promise.resolve(state);
    downloading ??= (async () => {
      set({ state: 'downloading', progress: { done: 0, total: 0 }, error: null });
      try {
        await updater.download((done, total) => {
          if (state.state === 'downloading') set({ progress: { done, total } });
        });
        log.info('updates: downloaded', { version: state.version });
        return set({ state: 'ready', progress: null });
      } catch (error) {
        log.warn('updates: download failed', {
          message: error instanceof Error ? error.message : String(error),
        });
        // Версия известна — можно скачать ещё раз.
        return set({ state: 'available', progress: null, error: errorKind(error) });
      }
    })().finally(() => {
      downloading = null;
    });
    return downloading;
  }

  async function checkInBackground(): Promise<void> {
    if (updater === null || !options.auto()) return;
    const result = await check();
    if (result.state === 'available' && options.auto()) await download();
  }

  return {
    status: () => state,
    check,
    download,
    install() {
      if (updater === null || state.state !== 'ready') return;
      log.info('updates: installing', { version: state.version });
      updater.install();
    },
    start() {
      if (updater === null) return;
      timers.push(setTimeout(() => void checkInBackground(), FIRST_CHECK_DELAY_MS));
      timers.push(setInterval(() => void checkInBackground(), CHECK_EVERY_MS));
      for (const timer of timers) timer.unref();
    },
    checkInBackground,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose() {
      for (const timer of timers) clearTimeout(timer);
      timers.length = 0;
      listeners.clear();
    },
  };
}
