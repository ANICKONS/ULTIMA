import { describe, expect, it } from 'vitest';
import { AppError, fromErrorPayload, isAbortLike, toErrorPayload } from './errors';

describe('toErrorPayload', () => {
  it('AppError → код, сообщение и детали', () => {
    expect(
      toErrorPayload(
        new AppError('TOOL_MISSING', 'Tool is not installed', { toolId: 'bg3-divine' }),
      ),
    ).toEqual({
      code: 'TOOL_MISSING',
      message: 'Tool is not installed',
      details: { toolId: 'bg3-divine' },
    });
  });

  it('прочие ошибки → INTERNAL без внутренностей, с номером записи лога', () => {
    expect(toErrorPayload(new Error('C:\\Users\\name\\secret'), 'ab12')).toEqual({
      code: 'INTERNAL',
      message: 'Unexpected error',
      logId: 'ab12',
    });
  });

  it('DOMException AbortError → ABORTED', () => {
    const abort = new DOMException('aborted', 'AbortError');
    expect(isAbortLike(abort)).toBe(true);
    expect(toErrorPayload(abort).code).toBe('ABORTED');
  });

  it('payload → AppError и обратно без потерь', () => {
    const payload = {
      code: 'INTEGRITY' as const,
      message: 'Checksum mismatch',
      details: { expected: 'a' },
    };
    expect(toErrorPayload(fromErrorPayload(payload))).toEqual(payload);
  });
});
