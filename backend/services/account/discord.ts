// Discord для входа: OAuth2 с PKCE без секрета (публичный клиент) и чтение профиля и ролей.
// Публичные ID приложения, сервера и роли — здесь, в одном месте (SEC-16); секрета у
// приложения нет: код меняется на токен с `code_verifier` (документация Discord: способ
// `none` с PKCE S256; обновление токена так работает, только если в приложении Discord
// включён «Public Client»).
import { createHash, randomBytes } from 'node:crypto';

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export const DISCORD = {
  /** Приложение ULTIMA в Discord Developer Portal (то же, что у 1.x). */
  clientId: '1493595583095505069',
  /** Discord-сервер ULTIMA. */
  guildId: '1493596798252486678',
  /** Роль «Разработчик» на сервере. */
  developerRoleId: '1494627724218728529',
  /** Роль «Автор сборок»: авто-перевод сборок модов. `null` — без роли (только разработчик). */
  modpackRoleId: '1582411240699990129' as string | null,
  /**
   * Адрес возврата: локальный сервер ULTIMA. В Developer Portal зарегистрирован
   * `http://127.0.0.1/callback` (без порта, как советует Discord для настольных приложений),
   * то есть порт 80 — он первым (`redirectPorts`). Занят — любой свободный: такой адрес Discord
   * может не принять («Некорректный OAuth2 redirect_uri» у пользователя 2.1.2: вход в браузере
   * шёл только со случайного порта).
   */
  redirectPath: '/callback',
  redirectPorts: [80, 0],
  /**
   * Адрес возврата для кода из приложения Discord (discord-app.ts): возврата туда нет, но
   * обмен кода на токен требует зарегистрированный адрес — тот же, что у Social SDK.
   */
  appRedirectUri: 'http://127.0.0.1/callback',
  scopes: ['identify', 'guilds.members.read'],
  api: 'https://discord.com/api/v10',
  authorize: 'https://discord.com/oauth2/authorize',
  cdn: 'https://cdn.discordapp.com',
} as const;

const TIMEOUT_MS = 20_000;

/** Ошибка Discord: `auth` — токен не принят (войти заново), `network` — нет связи или сбой Discord. */
export class DiscordError extends Error {
  override readonly name = 'DiscordError';
  constructor(
    message: string,
    readonly kind: 'auth' | 'network' | 'not-member' | 'rejected',
  ) {
    super(message);
  }
}

export interface DiscordTokens {
  accessToken: string;
  refreshToken: string | null;
  /** Время истечения access token, мс. */
  expiresAt: number;
}

export interface DiscordUser {
  id: string;
  username: string;
  globalName: string | null;
  avatar: string | null;
}

export function createPkce(): { verifier: string; challenge: string; state: string } {
  const verifier = randomBytes(32).toString('base64url');
  return {
    verifier,
    challenge: createHash('sha256').update(verifier).digest('base64url'),
    state: randomBytes(24).toString('base64url'),
  };
}

export function authorizeUrl(options: {
  redirectUri: string;
  challenge: string;
  state: string;
}): string {
  const params = new URLSearchParams({
    client_id: DISCORD.clientId,
    response_type: 'code',
    redirect_uri: options.redirectUri,
    scope: DISCORD.scopes.join(' '),
    state: options.state,
    code_challenge: options.challenge,
    code_challenge_method: 'S256',
    prompt: 'consent',
  });
  return `${DISCORD.authorize}?${params.toString()}`;
}

async function request(fetch: Fetch, url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    throw new DiscordError(
      error instanceof Error ? error.message : 'Discord is unreachable',
      'network',
    );
  }
}

/** Ответ Discord без успеха → ошибка нужного вида; тела в сообщение не попадают (там токены). */
function failure(response: Response, what: string): DiscordError {
  if (response.status === 401) return new DiscordError(`${what}: 401`, 'auth');
  if (response.status === 429 || response.status >= 500) {
    return new DiscordError(`${what}: ${response.status}`, 'network');
  }
  return new DiscordError(`${what}: ${response.status}`, 'rejected');
}

