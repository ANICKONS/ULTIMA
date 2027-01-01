// Аккаунт (этап 8): вход через Discord (в приложении Discord, если оно запущено, иначе в
// системном браузере), уровень пользователя и его проверка. Своей базы нет (решение владельца): профиль и роли — у Discord, сессия — в
// хранилище секретов (шифрование Windows). Уровень вычисляет только main.
//
// - Вход: PKCE. Сначала — окно в приложении Discord (discord-app.ts); его нет или пользователь
//   выбрал браузер — браузер с `state` и возвратом на 127.0.0.1 (loopback.ts; порт 80, как
//   записано в приложении Discord, иначе любой свободный). До 5 минут.
// - Проверка: при запуске и раз в 6 часов. Access token истекает через неделю — его обновляют
//   за сутки до конца. Discord не принял токен — сессия закрывается (уровень «гость»); нет
//   связи — уровень по прошлой проверке, пока ей не больше 7 дней (AUTH-1: сбой сети не
//   разлогинивает).
// - Разработчик — роль `DISCORD.developerRoleId` на сервере ULTIMA; участник — любой вошедший.
// - Авто-перевод сборок — разработчику и роли `DISCORD.modpackRoleId` (авторы сборок).
import { z } from 'zod';
import { GUEST_STATUS, type AccountStatus, type Tier } from '@shared/account';
import { AppError } from '../../core/errors';
import type { Logger } from '../../core/log-types';
import type { SecretStore } from '../secrets/secret-store';
import {
  authorizeUrl,
  createPkce,
  DISCORD,
  DiscordError,
  type DiscordClient,
  type DiscordTokens,
} from './discord';
import type { DiscordApp } from './discord-app';
import { startLoopback } from './loopback';

const SECRET = 'account:discord';
export const LOGIN_TIMEOUT_MS = 5 * 60_000;
export const VERIFY_EVERY_MS = 6 * 60 * 60_000;
/** Без связи с Discord уровень держится столько с последней проверки. */
export const OFFLINE_GRACE_MS = 7 * 24 * 60 * 60_000;
/** Токен обновляется, когда до конца меньше суток. */
const REFRESH_BEFORE_MS = 24 * 60 * 60_000;
/** Часы компьютера ушли назад сильнее — прошлой проверке не верим. */
const CLOCK_SKEW_MS = 5 * 60_000;

const SessionSchema = z.strictObject({
  version: z.literal(1),
  tokens: z.strictObject({
    accessToken: z.string().min(1),
    refreshToken: z.string().min(1).nullable(),
    expiresAt: z.number(),
  }),
  user: z.strictObject({
    id: z.string(),
    name: z.string(),
    username: z.string(),
    avatar: z.string().nullable(),
  }),
  tier: z.enum(['participant', 'developer']),
  /** Роль автора сборок: авто-перевод сборок. */
  modpacks: z.boolean().default(false),
  verifiedAt: z.number(),
});
type Session = z.infer<typeof SessionSchema>;

/** Код от Discord и адрес возврата, с которым его меняют на токен. */
interface Grant {
  code: string;
  redirectUri: string;
}

export interface AccountService {
  /** Восстановить сессию и проверить её в фоне; дальше — проверка по расписанию. */
  start(): Promise<void>;
  status(): AccountStatus;
  tier(): Tier;
  /** Можно ли авто-перевод сборок: разработчик или роль автора сборок. */
  modpacks(): boolean;
  /** Вход: окно в приложении Discord или браузер; ждёт подтверждения. Отмена — `signal`. */
  login(signal: AbortSignal): Promise<AccountStatus>;
  /** Вход ждёт подтверждения в приложении Discord — продолжить его в браузере. */
  useBrowser(): void;
  logout(): Promise<AccountStatus>;
  /** Проверить вход и роли сейчас. */
  refresh(): Promise<AccountStatus>;
  subscribe(listener: (status: AccountStatus) => void): () => void;
  dispose(): void;
}

