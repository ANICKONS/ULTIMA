import { afterEach, describe, expect, it, vi } from 'vitest';
import type { UpdateStatus } from '@shared/updates';
import { createMemoryLogger } from '../../../tests/helpers/temp';
import {
  CHECK_EVERY_MS,
  createUpdateService,
  FIRST_CHECK_DELAY_MS,
  releaseNotesText,
  type Updater,
} from './update-service';

function fakeUpdater(
  options: { available?: boolean; failCheck?: Error; failDownload?: Error } = {},
) {
  const calls = { check: 0, download: 0, install: 0 };
  const updater: Updater = {
    check: () => {
      calls.check += 1;
      if (options.failCheck !== undefined) return Promise.reject(options.failCheck);
      return Promise.resolve({
        available: options.available ?? true,
        info: { version: '2.0.1', releaseNotes: '<h2>Новое</h2><ul><li>Обновления</li></ul>' },
      });
    },
    download: (onProgress) => {
      calls.download += 1;
      if (options.failDownload !== undefined) return Promise.reject(options.failDownload);
      onProgress(50, 100);
      onProgress(100, 100);
      return Promise.resolve();
    },
    install: () => {
      calls.install += 1;
    },
  };
  return { updater, calls };
}

const service = (updater: Updater | null, auto = true) =>
  createUpdateService({ updater, current: '2.0.0', auto: () => auto, log: createMemoryLogger() });

afterEach(() => {
  vi.useRealTimers();
});

describe('обновления ULTIMA', () => {
  it('в разработке обновлений нет: ничего не проверяется и не ставится', async () => {
    const updates = service(null);
    expect(updates.status().state).toBe('unsupported');
    expect((await updates.check()).state).toBe('unsupported');
    expect(() => updates.install()).not.toThrow();
  });

  it('проверка → скачивание с прогрессом → установка только скачанного', async () => {
    const { updater, calls } = fakeUpdater();
    const updates = service(updater);
    const seen: UpdateStatus[] = [];
    updates.subscribe((status) => seen.push(status));

    updates.install(); // ещё нечего ставить
    expect(calls.install).toBe(0);

    const found = await updates.check();
    expect(found).toMatchObject({
      state: 'available',
      version: '2.0.1',
      notes: 'Новое\n• Обновления',
    });
    expect(found.checkedAt).not.toBeNull();

    expect((await updates.download()).state).toBe('ready');
    expect(seen.map((status) => status.state)).toEqual([
      'checking',
      'available',
      'downloading',
      'downloading',
      'downloading',
      'ready',
    ]);
    expect(seen.find((status) => status.progress?.done === 50)?.progress).toEqual({
      done: 50,
      total: 100,
    });

    // Скачанное не проверяется заново.
    expect((await updates.check()).state).toBe('ready');
    expect(calls.check).toBe(1);
    updates.install();
    expect(calls.install).toBe(1);
  });

  it('последняя версия и ошибки: нет связи — network, иное — failed; скачать можно снова', async () => {
    expect((await service(fakeUpdater({ available: false }).updater).check()).state).toBe('latest');

    const offline = await service(
      fakeUpdater({ failCheck: new Error('net::ERR_INTERNET_DISCONNECTED') }).updater,
    ).check();
    expect(offline).toMatchObject({ state: 'error', error: 'network' });

    const broken = service(
      fakeUpdater({ failDownload: new Error('sha512 checksum mismatch') }).updater,
    );
    await broken.check();
    expect(await broken.download()).toMatchObject({ state: 'available', error: 'failed' });
  });

  it('автообновление: первая проверка через секунды после запуска, потом раз в 6 часов; найденное скачивается само', async () => {
    expect(FIRST_CHECK_DELAY_MS).toBeLessThanOrEqual(10_000);
    vi.useFakeTimers();
    const { updater, calls } = fakeUpdater();
    const updates = service(updater);
    updates.start();
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS - 1000);
    expect(calls.check).toBe(0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toMatchObject({ check: 1, download: 1, install: 0 });
    expect(updates.status().state).toBe('ready');
    await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS);
    expect(calls.check).toBe(1); // скачано — больше не проверяем
    updates.dispose();
  });

  it('автообновление выключено — по расписанию ничего не происходит', async () => {
    vi.useFakeTimers();
    const { updater, calls } = fakeUpdater();
    const updates = service(updater, false);
    updates.start();
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS + CHECK_EVERY_MS);
    expect(calls.check).toBe(0);
    expect(updates.status().state).toBe('idle');
    updates.dispose();
  });

  it('текст выпуска: без разметки и сущностей, пустой — null', () => {
    expect(releaseNotesText('<p>Исправлено &amp; <b>улучшено</b></p><p>Ещё</p>')).toBe(
      'Исправлено & улучшено\nЕщё',
    );
    expect(
      releaseNotesText([
        { version: '2.0.1', note: 'Первое' },
        { version: '2.0.0', note: null },
      ]),
    ).toBe('Первое');
    expect(releaseNotesText('<p> </p>')).toBeNull();
    expect(releaseNotesText(null)).toBeNull();
  });
});
