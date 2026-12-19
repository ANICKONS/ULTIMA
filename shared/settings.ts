// Настройки приложения: одна схема, значения по умолчанию в одном месте.
// Backend хранит их в `<userData>/settings.json`, frontend получает целиком и меняет патчем.
import { z } from 'zod';
import { CloudProviderIdSchema, isAllowedCustomUrl } from './cloud';
import { GameIdSchema } from './games';

const CloudModelName = z.string().trim().max(200).default('');

export const THEMES = ['minimal', 'glass'] as const;
export const MOTION_LEVELS = ['full', 'reduced'] as const;
export const UI_LANGUAGES = ['ru', 'en'] as const;

export type Theme = (typeof THEMES)[number];
export type MotionLevel = (typeof MOTION_LEVELS)[number];
export type UiLanguage = (typeof UI_LANGUAGES)[number];

/**
 * Версия текста соглашения. Новая версия текста = повторное принятие.
 * 1 — текст 1.x (только Baldur's Gate 3); 2 — ULTIMA 2.0, несколько игр.
 */
export const EULA_VERSION = 2;

const GameSettingsSchema = z.strictObject({
  gamePath: z.string().nullable().default(null),
  gamePathSource: z.enum(['auto', 'manual']).nullable().default(null),
  /** Перевод сборок: папка экземпляра Mod Organizer 2 (BG3). */
  modpackSource: z.string().nullable().default(null),
});

export const SettingsSchema = z.strictObject({
  schemaVersion: z.literal(1).default(1),
  general: z
    .strictObject({
      language: z.enum(UI_LANGUAGES).default('ru'),
    })
    .prefault({}),
  appearance: z
    .strictObject({
      theme: z.enum(THEMES).default('glass'),
      /** «Жидкое стекло»: размытый арт открытой игры и её цвета за панелями. По умолчанию — графит. */
      sceneArt: z.boolean().default(false),
      motion: z.enum(MOTION_LEVELS).default('full'),
    })
    .prefault({}),
  onboarding: z
    .strictObject({
      eulaAcceptedVersion: z.number().int().nonnegative().nullable().default(null),
      welcomeCompleted: z.boolean().default(false),
      lastGameId: GameIdSchema.nullable().default(null),
      /**
       * Пройденные уроки: id → версия урока. Меньше нынешней версии урока — урок снова
       * непройденный. Пройти заново можно любой урок, отметка от этого не пропадает.
       */
      tours: z.record(z.string().max(40), z.number().int().nonnegative()).default({}),
      /** Уроки, от предложения которых отказались («Не сейчас»): id → версия урока. */
      offers: z.record(z.string().max(40), z.number().int().nonnegative()).default({}),
      /** Искра предлагает урок, когда человек впервые на экране. */
      tourOffers: z.boolean().default(true),
      /**
       * Искра уже показала, где её найти (улетела в значок и выглянула оттуда). Дальше отказ от
       * помощи — без полёта: значок в заголовке коротко вспыхивает.
       */
      homeShown: z.boolean().default(false),
      /** Пояснение над фильтром «Авто-перевод» закрыли крестиком: больше не показывать. */
      draftsNoteHidden: z.boolean().default(false),
      /**
       * Версия ULTIMA при прошлом запуске: маячки новых функций видит тот, кто обновился с более
       * старой. `null` — первый запуск, маячков нет (новичку — экскурсии).
       */
      lastVersion: z.string().max(40).nullable().default(null),
      /** Маячки, которые уже посмотрели: id → `true`. */
      beacons: z.record(z.string().max(40), z.boolean()).default({}),
    })
    .prefault({}),
  games: z
    .strictObject({
      bg3: GameSettingsSchema.prefault({}),
      mysummercar: GameSettingsSchema.prefault({}),
    })
    .prefault({}),
  updates: z
    .strictObject({
      auto: z.boolean().default(true),
    })
    .prefault({}),
  translation: z
    .strictObject({
      /**
       * Локальное имя («Аккаунт»): автор перевода по умолчанию в новых проектах. Пустое —
       * берётся имя из Discord при входе или первый введённый в проекте автор.
       */
      author: z.string().max(200).default(''),
      /** Последний выбранный движок авто-перевода. */
      engine: z.enum(['google', 'ollama', 'cloud']).default('google'),
      /** Модель локального ИИ (имя в Ollama); `null` — ещё не выбрана. */
      localModel: z.string().max(200).nullable().default(null),
      /** Облачная модель: сервис, модель у каждого сервиса и адрес своего сервиса. Ключи — не здесь. */
      cloud: z
        .strictObject({
          provider: CloudProviderIdSchema.default('openai'),
          /** Модель сервиса; пусто — модель по умолчанию из `CLOUD_PROVIDERS`. */
          models: z
            .strictObject({
              openai: CloudModelName,
              gemini: CloudModelName,
              deepseek: CloudModelName,
              custom: CloudModelName,
            })
            .prefault({}),
          /** Адрес API своего сервиса (base URL); пусто — не задан. */
          customUrl: z
            .string()
            .trim()
            .max(500)
            .refine(
              (value) => value === '' || isAllowedCustomUrl(value),
              'https, or http on this computer',
            )
            .default(''),
        })
        .prefault({}),
    })
    .prefault({}),
});

