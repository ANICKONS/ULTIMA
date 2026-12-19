import { describe, expect, it } from 'vitest';
import { formatBytes, pluralRu, relativeTime } from './format';

describe('format', () => {
  it('склоняет русские числительные', () => {
    const forms = ['проект', 'проекта', 'проектов'] as const;
    expect(pluralRu(1, forms)).toBe('проект');
    expect(pluralRu(3, forms)).toBe('проекта');
    expect(pluralRu(11, forms)).toBe('проектов');
    expect(pluralRu(21, forms)).toBe('проект');
    expect(pluralRu(112, forms)).toBe('проектов');
  });

  it('размеры в байтах', () => {
    expect(formatBytes(512, 'en')).toBe('512 B');
    expect(formatBytes(5_792_327, 'en')).toBe('5.5 MB');
    expect(formatBytes(68_670_291, 'en')).toBe('65 MB');
  });

  it('относительное время', () => {
    const now = Date.parse('2026-12-08T12:00:00Z');
    expect(relativeTime('2026-12-08T11:55:00Z', 'en', now)).toBe('5 minutes ago');
    expect(relativeTime('2026-12-07T12:00:00Z', 'en', now)).toBe('yesterday');
  });
});
