import { describe, expect, it } from 'vitest';
import { ProjectSchema } from '@shared/projects';
import { migrateV3, recordVersion, seededUuid } from './project-migration';

const NOW = new Date('2026-12-09T10:00:00.000Z');

const V3 = {
  schemaVersion: 3,
  id: 'a1b2c3d4-0000-4000-8000-000000000001',
  name: 'Homebrew Spells',
  author: 'Original Author',
  workspaceDirName: 'Homebrew',
  pakPath: 'D:\\Mods\\Homebrew.PAK',
  targetLanguage: 'uk',
  game: 'bg3',
  translations: {
    h1: 'Перевод',
    h2: '',
    h3: 42,
    name: 'Homebrew Spells UA',
    author: 'Перекладач',
    uuid: 'B0B0B0B0-1111-4222-8333-444455556666',
    description: 'Опис',
    _bookmarks: { h1: true, h2: false },
    _hidden: { h3: true },
    _techOverride: { h4: true, h5: 'text', h6: 'technical', h7: 'uncertain', h8: false, h9: 1 },
    _view: { filter: 'all' },
    _custom: [{ source: 'Start', translation: 'Старт' }, { source: '' }],
  },
  createdAt: 1_700_000_000_000,
  updatedAt: 1_700_000_500_000,
  lastModified: 1_700_000_500_000,
};

describe('миграция проекта 1.x → schema 4', () => {
  it('определяет версию записи', () => {
    expect(recordVersion(V3)).toBe('v3');
    expect(recordVersion({ schemaVersion: 4 })).toBe('v4');
    expect(recordVersion({ schemaVersion: 9 })).toBe('future');
    expect(recordVersion('мусор')).toBe('unknown');
  });

  it('раскладывает мету, переводы, пометки и свои строки по своим местам', () => {
    const project = migrateV3(V3, 'bg3', NOW, 'a1b2.json');
    expect(project).not.toBeNull();
    expect(ProjectSchema.safeParse(project).success).toBe(true);
    expect(project).toMatchObject({
      id: 'a1b2c3d4-0000-4000-8000-000000000001',
      gameId: 'bg3',
      revision: 1,
      source: {
        path: 'D:\\Mods\\Homebrew.PAK',
        format: 'pak',
        sha256: null,
        size: null,
        entry: null,
      },
      target: { language: 'uk' },
      meta: {
        name: 'Homebrew Spells UA',
        author: 'Перекладач',
        description: 'Опис',
        uuid: 'b0b0b0b0-1111-4222-8333-444455556666',
      },
      translations: { h1: 'Перевод', h2: '' },
      rows: { bookmarked: ['h1'], hidden: ['h3'], machine: [] },
      createdAt: '2023-11-14T22:13:20.000Z',
      updatedAt: '2023-11-14T22:21:40.000Z',
    });
    // Пометки 1.x — строки: 'technical' → true, 'text' и 'uncertain' (вернули в видимые) → false.
    expect(project?.rows.technical).toEqual({
      h4: true,
      h5: false,
      h6: true,
      h7: false,
      h8: false,
    });
    expect(project?.custom).toHaveLength(1);
    expect(project?.custom[0]).toMatchObject({ source: 'Start', target: 'Старт' });
  });

  it('без имени перевода — имя оригинала с суффиксом языка; неизвестный язык — ru', () => {
    const project = migrateV3(
      { ...V3, targetLanguage: 'xx', translations: { h1: 'a' } },
      'bg3',
      NOW,
      'file.json',
    );
    expect(project?.target.language).toBe('ru');
    expect(project?.meta.name).toBe('Homebrew Spells_RU');
  });

  it('id и UUID перевода, которых не было, одинаковы при каждом чтении', () => {
    const legacy = { ...V3, id: 'project-7', translations: { h1: 'a' } };
    const first = migrateV3(legacy, 'bg3', NOW, 'project-7.json');
    const second = migrateV3(legacy, 'bg3', NOW, 'project-7.json');
    expect(first?.id).toBe(second?.id);
    expect(first?.meta.uuid).toBe(second?.meta.uuid);
    expect(first?.id).not.toBe(first?.meta.uuid);
    expect(ProjectSchema.safeParse(first).success).toBe(true);
    expect(seededUuid('x')).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });

  it('запись без исходника отбрасывается, как в 1.x', () => {
    expect(migrateV3({ ...V3, pakPath: '' }, 'bg3', NOW, 'x.json')).toBeNull();
  });
});