export type Settings = z.output<typeof SettingsSchema>;

export const DEFAULT_SETTINGS: Settings = SettingsSchema.parse({});

type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends Record<string, unknown> ? DeepPartial<T[K]> : T[K];
};

/** Частичное обновление: любые разделы, любые поля внутри раздела. */
export type SettingsPatch = DeepPartial<Omit<Settings, 'schemaVersion'>>;

/** Схема патча для IPC: форма проверяется грубо, итог — полной схемой после слияния. */
export const SettingsPatchSchema = z.record(z.string(), z.record(z.string(), z.unknown()));

/** Адрес API OpenRouter: так он переносится в «Свой сервис». */
export const LEGACY_OPENROUTER_URL = 'https://openrouter.ai/api/v1';

/**
 * Настройки прежних сборок 2.0 → нынешняя схема (до проверки `SettingsSchema`).
 * OpenRouter был отдельным сервисом: теперь это «Свой сервис» с адресом OpenRouter и его моделью.
 */
export function upgradeSettings(value: unknown): unknown {
  return upgradeCloud(upgradeOnboarding(value));
}

/**
 * «Первые шаги» прежнего обучения отмечались в `onboarding.milestones`; в уроках их нет. Без
 * этого строгая схема отбросила бы весь раздел, а с ним и принятое соглашение.
 */
function upgradeOnboarding(value: unknown): unknown {
  if (!isRecord(value) || !isRecord(value.onboarding) || !('milestones' in value.onboarding)) {
    return value;
  }
  const { milestones: _milestones, ...onboarding } = value.onboarding;
  return { ...value, onboarding };
}

function upgradeCloud(value: unknown): unknown {
  if (!isRecord(value) || !isRecord(value.translation)) return value;
  const cloud = value.translation.cloud;
  if (!isRecord(cloud)) return value;
  const { openrouter, ...models } = isRecord(cloud.models) ? cloud.models : {};
  const moved = cloud.provider === 'openrouter';
  if (!moved && openrouter === undefined) return value;
  const next: Record<string, unknown> = { ...cloud };
  if (isRecord(cloud.models)) next.models = models;
  if (moved) {
    next.provider = 'custom';
    next.customUrl = LEGACY_OPENROUTER_URL;
    next.models = { ...models, custom: typeof openrouter === 'string' ? openrouter : '' };
  }
  return { ...value, translation: { ...value.translation, cloud: next } };
}

/** Слияние патча (до двух уровней вложенности). Результат нужно проверить `SettingsSchema`. */
export function mergeSettings(current: Settings, patch: Record<string, unknown>): unknown {
  const result: Record<string, unknown> = structuredClone(current);
  for (const [section, value] of Object.entries(patch)) {
    const base = result[section];
    if (!isRecord(value) || !isRecord(base)) {
      result[section] = value;
      continue;
    }
    const merged: Record<string, unknown> = { ...base };
    for (const [key, inner] of Object.entries(value)) {
      const baseInner = merged[key];
      merged[key] = isRecord(inner) && isRecord(baseInner) ? { ...baseInner, ...inner } : inner;
    }
    result[section] = merged;
  }
  return result;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
