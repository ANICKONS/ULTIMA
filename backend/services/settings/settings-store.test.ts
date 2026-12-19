import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '@shared/settings';
import { createMemoryLogger, createTempDir } from '../../../tests/helpers/temp';
import { createSettingsStore, salvage } from './settings-store';

const log = createMemoryLogger();

describe('SettingsStore', () => {
  it('без файла отдаёт значения по умолчанию', async () => {
    const dir = await createTempDir();
    const store = await createSettingsStore({ userDataDir: dir.dir, log });
    expect(store.get()).toEqual(DEFAULT_SETTINGS);
    await dir.cleanup();
  });

  it('первый запуск берёт язык из окна установки (setup.json), остальное по умолчанию', async () => {
    const dir = await createTempDir();
    await writeFile(join(dir.dir, 'setup.json'), '{"language":"en"}\n');
    const store = await createSettingsStore({ userDataDir: dir.dir, log });
    expect(store.get().general.language).toBe('en');
    expect(store.get().appearance).toEqual(DEFAULT_SETTINGS.appearance);
    await dir.cleanup();
  });

  it('отметки «Первых шагов» прежнего обучения убираются, соглашение и уроки остаются', async () => {
    const dir = await createTempDir();
    await writeFile(
      join(dir.dir, 'settings.json'),
      JSON.stringify({
        onboarding: {
          eulaAcceptedVersion: 2,
          welcomeCompleted: true,
          tours: { editor: 1 },
          milestones: { 'bg3:pack': true },
        },
      }),
    );
    const store = await createSettingsStore({ userDataDir: dir.dir, log });
    expect(store.get().onboarding).toMatchObject({
      eulaAcceptedVersion: 2,
      welcomeCompleted: true,
      tours: { editor: 1 },
      offers: {},
    });
    expect('milestones' in store.get().onboarding).toBe(false);
    await dir.cleanup();
  });

  it('setup.json не меняет сохранённые настройки и не ломает запуск, если он плохой', async () => {
    const saved = await createTempDir();
    await writeFile(join(saved.dir, 'setup.json'), '{"language":"en"}');
    await writeFile(
      join(saved.dir, 'settings.json'),
      JSON.stringify({ general: { language: 'ru' } }),
    );
    const store = await createSettingsStore({ userDataDir: saved.dir, log });
    expect(store.get().general.language).toBe('ru');
    await saved.cleanup();

    const broken = await createTempDir();
    await writeFile(join(broken.dir, 'setup.json'), '{"language":"klingon"');
    const other = await createSettingsStore({ userDataDir: broken.dir, log });
    expect(other.get()).toEqual(DEFAULT_SETTINGS);
    await broken.cleanup();
  });

  it('патч сливается с текущими настройками, пишется на диск и уходит подписчикам', async () => {
    const dir = await createTempDir();
    const store = await createSettingsStore({ userDataDir: dir.dir, log });
    const seen: string[] = [];
    store.subscribe((settings) => seen.push(settings.appearance.theme));

    const next = await store.update({
      appearance: { theme: 'minimal' },
      games: { bg3: { gamePath: 'D:\\BG3' } },
    });
    expect(next.appearance.theme).toBe('minimal');
    expect(next.appearance.motion).toBe('full');
    expect(next.games.bg3.gamePath).toBe('D:\\BG3');
    expect(next.games.mysummercar.gamePath).toBeNull();
    expect(seen).toEqual(['minimal']);

    const onDisk = JSON.parse(
      await readFile(join(dir.dir, 'settings.json'), 'utf8'),
    ) as typeof next;
    expect(onDisk.appearance.theme).toBe('minimal');
    await dir.cleanup();
  });

  it('неверный патч отклоняется и не меняет настройки', async () => {
    const dir = await createTempDir();
    const store = await createSettingsStore({ userDataDir: dir.dir, log });
    await expect(store.update({ appearance: { theme: 'neon' } })).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    expect(store.get().appearance.theme).toBe(DEFAULT_SETTINGS.appearance.theme);
    await dir.cleanup();
  });

  it('повреждённый раздел заменяется значениями по умолчанию, годные остаются, копия файла сохраняется', async () => {
    const dir = await createTempDir();
    await writeFile(
      join(dir.dir, 'settings.json'),
      JSON.stringify({ general: { language: 'en' }, appearance: { theme: 'neon' } }),
    );
    const store = await createSettingsStore({ userDataDir: dir.dir, log });
    expect(store.get().general.language).toBe('en');
    expect(store.get().appearance.theme).toBe(DEFAULT_SETTINGS.appearance.theme);
    const files = await readdir(dir.dir);
    expect(files.some((name) => name.startsWith('settings.invalid-'))).toBe(true);
    await dir.cleanup();
  });

  it('настройки с OpenRouter: он становится своим сервисом, остальной раздел «Перевод» цел', async () => {
    const dir = await createTempDir();
    const legacy = (provider: string) => ({
      translation: {
        author: 'ANICKON',
        localModel: 'gemma4:12b',
        cloud: {
          provider,
          models: {
            openai: '',
            gemini: '',
            deepseek: '',
            openrouter: 'google/gemini-4-neon',
            custom: '',
          },
          customUrl: 'http://localhost:1234/v1',
        },
      },
    });
    await writeFile(join(dir.dir, 'settings.json'), JSON.stringify(legacy('openrouter')));
    const store = await createSettingsStore({ userDataDir: dir.dir, log });
    expect(store.get().translation).toMatchObject({
      author: 'ANICKON',
      localModel: 'gemma4:12b',
      cloud: {
        provider: 'custom',
        customUrl: 'https://openrouter.ai/api/v1',
        models: { custom: 'google/gemini-4-neon' },
      },
    });
    expect(store.get().translation.cloud.models).not.toHaveProperty('openrouter');
    expect((await readdir(dir.dir)).some((name) => name.startsWith('settings.invalid-'))).toBe(
      false,
    );

    await writeFile(join(dir.dir, 'settings.json'), JSON.stringify(legacy('openai')));
    const other = await createSettingsStore({ userDataDir: dir.dir, log });
    expect(other.get().translation.cloud).toMatchObject({
      provider: 'openai',
      customUrl: 'http://localhost:1234/v1',
      models: { custom: '' },
    });
    await dir.cleanup();
  });

  it('salvage не падает на мусоре', () => {
    expect(salvage(null)).toEqual(DEFAULT_SETTINGS);
    expect(salvage('text')).toEqual(DEFAULT_SETTINGS);
  });
});
