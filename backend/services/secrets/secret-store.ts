// Секреты приложения (ключи облачных моделей): `<userData>/secrets.json`, каждое значение
// зашифровано системным хранилищем ключей (Electron safeStorage: на Windows — DPAPI, ключ
// привязан к учётной записи пользователя). Открытым текстом в файл не попадает ничего, кроме
// последних 4 знаков — подсказки, какой ключ сохранён. Нет шифрования — секрет не сохраняется.
import { join } from 'node:path';
import { z } from 'zod';
import { readJsonFile, writeJsonAtomic } from '../../core/atomic';
import { AppError } from '../../core/errors';
import type { Logger } from '../../core/log-types';

/** Шифрование ОС; в Electron — асинхронные методы safeStorage. */
export interface Encryptor {
  available(): Promise<boolean>;
  encrypt(text: string): Promise<Buffer>;
  decrypt(data: Buffer): Promise<string>;
}

const SecretsFileSchema = z.strictObject({
  version: z.literal(1),
  secrets: z.record(
    z.string(),
    z.strictObject({
      /** Зашифрованное значение, base64. */
      data: z.string(),
      hint: z.string().max(4),
    }),
  ),
});
type SecretsFile = z.infer<typeof SecretsFileSchema>;

export interface SecretStore {
  /** Шифрование доступно: можно сохранять секреты. */
  available(): Promise<boolean>;
  /** Есть ли секрет и последние 4 знака. */
  describe(name: string): Promise<{ hint: string } | null>;
  get(name: string): Promise<string | null>;
  /** `null` — удалить. */
  set(name: string, value: string | null): Promise<void>;
}

export function createSecretStore(options: {
  userDataDir: string;
  encryptor: Encryptor;
  log: Logger;
}): SecretStore {
  const file = join(options.userDataDir, 'secrets.json');
  // Правки по очереди: две записи подряд не теряют друг друга.
  let queue: Promise<unknown> = Promise.resolve();

  async function read(): Promise<SecretsFile> {
    const result = await readJsonFile(file, SecretsFileSchema);
    if (result.status === 'ok') return result.value;
    if (result.status !== 'missing') {
      options.log.warn('secrets: file is unreadable, starting empty', { status: result.status });
    }
    return { version: 1, secrets: {} };
  }

  return {
    available: () => options.encryptor.available().catch(() => false),

    async describe(name) {
      const entry = (await read()).secrets[name];
      return entry === undefined ? null : { hint: entry.hint };
    },

    async get(name) {
      const entry = (await read()).secrets[name];
      if (entry === undefined) return null;
      try {
        return await options.encryptor.decrypt(Buffer.from(entry.data, 'base64'));
      } catch (error) {
        // Другая учётная запись Windows или сброшенное хранилище ключей: ключ надо ввести заново.
        options.log.warn('secrets: cannot decrypt', { name, error: String(error) });
        return null;
      }
    },

    set(name, value) {
      const task = queue.then(async () => {
        const current = await read();
        if (value === null) {
          delete current.secrets[name];
        } else {
          if (!(await options.encryptor.available().catch(() => false))) {
            throw new AppError('NOT_SUPPORTED', 'Secure storage is not available', {
              reason: 'no-encryption',
            });
          }
          const data = (await options.encryptor.encrypt(value)).toString('base64');
          current.secrets[name] = { data, hint: value.slice(-4) };
        }
        await writeJsonAtomic(file, current);
      });
      queue = task.catch(() => undefined);
      return task;
    },
  };
}
