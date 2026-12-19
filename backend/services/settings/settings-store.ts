// Настройки приложения в `<userData>/settings.json`.
// Одна схема (shared/settings.ts), запись атомарная и по очереди. Повреждённый раздел не
// сбрасывает остальные: годные разделы сохраняются, вместо плохих берутся значения по умолчанию.
import { copyFile, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import {
  DEFAULT_SETTINGS,
  mergeSettings,
  SettingsSchema,
  UI_LANGUAGES,
  upgradeSettings,
  type Settings,
} from '@shared/settings';
import { readJsonRaw, writeJsonAtomic } from '../../core/atomic';
import { AppError } from '../../core/errors';
import type { Logger } from '../../core/log-types';

export interface SettingsStore {
  get(): Settings;
  update(patch: Record<string, unknown>): Promise<Settings>;
  subscribe(listener: (settings: Settings) => void): () => void;
}

export interface SettingsStoreOptions {
  userDataDir: string;
  log: Logger;
  now?: () => Date;
}

const FILE_NAME = 'settings.json';

export async function createSettingsStore(options: SettingsStoreOptions): Promise<SettingsStore> {
  const file = join(options.userDataDir, FILE_NAME);
  const now = options.now ?? (() => new Date());
  const listeners = new Set<(settings: Settings) => void>();
  let current = await load(file, options.log, now);
  let queue: Promise<unknown> = Promise.resolve();

  return {
    get: () => current,
    update(patch) {
      const task = queue.then(async () => {
        const parsed = SettingsSchema.safeParse(mergeSettings(current, patch));
        if (!parsed.success) {
          throw new AppError('VALIDATION', 'Invalid settings patch', {
            issues: parsed.error.issues.slice(0, 5).map((issue) => issue.path.join('.')),
          });
        }
        await writeJsonAtomic(file, parsed.data);
        current = parsed.data;
        for (const listener of listeners) listener(current);
        return current;
      });
      queue = task.catch(() => undefined);
      return task;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** Что человек выбрал в окне установки (setup/, Hints.WriteLanguage): язык интерфейса. */
const SETUP_HINT = 'setup.json';
const SetupHintSchema = z.object({ language: z.enum(UI_LANGUAGES) });

/**
 * Первый запуск: settings.json ещё нет. Язык — тот, что выбрали в окне установки, остальное —
 * по умолчанию. Когда настройки сохранятся, setup.json больше не читается.
 */
async function firstRunSettings(dir: string): Promise<Settings> {
  try {
    const hint = SetupHintSchema.safeParse(
      JSON.parse(await readFile(join(dir, SETUP_HINT), 'utf8')),
    );
    if (hint.success) {
      return {
        ...DEFAULT_SETTINGS,
        general: { ...DEFAULT_SETTINGS.general, language: hint.data.language },
      };
    }
  } catch {
    // Нет файла или он не JSON: обычные значения по умолчанию.
  }
  return DEFAULT_SETTINGS;
}

async function load(file: string, log: Logger, now: () => Date): Promise<Settings> {
  const raw = await readJsonRaw(file, now);
  if (raw.status === 'missing') return firstRunSettings(dirname(file));
  if (raw.status === 'corrupt') {
    log.warn('settings.json is not valid JSON, defaults are used', raw.quarantinedTo);
    return DEFAULT_SETTINGS;
  }
  const value = upgradeSettings(raw.value);
  const parsed = SettingsSchema.safeParse(value);
  if (parsed.success) return parsed.data;

  // Сохраняем копию как есть и спасаем годные разделы.
  const stamp = now().toISOString().replace(/[:.]/g, '-');
  await copyFile(file, join(file, '..', `settings.invalid-${stamp}.json`)).catch(() => undefined);
  log.warn(
    'settings.json does not match the schema, salvaging sections',
    parsed.error.issues.slice(0, 5),
  );
  return salvage(value);
}

/** Раздел за разделом: каждый годный раздел остаётся, плохой заменяется значениями по умолчанию. */
export function salvage(value: unknown): Settings {
  if (typeof value !== 'object' || value === null) return DEFAULT_SETTINGS;
  const source = value as Record<string, unknown>;
  const result: Record<string, unknown> = {};
  for (const section of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
    if (section === 'schemaVersion') continue;
    const candidate = { [section]: source[section] };
    if (SettingsSchema.safeParse(candidate).success) result[section] = source[section];
  }
  return SettingsSchema.parse(result);
}
