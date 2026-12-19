import type { IpcMainInvokeEvent } from 'electron';
import { describe, expect, it, vi } from 'vitest';
import { createMemoryLogger } from '../../tests/helpers/temp';
import { isAllowedExternalUrl } from '../app/external-links';
import { createEventPublisher } from './events';
import { createSenderGuard } from './guards';

function event(
  url: string | null,
  options: { senderId?: number; subframe?: boolean } = {},
): IpcMainInvokeEvent {
  return {
    sender: { id: options.senderId ?? 7 },
    senderFrame: url === null ? null : { url, parent: options.subframe === true ? {} : null },
  } as unknown as IpcMainInvokeEvent;
}

describe('createSenderGuard', () => {
  const guard = createSenderGuard({ appOrigin: 'app://ultima', isAppWindow: (id) => id === 7 });

  it('пропускает главный фрейм окна приложения', () => {
    expect(guard(event('app://ultima/index.html'))).toBe(true);
  });

  it.each([
    ['чужая страница', event('https://evil.example/')],
    ['file://', event('file:///C:/page.html')],
    ['iframe', event('app://ultima/index.html', { subframe: true })],
    ['чужое окно', event('app://ultima/index.html', { senderId: 8 })],
    ['фрейм уничтожен', event(null)],
  ])('отклоняет: %s', (_name, input) => {
    expect(guard(input)).toBe(false);
  });
});

describe('createEventPublisher', () => {
  it('рассылает событие живым окнам', () => {
    const alive = { send: vi.fn(), isDestroyed: () => false };
    const destroyed = { send: vi.fn(), isDestroyed: () => true };
    const publisher = createEventPublisher({
      targets: () => [alive, destroyed],
      log: createMemoryLogger(),
      validate: true,
    });

    const payload = {
      opId: 'b3f1c3a2-5e1d-4c55-9c1e-2f0c1e6f6a11',
      phase: 'download',
      done: 1,
      total: 2,
    };
    publisher.publish('op:progress', payload);

    expect(alive.send).toHaveBeenCalledWith('op:progress', payload);
    expect(destroyed.send).not.toHaveBeenCalled();
  });

  it('не отправляет данные не по схеме', () => {
    const target = { send: vi.fn(), isDestroyed: () => false };
    const log = createMemoryLogger();
    const publisher = createEventPublisher({ targets: () => [target], log, validate: true });

    publisher.publish('op:progress', { opId: 'nope', phase: 'x', done: -1, total: 0 });
    expect(target.send).not.toHaveBeenCalled();
    expect(log.lines.some((line) => line.includes('Invalid event payload'))).toBe(true);
  });
});

describe('isAllowedExternalUrl', () => {
  it.each([
    'https://github.com/ANICKONS/ULTIMA',
    'https://discord.gg/nxFghu8pWp',
    'https://www.nexusmods.com/baldursgate3',
  ])('разрешает %s', (url) => {
    expect(isAllowedExternalUrl(url)).toBe(true);
  });

  it.each([
    'http://github.com/',
    'file:///C:/Windows/System32/calc.exe',
    'javascript:alert(1)',
    'https://evil.example/',
    'https://github.com.evil.example/',
    'https://user:pass@github.com/',
    'https://github.com:8443/',
    'ms-settings:display',
    'not a url',
  ])('отклоняет %s', (url) => {
    expect(isAllowedExternalUrl(url)).toBe(false);
  });
});
