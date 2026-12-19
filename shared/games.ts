// Игры и их интеграция: что backend рассказывает frontend о каждой поддерживаемой игре.
// Новая игра = новый модуль в backend/games и frontend/games плюс id в GAME_IDS.
import { z } from 'zod';

export const GAME_IDS = ['bg3', 'mysummercar'] as const;
export const GameIdSchema = z.enum(GAME_IDS);
export type GameId = z.infer<typeof GameIdSchema>;

/** Возможности игры. Общий код ветвится по ним, а не по id игры. */
export const GameFeaturesSchema = z.strictObject({
  /** Перевод сборок модов (BG3: профиль Mod Organizer 2 → один пак перевода). */
  modpacks: z.boolean(),
  dictionary: z.boolean(),
  /** Классификатор строк: технические, неуверенные, текст (MSC). */
  classifier: z.boolean(),
  /** Свои строки, которых нет в исходнике мода (MSC). */
  customStrings: z.boolean(),
  /** «Установить в игру» одной кнопкой: перевод в папке модов и в порядке загрузки (BG3). */
  install: z.boolean(),
  /** Авто-перевод строк: у игры есть профиль перевода (разметка и проверки). */
  autoTranslate: z.boolean(),
  /** У перевода есть собственный UUID мода (BG3). */
  modUuid: z.boolean(),
  xmlExchange: z.boolean(),
  /** Пробный мод в комплекте программы: потренироваться в обучении (BG3). */
  sampleMod: z.boolean(),
});
export type GameFeatures = z.infer<typeof GameFeaturesSchema>;

/**
 * Когда инструмент нужен: `open` — без него нельзя открыть мод (редактор заблокирован),
 * `pack` — нужен только для сборки, `optional` — улучшает работу.
 */
export const ToolRequirementSchema = z.enum(['open', 'pack', 'optional']);
export type ToolRequirement = z.infer<typeof ToolRequirementSchema>;

/** `tool` — скачивается в папку приложения; `runtime` — ставится в систему (.NET). */
export const ToolKindSchema = z.enum(['tool', 'runtime']);

export const ToolDescriptorSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  kind: ToolKindSchema,
  version: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  requiredFor: ToolRequirementSchema,
  /** Страница для ручной установки (для `runtime`). */
  homepage: z.url().optional(),
  /** Среду ULTIMA может поставить сама: через winget (Windows спросит права администратора). */
  installVia: z.literal('winget').optional(),
});
export type ToolDescriptor = z.infer<typeof ToolDescriptorSchema>;
/** Компонент в папке игры (MSC: патчер MSCLoc API) и что ему нужно в игре (MSCLoader). */
export const ComponentDescriptorSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  version: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  requires: z.strictObject({ name: z.string(), homepage: z.url() }).nullable(),
});
export type ComponentDescriptor = z.infer<typeof ComponentDescriptorSchema>;

/**
 * Как собирается перевод, если способов несколько (MSC): `patch` — таблица для патчера MSCLoc API,
 * `replace` — копия DLL мода с переводом внутри. Пустой список — один способ (BG3).
 */
export const PackModeSchema = z.enum(['patch', 'replace']);
export type PackMode = z.infer<typeof PackModeSchema>;
export const GameDescriptorSchema = z.strictObject({
  id: GameIdSchema,
  name: z.string(),
  developer: z.string(),
  steamAppId: z.number().int().positive(),
  /** Расширения исходников мода, которые можно открыть: `.pak`, `.dll`, `.zip`. */
  sourceExtensions: z.array(z.string().regex(/^\.[a-z0-9]+$/)),
  features: GameFeaturesSchema,
  tools: z.array(ToolDescriptorSchema),
  components: z.array(ComponentDescriptorSchema),
  packModes: z.array(PackModeSchema),
});
export type GameDescriptor = z.infer<typeof GameDescriptorSchema>;

// ── Интеграция с игрой ────────────────────────────────────────────────────

export const ToolStateSchema = z.enum(['installed', 'missing', 'update', 'corrupt']);
export type ToolState = z.infer<typeof ToolStateSchema>;

export const ToolStatusSchema = z.strictObject({
  id: z.string(),
  state: ToolStateSchema,
  installedVersion: z.string().nullable(),
});
export type ToolStatus = z.infer<typeof ToolStatusSchema>;

export const GamePathStatusSchema = z.strictObject({
  path: z.string(),
  source: z.enum(['auto', 'manual']),
  /** Папка существует и похожа на папку этой игры. */
  valid: z.boolean(),
});
export type GamePathStatus = z.infer<typeof GamePathStatusSchema>;
/**
 * Компонент в папке игры: `installed` — своя копия этой версии, `update` — своя прежняя,
 * `foreign` — другой файл с тем же именем (скачан не ULTIMA), `blocked` — в игре нет нужного
 * загрузчика, `unavailable` — папка игры не указана.
 */
export const ComponentStateSchema = z.enum([
  'installed',
  'missing',
  'update',
  'foreign',
  'blocked',
  'unavailable',
]);
export type ComponentState = z.infer<typeof ComponentStateSchema>;
export const ComponentStatusSchema = z.strictObject({
  id: z.string(),
  state: ComponentStateSchema,
  reason: z.enum(['no-game', 'loader-missing', 'loader-unsupported']).nullable(),
  installedVersion: z.string().nullable(),
  /** Папка, куда ставится компонент (папка модов). */
  location: z.string().nullable(),
});
export type ComponentStatus = z.infer<typeof ComponentStatusSchema>;

export const IntegrationStatusSchema = z.strictObject({
  gameId: GameIdSchema,
  gamePath: GamePathStatusSchema.nullable(),
  tools: z.array(ToolStatusSchema),
  components: z.array(ComponentStatusSchema),
  /** Все инструменты с `requiredFor: 'open'` установлены: моды можно открывать. */
  canOpen: z.boolean(),
  /** Можно собирать перевод. */
  canPack: z.boolean(),
});
export type IntegrationStatus = z.infer<typeof IntegrationStatusSchema>;

/** Сводное здоровье интеграции для точки статуса и подписи. */
export type IntegrationHealth = 'ready' | 'attention' | 'blocked';

export function integrationHealth(
  status: IntegrationStatus,
  descriptor: GameDescriptor,
): IntegrationHealth {
  if (!status.canOpen) return 'blocked';
  const needsWork = status.tools.some((tool) => {
    const meta = descriptor.tools.find((item) => item.id === tool.id);
    return meta !== undefined && meta.requiredFor !== 'optional' && tool.state !== 'installed';
  });
  const componentWork = status.components.some((component) => component.state !== 'installed');
  if (needsWork || componentWork || status.gamePath === null || !status.gamePath.valid) {
    return 'attention';
  }
  return 'ready';
}
