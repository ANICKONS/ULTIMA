import { EventEmitter } from 'node:events';
import type { BrowserWindow } from 'electron';
import { describe, expect, it, vi } from 'vitest';
import type { Logger } from '../core/logger';
import { watchRendererCrashes } from './lifecycle';

function createFakeWindow() {
  const webContents = Object.assign(new EventEmitter(), { reload: vi.fn() });
  const window = { webContents, isDestroyed: () => false };
  return { window: window as unknown as BrowserWindow, webContents };
}

const silentLog: Logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const crash = { reason: 'crashed', exitCode: 1 };

describe('watchRendererCrashes', () => {
  it('перезагружает окно не больше трёх раз за минуту', () => {
    let time = 0;
    const { window, webContents } = createFakeWindow();
    watchRendererCrashes(window, silentLog, () => time);

    for (let index = 0; index < 5; index += 1) webContents.emit('render-process-gone', {}, crash);
    expect(webContents.reload).toHaveBeenCalledTimes(3);

    time = 61_000;
    webContents.emit('render-process-gone', {}, crash);
    expect(webContents.reload).toHaveBeenCalledTimes(4);
  });

  it('не перезагружает после штатного завершения', () => {
    const { window, webContents } = createFakeWindow();
    watchRendererCrashes(window, silentLog);

    webContents.emit('render-process-gone', {}, { reason: 'clean-exit', exitCode: 0 });
    expect(webContents.reload).not.toHaveBeenCalled();
  });
});
