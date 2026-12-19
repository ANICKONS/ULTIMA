import { describe, expect, it } from 'vitest';
import { CHANNEL_NAME_PATTERN, COMMAND_CHANNELS, EVENT_CHANNELS } from './channels';
import { commands, events } from './contract';

describe('IPC-контракт', () => {
  it('список каналов preload совпадает с контрактом', () => {
    expect([...COMMAND_CHANNELS].sort()).toEqual(Object.keys(commands).sort());
    expect([...EVENT_CHANNELS].sort()).toEqual(Object.keys(events).sort());
  });

  it('имена каналов — домен:действие', () => {
    for (const channel of [...COMMAND_CHANNELS, ...EVENT_CHANNELS]) {
      expect(channel).toMatch(CHANNEL_NAME_PATTERN);
    }
  });

  it('у каждого вызова есть схема входа и выхода, вход отклоняет лишние поля', () => {
    for (const [channel, spec] of Object.entries(commands)) {
      expect(spec.input, channel).toBeDefined();
      expect(spec.output, channel).toBeDefined();
      expect(spec.input.safeParse({ __proto_injection__: 1 }).success, channel).toBe(false);
    }
  });

  it('op:cancel принимает только UUID', () => {
    expect(commands['op:cancel'].input.safeParse({ opId: '../../x' }).success).toBe(false);
    expect(
      commands['op:cancel'].input.safeParse({ opId: 'b3f1c3a2-5e1d-4c55-9c1e-2f0c1e6f6a11' })
        .success,
    ).toBe(true);
  });

  it('gameId — только известные игры', () => {
    const input = commands['integration:status'].input;
    expect(input.safeParse({ gameId: 'bg3' }).success).toBe(true);
    expect(input.safeParse({ gameId: '../bg3' }).success).toBe(false);
  });

  it('id инструмента не может быть путём', () => {
    const input = commands['tools:remove'].input;
    expect(input.safeParse({ gameId: 'bg3', toolId: 'divine' }).success).toBe(true);
    expect(input.safeParse({ gameId: 'bg3', toolId: '..\\divine' }).success).toBe(false);
  });

  it('log:write ограничивает уровень и длину', () => {
    const input = commands['log:write'].input;
    expect(input.safeParse({ level: 'error', message: 'x' }).success).toBe(true);
    expect(input.safeParse({ level: 'debug', message: 'x' }).success).toBe(false);
    expect(input.safeParse({ level: 'error', message: 'x'.repeat(2001) }).success).toBe(false);
  });
});