async function tokenRequest(fetch: Fetch, body: Record<string, string>): Promise<DiscordTokens> {
  const response = await request(fetch, `${DISCORD.api}/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: DISCORD.clientId, ...body }).toString(),
  });
  if (!response.ok) {
    // Код или токен обновления не приняты (`invalid_grant`, `invalid_client`) — нужен новый вход.
    if (response.status === 400 || response.status === 401) {
      let error = '';
      try {
        error = String(((await response.json()) as { error?: unknown }).error ?? '');
      } catch {
        // тело не JSON
      }
      throw new DiscordError(`token: ${response.status} ${error}`.trim(), 'auth');
    }
    throw failure(response, 'token');
  }
  const data = (await response.json()) as {
    access_token?: unknown;
    refresh_token?: unknown;
    expires_in?: unknown;
  };
  if (typeof data.access_token !== 'string' || data.access_token === '') {
    throw new DiscordError('token: no access token', 'rejected');
  }
  const expiresIn = typeof data.expires_in === 'number' ? data.expires_in : 604_800;
  return {
    accessToken: data.access_token,
    refreshToken: typeof data.refresh_token === 'string' ? data.refresh_token : null,
    expiresAt: Date.now() + expiresIn * 1000,
  };
}

export interface DiscordClient {
  exchangeCode(code: string, verifier: string, redirectUri: string): Promise<DiscordTokens>;
  refresh(refreshToken: string): Promise<DiscordTokens>;
  /** Отозвать токен при выходе; ошибки не важны. */
  revoke(token: string): Promise<void>;
  user(accessToken: string): Promise<DiscordUser>;
  /** Роли на сервере ULTIMA; не на сервере — `null`. */
  roles(accessToken: string): Promise<string[] | null>;
  /** Аватар картинкой `data:`; не вышло — `null`. */
  avatar(user: DiscordUser): Promise<string | null>;
}

export function createDiscordClient(fetch: Fetch): DiscordClient {
  return {
    exchangeCode: (code, verifier, redirectUri) =>
      tokenRequest(fetch, {
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
        code_verifier: verifier,
      }),

    refresh: (refreshToken) =>
      tokenRequest(fetch, { grant_type: 'refresh_token', refresh_token: refreshToken }),

    async revoke(token) {
      await request(fetch, `${DISCORD.api}/oauth2/token/revoke`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: DISCORD.clientId, token }).toString(),
      }).catch(() => undefined);
    },

    async user(accessToken) {
      const response = await request(fetch, `${DISCORD.api}/users/@me`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!response.ok) throw failure(response, 'user');
      const data = (await response.json()) as Record<string, unknown>;
      if (typeof data.id !== 'string' || typeof data.username !== 'string') {
        throw new DiscordError('user: unexpected response', 'rejected');
      }
      return {
        id: data.id,
        username: data.username,
        globalName: typeof data.global_name === 'string' ? data.global_name : null,
        avatar: typeof data.avatar === 'string' ? data.avatar : null,
      };
    },

    async roles(accessToken) {
      const response = await request(
        fetch,
        `${DISCORD.api}/users/@me/guilds/${DISCORD.guildId}/member`,
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
      // Не на сервере: 404 (Unknown Guild/Member) или 403.
      if (response.status === 404 || response.status === 403) return null;
      if (!response.ok) throw failure(response, 'member');
      const data = (await response.json()) as { roles?: unknown };
      return Array.isArray(data.roles)
        ? data.roles.filter((role): role is string => typeof role === 'string')
        : [];
    },

    async avatar(user) {
      const url =
        user.avatar === null
          ? `${DISCORD.cdn}/embed/avatars/${Number((BigInt(user.id) >> 22n) % 6n)}.png`
          : `${DISCORD.cdn}/avatars/${user.id}/${user.avatar}.png?size=96`;
      try {
        const response = await request(fetch, url, {});
        const type = response.headers.get('content-type') ?? '';
        if (!response.ok || !/^image\/(png|jpeg|webp|gif)$/.test(type)) return null;
        const bytes = Buffer.from(await response.arrayBuffer());
        if (bytes.length > 140_000) return null;
        return `data:${type};base64,${bytes.toString('base64')}`;
      } catch {
        return null;
      }
    },
  };
}
