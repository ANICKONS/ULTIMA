import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  activityFraction,
  activityStore,
  DONE_MS,
  LEAVE_MS,
  progressActivity,
  showActivityView,
  subjectVisible,
  withActivity,
  type Activity,
} from './activity-store';

const item = (id: string) => activityStore.get().find((entry) => entry.id === id);

describe('панельки скачиваний и установок', () => {
  const releases: (() => void)[] = [];
  beforeEach(() => {
    vi.useFakeTimers();
    activityStore.set([]);
  });
  afterEach(() => {
    for (const release of releases.splice(0)) release();
    vi.useRealTimers();
  });

  it('ход не на экране: прогресс, «Готово», затем уход', async () => {
    let finish = () => {};
    const task = withActivity(
      'op-1',
      { kind: 'model', modelId: 'hy-mt3-7b' },
      () => new Promise<string>((resolve) => (finish = () => resolve('ok'))),
    );
    expect(item('op-1')).toMatchObject({ state: 'running', phase: null, closing: false });
    progressActivity('op-1', 'download', 512, 2048);
    expect(activityFraction(item('op-1') as Activity)).toBe(0.25);

    finish();
    await expect(task).resolves.toBe('ok');
    expect(item('op-1')).toMatchObject({ state: 'done', closing: false });
    expect(activityFraction(item('op-1') as Activity)).toBe(1);
    vi.advanceTimersByTime(DONE_MS);
    expect(item('op-1')?.closing).toBe(true);
    vi.advanceTimersByTime(LEAVE_MS);
    expect(item('op-1')).toBeUndefined();
  });

  it('кончилась на глазах или с ошибкой — уходит сразу, без «Готово»', async () => {
    releases.push(showActivityView({ kind: 'ollama' }));
    await withActivity('op-2', { kind: 'ollama' }, () => Promise.resolve());
    expect(item('op-2')).toMatchObject({ state: 'running', closing: true });

    await expect(
      withActivity('op-3', { kind: 'model', modelId: 'x' }, () => Promise.reject(new Error('net'))),
    ).rejects.toThrow('net');
    expect(item('op-3')).toMatchObject({ state: 'running', closing: true });
    vi.advanceTimersByTime(LEAVE_MS);
    expect(activityStore.get()).toEqual([]);
  });

  it('ход виден, пока на экране хоть одна его строка: панель и карточка подготовки', () => {
    const divine = { kind: 'tool', gameId: 'bg3', toolId: 'divine' } as const;
    expect(subjectVisible(divine)).toBe(false);
    const panel = showActivityView(divine);
    const card = showActivityView(divine);
    panel();
    expect(subjectVisible(divine)).toBe(true);
    // Другая игра и другой инструмент — свои строки.
    expect(subjectVisible({ kind: 'tool', gameId: 'mysummercar', toolId: 'divine' })).toBe(false);
    expect(subjectVisible({ kind: 'tool', gameId: 'bg3', toolId: 'dotnet8' })).toBe(false);
    card();
    expect(subjectVisible(divine)).toBe(false);
  });

  it('полоса: доля — только у скачивания и распаковки', () => {
    const at = (phase: string | null, done: number, total: number): Activity => ({
      id: 'x',
      subject: { kind: 'ollama' },
      phase,
      done,
      total,
      state: 'running',
      closing: false,
    });
    expect(activityFraction(at('extract', 3, 4))).toBe(0.75);
    expect(activityFraction(at('download', 0, 0))).toBeNull();
    expect(activityFraction(at('verify', 0, 0))).toBeNull();
    expect(activityFraction(at('finalize', 0, 1))).toBeNull();
    expect(activityFraction(at(null, 0, 0))).toBeNull();
  });
});
