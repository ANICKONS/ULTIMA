import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createMemoryLogger, createTempDir } from '../../../tests/helpers/temp';
import { createSecretStore, type Encryptor } from './secret-store';

/** «Шифрование» для теста: обратимое, но открытого текста в файле не оставляет. */
const reversing = (available = true): Encryptor => ({
  available: () => Promise.resolve(available),
  encrypt: (text) => Promise.resolve(Buffer.from([...text].reverse().join(''), 'utf8')),
  decrypt: (data) => Promise.resolve([...data.toString('utf8')].reverse().join('')),
});

describe('хранилище секретов', () => {
  let temp: Awaited<ReturnType<typeof createTempDir>>;
  beforeEach(async () => {
    temp = await createTempDir();
  });
  afterEach(() => temp.cleanup());

  it('ключ сохраняется зашифрованным, читается и удаляется; на диске — только 4 знака', async () => {
    const store = createSecretStore({
      userDataDir: temp.dir,
      encryptor: reversing(),
      log: createMemoryLogger(),
    });
    await store.set('cloud:openai', 'sk-proj-secret-1234');
    const file = await readFile(join(temp.dir, 'secrets.json'), 'utf8');
    expect(file).not.toContain('sk-proj-secret');
    expect(await store.describe('cloud:openai')).toEqual({ hint: '1234' });
    expect(await store.get('cloud:openai')).toBe('sk-proj-secret-1234');

    await store.set('cloud:openai', null);
    expect(await store.get('cloud:openai')).toBeNull();
    expect(await store.describe('cloud:openai')).toBeNull();
  });

  it('две записи подряд не теряют друг друга', async () => {
    const store = createSecretStore({
      userDataDir: temp.dir,
      encryptor: reversing(),
      log: createMemoryLogger(),
    });
    await Promise.all([store.set('a', 'value-aaaa'), store.set('b', 'value-bbbb')]);
    expect(await store.get('a')).toBe('value-aaaa');
    expect(await store.get('b')).toBe('value-bbbb');
  });

  it('без шифрования ключ не сохраняется', async () => {
    const store = createSecretStore({
      userDataDir: temp.dir,
      encryptor: reversing(false),
      log: createMemoryLogger(),
    });
    await expect(store.set('cloud:openai', 'sk-secret-value')).rejects.toMatchObject({
      code: 'NOT_SUPPORTED',
      details: { reason: 'no-encryption' },
    });
    expect(await store.get('cloud:openai')).toBeNull();
  });

  it('не расшифровывается (другая учётная запись) — ключа как будто нет', async () => {
    const writer = createSecretStore({
      userDataDir: temp.dir,
      encryptor: reversing(),
      log: createMemoryLogger(),
    });
    await writer.set('cloud:gemini', 'AIza-secret-value');
    const reader = createSecretStore({
      userDataDir: temp.dir,
      encryptor: { ...reversing(), decrypt: () => Promise.reject(new Error('DPAPI failed')) },
      log: createMemoryLogger(),
    });
    expect(await reader.get('cloud:gemini')).toBeNull();
  });
});
