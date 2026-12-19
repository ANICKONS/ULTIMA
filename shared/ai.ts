// Локальный ИИ (этап 7, шаг 2): каталог моделей Ollama и состояние сервера.
// Каталог — модели, проверенные на разметке BG3 (метки <gN>, <xN/>, <br>, [1]). Hy-MT3 —
// семейство переводчиков Tencent (ноябрь 2026), обучено в том числе на локализации игр:
// плейсхолдеры, rich-text и термины. TranslateGemma разметку теряла ([1], метки, переносы) —
// в каталог не вошла. Проверка: docs/research/translation-audit.md §4.
import { z } from 'zod';

const GB = 1024 ** 3;

/** Как с моделью разговаривать: Hy-MT — свой шаблон переводчика, instruct — обычный чат. */
export const ModelPromptSchema = z.enum(['hy-mt', 'instruct']);
export type ModelPrompt = z.infer<typeof ModelPromptSchema>;

export interface CatalogModel {
  readonly id: string;
  /** Имя в Ollama: `ollama pull <имя>`. */
  readonly ollama: string;
  readonly name: string;
  readonly maker: string;
  readonly prompt: ModelPrompt;
  /** Сколько скачивать. */
  readonly sizeBytes: number;
  /** Видеопамять, при которой модель целиком на видеокарте вместе с контекстом. */
  readonly vramBytes: number;
  /** Подпись в каталоге (ключ локали `settings.ai.blurbs`). */
  readonly blurb: 'game' | 'compact' | 'best' | 'tiny' | 'general';
}

export const LOCAL_MODELS: readonly CatalogModel[] = [
  {
    id: 'hy-mt3-7b',
    ollama: 'hf.co/tencent/Hy-MT3-7B-GGUF:Q8_0',
    name: 'Hy-MT3 7B',
    maker: 'Tencent',
    prompt: 'hy-mt',
    sizeBytes: 8_725_748_608,
    vramBytes: 10 * GB,
    blurb: 'game',
  },
  {
    id: 'hy-mt3-30b',
    ollama: 'hf.co/tencent/Hy-MT3-30B-A3B-GGUF:Q4_K_M',
    name: 'Hy-MT3 30B',
    maker: 'Tencent',
    prompt: 'hy-mt',
    sizeBytes: 19_502_694_048,
    vramBytes: 22 * GB,
    blurb: 'best',
  },
  {
    id: 'hy-mt3-7b-q4',
    ollama: 'hf.co/tencent/Hy-MT3-7B-GGUF:Q4_K_M',
    name: 'Hy-MT3 7B Q4',
    maker: 'Tencent',
    prompt: 'hy-mt',
    sizeBytes: 5_145_531_232,
    vramBytes: 6.5 * GB,
    blurb: 'compact',
  },
  {
    id: 'hy-mt3-1.8b',
    ollama: 'hf.co/tencent/Hy-MT3-1.8B-GGUF:Q8_0',
    name: 'Hy-MT3 1.8B',
    maker: 'Tencent',
    prompt: 'hy-mt',
    sizeBytes: 1_908_528_448,
    vramBytes: 3 * GB,
    blurb: 'tiny',
  },
  {
    id: 'gemma4-12b',
    ollama: 'gemma4:12b-it-qat',
    name: 'Gemma 4 12B',
    maker: 'Google',
    prompt: 'instruct',
    sizeBytes: 7_151_003_754,
    vramBytes: 9 * GB,
    blurb: 'general',
  },
];

export function findCatalogModel(ollamaName: string): CatalogModel | undefined {
  const name = ollamaName.toLowerCase();
  return LOCAL_MODELS.find((model) => model.ollama.toLowerCase() === name);
}

/**
 * Модель, которую советуем для этой видеокарты: лучший переводчик Hy-MT3, который целиком
 * помещается в видеопамять. Видеокарта неизвестна — 7B Q4, она идёт почти везде.
 */
export function recommendedModel(vramBytes: number | null): CatalogModel {
  const ladder = ['hy-mt3-30b', 'hy-mt3-7b', 'hy-mt3-7b-q4', 'hy-mt3-1.8b'];
  const byId = (id: string) => LOCAL_MODELS.find((model) => model.id === id);
  if (vramBytes === null) return byId('hy-mt3-7b-q4') ?? (LOCAL_MODELS[0] as CatalogModel);
  for (const id of ladder) {
    const model = byId(id);
    if (model !== undefined && model.vramBytes <= vramBytes) return model;
  }
  return byId('hy-mt3-1.8b') ?? (LOCAL_MODELS[0] as CatalogModel);
}

export const AiServerStateSchema = z.enum([
  /** Сервер отвечает (свой, запущенный ULTIMA, или пользователя). */
  'running',
  /** Ollama установлена, но не запущена. */
  'stopped',
  /** Ollama нет. */
  'missing',
]);
export type AiServerState = z.infer<typeof AiServerStateSchema>;

export const AiStatusSchema = z.strictObject({
  server: AiServerStateSchema,
  version: z.string().nullable(),
  /** Сервер запустила ULTIMA: она же остановит его при выходе. */
  managed: z.boolean(),
  /**
   * Ollama поставила ULTIMA (в свою папку, 2.0 или 1.x): её можно удалить из настроек.
   * Ollama, которую пользователь поставил сам, ULTIMA не удаляет.
   */
  removable: z.boolean(),
  gpu: z.strictObject({ name: z.string(), vramBytes: z.number().nonnegative() }).nullable(),
  /** Скачанные модели (имена Ollama). */
  installed: z.array(z.strictObject({ name: z.string(), sizeBytes: z.number().nonnegative() })),
});
export type AiStatus = z.infer<typeof AiStatusSchema>;
