import { describe, expect, it } from 'vitest';
import { normalizeCustomUrl } from '@shared/cloud';
import { DEFAULT_SETTINGS, SettingsSchema, upgradeSettings, type Settings } from '@shared/settings';
import { createMemoryLogger } from '../../../tests/helpers/temp';
import type { SecretStore } from '../secrets/secret-store';
import { createCloudService } from './cloud-service';

function memorySecrets(): SecretStore {
  const values = new Map<string, string>();
  return {
    available: () => Promise.resolve(true),
    describe: (name) => {
      const value = values.get(name);
      return Promise.resolve(value === undefined ? null : { hint: value.slice(-4) });
    },
    get: (name) => Promise.resolve(values.get(name) ?? null),
    set: (name, value) => {
      if (value === null) values.delete(name);
      else values.set(name, value);
      return Promise.resolve();
    },
  };
}

function setup(answer: (url: string, init: RequestInit) => Response, settings?: Settings) {
  const requests: { url: string; init: RequestInit }[] = [];
  const cloud = createCloudService({
    secrets: memorySecrets(),
    settings: { get: () => settings ?? DEFAULT_SETTINGS },
    fetch: (url, init) => {
      requests.push({ url, init });
      return Promise.resolve(answer(url, init));
    },
    log: createMemoryLogger(),
  });
  return { cloud, requests };
}

const list = (ids: string[]) =>
  new Response(JSON.stringify({ object: 'list', data: ids.map((id) => ({ id })) }), {
    status: 200,
  });

describe('облачные модели: ключи и модели', () => {
  it('ключ: есть или нет и 4 последних знака; сам ключ наружу не выходит', async () => {
    const { cloud } = setup(() => list([]));
    const saved = await cloud.setKey('openai', 'sk-proj-abcdef9876');
    expect(saved.encryption).toBe(true);
    expect(saved.providers.find((item) => item.id === 'openai')).toEqual({
      id: 'openai',
      hasKey: true,
      hint: '9876',
    });
    expect(JSON.stringify(saved)).not.toContain('abcdef');
    const removed = await cloud.setKey('openai', null);
    expect(removed.providers.find((item) => item.id === 'openai')?.hasKey).toBe(false);
  });

  it('список моделей: с ключом, без префикса models/, без моделей не для текста', async () => {
    const { cloud, requests } = setup(() =>
      list([
        'models/gemini-4-hydrogen',
        'models/gemini-embedding-2',
        'models/gemini-2.5-flash-image',
        'models/gemini-4-neon',
        'models/gemini-4-neon',
      ]),
    );
    await cloud.setKey('gemini', 'AIzaSy-test-key-0000');
    expect(await cloud.models('gemini')).toEqual(['gemini-4-hydrogen', 'gemini-4-neon']);
    expect(requests[0]?.url).toBe('https://generativelanguage.googleapis.com/v1beta/openai/models');
    expect((requests[0]?.init.headers as Record<string, string>).Authorization).toBe(
      'Bearer AIzaSy-test-key-0000',
    );
  });

  it('ключ не подошёл — FORBIDDEN (auth); нет ключа — VALIDATION (no-key)', async () => {
    const { cloud } = setup(() => new Response('{"error":{"message":"bad key"}}', { status: 401 }));
    await expect(cloud.models('openai')).rejects.toMatchObject({
      code: 'VALIDATION',
      details: { reason: 'no-key' },
    });
    await cloud.setKey('openai', 'sk-wrong-key-0000');
    await expect(cloud.models('openai')).rejects.toMatchObject({
      code: 'FORBIDDEN',
      details: { reason: 'auth' },
    });
  });

  it('свой сервис: адрес из настроек, ключ необязателен; без адреса — no-url', async () => {
    const settings = SettingsSchema.parse({
      translation: { cloud: { customUrl: 'http://127.0.0.1:11434/v1/' } },
    });
    const { cloud, requests } = setup(() => list(['gemma4:12b-it-qat']), settings);
    expect(await cloud.models('custom')).toEqual(['gemma4:12b-it-qat']);
    expect(requests[0]?.url).toBe('http://127.0.0.1:11434/v1/models');
    const engine = await cloud.engine('custom', 'gemma4:12b-it-qat');
    expect(engine.id).toBe('cloud');
    expect(engine.limits.concurrency).toBe(2);

    const empty = setup(() => list([]));
    await expect(empty.cloud.models('custom')).rejects.toMatchObject({
      code: 'VALIDATION',
      details: { reason: 'no-url' },
    });
  });

  it('ключ OpenRouter переходит в свой сервис с адресом OpenRouter, если там ключа нет', async () => {
    const settings = SettingsSchema.parse(
      upgradeSettings({ translation: { cloud: { provider: 'openrouter' } } }),
    );
    const secrets = memorySecrets();
    await secrets.set('cloud:openrouter', 'sk-or-v1-legacy-0042');
    const cloud = createCloudService({
      secrets,
      settings: { get: () => settings },
      fetch: () => Promise.resolve(list([])),
      log: createMemoryLogger(),
    });
    const status = await cloud.status();
    expect(status.providers.find((item) => item.id === 'custom')).toMatchObject({
      hasKey: true,
      hint: '0042',
    });
    expect(await secrets.get('cloud:openrouter')).toBeNull();
    expect(status.providers.map((item) => item.id)).toEqual([
      'openai',
      'gemini',
      'deepseek',
      'custom',
    ]);

    // Адрес другой — ключ остаётся где был.
    const other = memorySecrets();
    await other.set('cloud:openrouter', 'sk-or-v1-legacy-0042');
    await createCloudService({
      secrets: other,
      settings: { get: () => DEFAULT_SETTINGS },
      fetch: () => Promise.resolve(list([])),
      log: createMemoryLogger(),
    }).status();
    expect(await other.get('cloud:openrouter')).toBe('sk-or-v1-legacy-0042');
    expect(await other.get('cloud:custom')).toBeNull();
  });

  it('движок: нет модели — no-model, нет ключа — no-key', async () => {
    const { cloud } = setup(() => list([]));
    await expect(cloud.engine('deepseek', ' ')).rejects.toMatchObject({
      details: { reason: 'no-model' },
    });
    await expect(cloud.engine('deepseek', 'deepseek-flash')).rejects.toMatchObject({
      details: { reason: 'no-key' },
    });
  });

  it('адрес своего сервиса: пусто по умолчанию, http — только на этот компьютер', () => {
    expect(DEFAULT_SETTINGS.translation.cloud.customUrl).toBe('');
    expect(() =>
      SettingsSchema.parse({ translation: { cloud: { customUrl: 'http://192.168.1.5:1234/v1' } } }),
    ).toThrow();
    expect(
      SettingsSchema.parse({ translation: { cloud: { customUrl: 'https://llm.example.com/v1' } } })
        .translation.cloud.customUrl,
    ).toBe('https://llm.example.com/v1');
  });

  it('вставленный адрес: без хвоста /chat/completions и /models', () => {
    expect(normalizeCustomUrl(' https://api.example.com/v1/chat/completions ')).toBe(
      'https://api.example.com/v1',
    );
    expect(normalizeCustomUrl('https://api.example.com/v1/models/')).toBe(
      'https://api.example.com/v1',
    );
    expect(normalizeCustomUrl('https://api.example.com/openai/v1/')).toBe(
      'https://api.example.com/openai/v1',
    );
  });
});
