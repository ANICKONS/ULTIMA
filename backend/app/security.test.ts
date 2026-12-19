import { EventEmitter } from 'node:events';
import type { WebContents } from 'electron';
import { describe, expect, it, vi } from 'vitest';
import type { Logger } from '../core/logger';
import { hardenWebContents } from './security';

type OpenHandler = (details: { url: string }) => { action: string };

function createFakeContents() {
  const emitter = new EventEmitter();
  let openHandler: OpenHandler | null = null;
  const contents = Object.assign(emitter, {
    setWindowOpenHandler(handler: OpenHandler) {
      openHandler = handler;
    },
  });
  return {
    contents: contents as unknown as WebContents,
    emitter,
    open: (url: string) => {
      if (openHandler === null) throw new Error('window open handler is not installed');
      return openHandler({ url });
    },
  };
}

const silentLog: Logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };

function navigate(emitter: EventEmitter, event: string, url: string) {
  const details = { url, preventDefault: vi.fn() };
  emitter.emit(event, details);
  return details.preventDefault;
}

describe('hardenWebContents', () => {
  const options = { appOrigin: 'app://ultima', log: silentLog };

  it.each(['will-navigate', 'will-frame-navigate', 'will-redirect'])(
    '%s: блокирует внешний адрес и пропускает свой',
    (event) => {
      const { contents, emitter } = createFakeContents();
      hardenWebContents(contents, options);

      expect(navigate(emitter, event, 'https://example.com/')).toHaveBeenCalledOnce();
      expect(navigate(emitter, event, 'file:///C:/secret.txt')).toHaveBeenCalledOnce();
      expect(navigate(emitter, event, 'app://ultima/index.html')).not.toHaveBeenCalled();
    },
  );

  it('запрещает window.open для любых адресов', () => {
    const { contents, open } = createFakeContents();
    hardenWebContents(contents, options);

    expect(open('https://example.com/')).toEqual({ action: 'deny' });
    expect(open('app://ultima/index.html')).toEqual({ action: 'deny' });
  });

  it('запрещает <webview>', () => {
    const { contents, emitter } = createFakeContents();
    hardenWebContents(contents, options);

    const event = { preventDefault: vi.fn() };
    emitter.emit('will-attach-webview', event);
    expect(event.preventDefault).toHaveBeenCalledOnce();
  });
});