export function createAccountService(options: {
  discord: DiscordClient;
  /** Приложение Discord на компьютере; без него вход сразу в браузере. */
  discordApp?: DiscordApp;
  secrets: SecretStore;
  /** Открыть адрес в системном браузере. */
  openBrowser: (url: string) => Promise<void>;
  /** После входа: например, имя автора переводов по умолчанию. */
  onSignedIn?: (user: { name: string }) => void;
  /** Роль автора сборок; по умолчанию `DISCORD.modpackRoleId`. */
  modpackRoleId?: string | null;
  /** Порты возврата из браузера по очереди; по умолчанию `DISCORD.redirectPorts`. */
  loopbackPorts?: readonly number[];
  log: Logger;
  now?: () => number;
}): AccountService {
  const now = options.now ?? Date.now;
  const { discord, secrets, log } = options;
  const modpackRole =
    options.modpackRoleId === undefined ? DISCORD.modpackRoleId : options.modpackRoleId;
  let session: Session | null = null;
  let offline = false;
  let pending = false;
  let via: AccountStatus['signInVia'] = null;
  /** Попытка входа в приложении Discord: прервать — перейти на браузер. */
  let appAttempt: AbortController | null = null;
  let verifying: Promise<void> | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  const listeners = new Set<(status: AccountStatus) => void>();

  function tier(): Tier {
    if (session === null) return 'guest';
    const age = now() - session.verifiedAt;
    if (age < -CLOCK_SKEW_MS || age > OFFLINE_GRACE_MS) return 'guest';
    return session.tier;
  }

  function modpacks(): boolean {
    const current = tier();
    return current === 'developer' || (current !== 'guest' && session?.modpacks === true);
  }

  function status(): AccountStatus {
    const signInVia = pending ? via : null;
    if (session === null) return { ...GUEST_STATUS, pending, signInVia };
    return {
      tier: tier(),
      modpacks: modpacks(),
      user: {
        id: session.user.id,
        name: session.user.name,
        username: session.user.username,
        avatar: session.user.avatar,
      },
      verifiedAt: new Date(session.verifiedAt).toISOString(),
      offline,
      pending,
      signInVia,
    };
  }

  const emit = () => {
    const current = status();
    for (const listener of listeners) listener(current);
  };

  async function save(next: Session | null): Promise<void> {
    session = next;
    await secrets.set(SECRET, next === null ? null : JSON.stringify(next));
  }

  /** Профиль и роли по токену → сессия. */
  async function verified(tokens: DiscordTokens): Promise<Session> {
    const user = await discord.user(tokens.accessToken);
    const roles = await discord.roles(tokens.accessToken);
    const avatar = await discord.avatar(user);
    return {
      version: 1,
      tokens,
      user: {
        id: user.id,
        name: (user.globalName ?? user.username).slice(0, 100),
        username: user.username.slice(0, 100),
        avatar,
      },
      tier: roles?.includes(DISCORD.developerRoleId) === true ? 'developer' : 'participant',
      modpacks: modpackRole !== null && roles?.includes(modpackRole) === true,
      verifiedAt: now(),
    };
  }

  async function verifyOnce(): Promise<void> {
    const current = session;
    if (current === null) return;
    try {
      let tokens = current.tokens;
      let refreshed = false;
      const renew = async () => {
        if (tokens.refreshToken === null) throw new DiscordError('no refresh token', 'auth');
        tokens = await discord.refresh(tokens.refreshToken);
        refreshed = true;
      };
      if (tokens.expiresAt - now() < REFRESH_BEFORE_MS) await renew();
      let next: Session;
      try {
        next = await verified(tokens);
      } catch (error) {
        // Токен отозван раньше срока: обновить один раз и спросить снова.
        if (!(error instanceof DiscordError) || error.kind !== 'auth' || refreshed) throw error;
        await renew();
        next = await verified(tokens);
      }
      if (session?.user.id !== current.user.id) return; // за это время вышли или вошли заново
      offline = false;
      await save(next);
      log.info('account: verified', { tier: next.tier });
    } catch (error) {
      if (session !== current) return;
      if (error instanceof DiscordError && error.kind === 'auth') {
        log.warn('account: Discord did not accept the session, signing out', {
          message: error.message,
        });
        offline = false;
        await save(null);
      } else {
        offline = true;
        log.warn('account: Discord check failed, keeping the last verified tier', {
          message: error instanceof Error ? error.message : String(error),
        });
      }
    } finally {
      emit();
    }
  }

  function verify(): Promise<void> {
    verifying ??= verifyOnce().finally(() => {
      verifying = null;
    });
    return verifying;
  }

  /** Окно входа в приложении Discord. `null` — приложения нет или выбран браузер. */
  async function inApp(challenge: string, signal: AbortSignal): Promise<Grant | null> {
    if (options.discordApp === undefined) return null;
    const attempt = new AbortController();
    const onAbort = () => attempt.abort();
    signal.addEventListener('abort', onAbort, { once: true });
    appAttempt = attempt;
    try {
      const result = await options.discordApp.authorize({
        challenge,
        signal: attempt.signal,
        timeoutMs: LOGIN_TIMEOUT_MS,
        onShown: () => {
          via = 'app';
          emit();
        },
      });
      if (result.kind === 'code') return { code: result.code, redirectUri: DISCORD.appRedirectUri };
      log.info('account: Discord app is not available, signing in in the browser', {
        reason: result.reason,
      });
      return null;
    } catch (error) {
      // Прервана только попытка в приложении (пользователь выбрал браузер) — вход продолжается.
      if (signal.aborted || !attempt.signal.aborted) throw error;
      log.info('account: switched to the browser');
      return null;
    } finally {
      signal.removeEventListener('abort', onAbort);
      appAttempt = null;
    }
  }

  /** Вход в браузере: возврат на 127.0.0.1 с `state`. */
  async function inBrowser(
    pkce: { challenge: string; state: string },
    signal: AbortSignal,
  ): Promise<Grant> {
    const callback = await startLoopback({
      state: pkce.state,
      path: DISCORD.redirectPath,
      ports: options.loopbackPorts ?? DISCORD.redirectPorts,
      signal,
      timeoutMs: LOGIN_TIMEOUT_MS,
    });
    log.info('account: signing in in the browser', { redirect: callback.redirectUri });
    via = 'browser';
    emit();
    await options.openBrowser(
      authorizeUrl({
        redirectUri: callback.redirectUri,
        challenge: pkce.challenge,
        state: pkce.state,
      }),
    );
    return { code: await callback.code, redirectUri: callback.redirectUri };
  }

  return {
    async start() {
      const raw = await secrets.get(SECRET);
      if (raw !== null) {
        try {
          session = SessionSchema.parse(JSON.parse(raw));
        } catch {
          log.warn('account: saved session is unreadable, signing out');
          await save(null);
        }
      }
      emit();
      void verify();
      timer = setInterval(() => void verify(), VERIFY_EVERY_MS);
      timer.unref();
    },

    status,
    tier,
    modpacks,

    async login(signal) {
      if (pending) throw new AppError('CONFLICT', 'Sign-in is already in progress');
      pending = true;
      via = null;
      emit();
      try {
        const pkce = createPkce();
        const grant = (await inApp(pkce.challenge, signal)) ?? (await inBrowser(pkce, signal));
        let next: Session;
        try {
          const tokens = await discord.exchangeCode(grant.code, pkce.verifier, grant.redirectUri);
          next = await verified(tokens);
        } catch (error) {
          if (error instanceof DiscordError) {
            throw new AppError(
              error.kind === 'network' ? 'NETWORK' : 'FORBIDDEN',
              'Discord sign-in failed',
              { reason: error.kind === 'network' ? 'network' : 'discord' },
              { cause: error },
            );
          }
          throw error;
        }
        const previous = session;
        offline = false;
        await save(next);
        if (previous !== null && previous.tokens.accessToken !== next.tokens.accessToken) {
          void discord.revoke(previous.tokens.accessToken);
        }
        log.info('account: signed in', { tier: next.tier });
        options.onSignedIn?.({ name: next.user.name });
      } finally {
        pending = false;
        via = null;
        emit();
      }
      return status();
    },

    useBrowser() {
      appAttempt?.abort();
    },

    async logout() {
      const current = session;
      offline = false;
      await save(null);
      if (current !== null) {
        void discord.revoke(current.tokens.refreshToken ?? current.tokens.accessToken);
        log.info('account: signed out');
      }
      emit();
      return status();
    },

    async refresh() {
      await verify();
      return status();
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    dispose() {
      if (timer !== null) clearInterval(timer);
      timer = null;
      listeners.clear();
    },
  };
}
