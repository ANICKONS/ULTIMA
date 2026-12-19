// Аккаунт (этап 8): вход через Discord и уровень пользователя. Решения владельца (декабрь 2026):
// - гость — не вошёл: доступно всё, кроме авто-перевода;
// - участник — вошёл через Discord (любой аккаунт): всё, включая авто-перевод;
// - разработчик — роль на Discord-сервере ULTIMA: всё и инструменты разработчика;
// - авто-перевод сборок модов — разработчику и роли «Автор сборок» на том же сервере.
// Своей базы нет: имя, аватар и роли берутся у Discord. Уровень вычисляет main, frontend только
// показывает его; проверка — в обработчиках main.
import { z } from 'zod';

export const TierSchema = z.enum(['guest', 'participant', 'developer']);
export type Tier = z.infer<typeof TierSchema>;

/** Авто-перевод — участникам и разработчику. */
export const canAutoTranslate = (tier: Tier): boolean => tier !== 'guest';

export const AccountUserSchema = z.strictObject({
  /** Discord ID. */
  id: z.string().regex(/^\d{5,25}$/),
  /** Отображаемое имя (global_name) или имя пользователя. */
  name: z.string().max(100),
  username: z.string().max(100),
  /** Аватар картинкой `data:` (main скачивает его сам: у окна нет сети), `null` — нет. */
  avatar: z.string().max(200_000).nullable(),
});
export type AccountUser = z.infer<typeof AccountUserSchema>;

export const AccountStatusSchema = z.strictObject({
  tier: TierSchema,
  /** Доступен авто-перевод сборок (разработчик или роль автора сборок). */
  modpacks: z.boolean(),
  /** Вошедший пользователь; `null` — гость. */
  user: AccountUserSchema.nullable(),
  /** Когда Discord последний раз подтвердил вход и роли. */
  verifiedAt: z.iso.datetime().nullable(),
  /**
   * Последняя проверка не дошла до Discord (нет связи): уровень — по прошлой проверке, пока
   * ей не больше 7 дней.
   */
  offline: z.boolean(),
  /** Идёт вход: ждём, пока пользователь подтвердит его в Discord. */
  pending: z.boolean(),
  /**
   * Где ждём подтверждения: в приложении Discord на компьютере или в браузере; `null` — вход
   * не идёт или ULTIMA ещё ищет приложение.
   */
  signInVia: z.enum(['app', 'browser']).nullable(),
});
export type AccountStatus = z.infer<typeof AccountStatusSchema>;

export const GUEST_STATUS: AccountStatus = {
  tier: 'guest',
  modpacks: false,
  user: null,
  verifiedAt: null,
  offline: false,
  pending: false,
  signInVia: null,
};
