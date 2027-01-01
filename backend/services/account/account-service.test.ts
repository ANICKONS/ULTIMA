import { describe, expect, it, vi } from 'vitest';
import type { AccountStatus } from '@shared/account';
import { createMemoryLogger } from '../../../tests/helpers/temp';
import { AppError } from '../../core/errors';
import type { SecretStore } from '../secrets/secret-store';
import { createAccountService, OFFLINE_GRACE_MS, type AccountService } from './account-service';
import { DISCORD, DiscordError, type DiscordClient, type DiscordTokens } from './discord';
import type { DiscordApp } from './discord-app';

function memorySecrets(): SecretStore & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    available: () => Promise.resolve(true),
    describe: (name) => Promise.resolve(values.has(name) ? { hint: '' } : null),
    get: (name) => Promise.resolve(values.get(name) ?? null),
    set: (name, value) => {
      if (value === null) values.delete(name);
      else values.set(name, value);
      return Promise.resolve();
    },
  };
}

const DAY = 24 * 60 * 60_000;

function fakeDiscord(options: { roles?: string[] | null } = {}) {
  let serial = 0;
  const tokens = (): DiscordTokens => {
    serial += 1;
    return {
      accessToken: `access-${serial}`,
      refreshToken: `refresh-${serial}`,
      expiresAt: Date.now() + 7 * DAY,
    };
  };
  const client: DiscordClient & {
    fail: DiscordError | null;
    roleList: string[] | null;
    revoked: string[];
    codes: string[];
  } = {
    fail: null,
    roleList: options.roles === undefined ? [] : options.roles,
    revoked: [],
    codes: [],
    exchangeCode: vi.fn((code: string) => {
      client.codes.push(code);
      return Promise.resolve(tokens());
    }),
    refresh: vi.fn(() =>
      client.fail === null ? Promise.resolve(tokens()) : Promise.reject(client.fail),
    ),
    revoke: vi.fn((token: string) => {
      client.revoked.push(token);
      return Promise.resolve();
    }),
    user: vi.fn(() =>
      client.fail === null
        ? Promise.resolve({
            id: '123456789012345678',
            username: 'anickon',
            globalName: 'Anickon',
            avatar: null,
          })
        : Promise.reject(client.fail),
    ),
    roles: vi.fn(() => Promise.resolve(client.roleList)),
    avatar: vi.fn(() => Promise.resolve('data:image/png;base64,AAAA')),
  };
  return client;
}

/** Вход «в браузере»: открытый адрес Discord → запрос на наш адрес возврата с кодом. */
function browser(answer: 'allow' | 'deny' | 'wrong-state' = 'allow') {
  const opened: string[] = [];
  const open = async (url: string) => {
    opened.push(url);
    const params = new URL(url).searchParams;
    const redirect = params.get('redirect_uri') ?? '';
    const state = answer === 'wrong-state' ? 'forged' : (params.get('state') ?? '');
    const query =
      answer === 'deny' ? `error=access_denied&state=${state}` : `code=the-code&state=${state}`;
    // Браузер идёт по адресу возврата уже после того, как ULTIMA открыла его.
    setTimeout(() => void fetch(`${redirect}?${query}`).catch(() => undefined), 10);
    return Promise.resolve();
  };
  return { open, opened };
}

function service(
  discord: ReturnType<typeof fakeDiscord>,
  secrets = memorySecrets(),
  open = browser().open,
  now?: () => number,
): AccountService {
  return createAccountService({
    discord,
    secrets,
    loopbackPorts: [0],
    openBrowser: open,
    log: createMemoryLogger(),
    ...(now === undefined ? {} : { now }),
  });
}

describe('аккаунт: вход через Discord', () => {
  it('вход в браузере: PKCE и state, код меняется на токен, уровень «участник»', async () => {
    const discord = fakeDiscord();
    const secrets = memorySecrets();
    const { open, opened } = browser();
    const names: string[] = [];
    const account = createAccountService({
      discord,
      secrets,
      loopbackPorts: [0],
      openBrowser: open,
      onSignedIn: ({ name }) => names.push(name),
      log: createMemoryLogger(),
    });
    await account.start();
    expect(account.tier()).toBe('guest');
    const status = await account.login(new AbortController().signal);
    expect(status).toMatchObject({
      tier: 'participant',
      user: { id: '123456789012345678', name: 'Anickon', avatar: 'data:image/png;base64,AAAA' },
      pending: false,
    });
    const url = new URL(opened[0] ?? '');
    expect(url.origin + url.pathname).toBe(DISCORD.authorize);
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('scope')).toBe('identify guilds.members.read');
    expect(url.searchParams.get('redirect_uri')).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/callback$/);
    expect(discord.codes).toEqual(['the-code']);
    expect(names).toEqual(['Anickon']);
    // Сессия — в хранилище секретов; новый экземпляр её восстанавливает.
    expect(secrets.values.get('account:discord')).toContain('access-1');
    const again = service(discord, secrets);
    await again.start();
    expect(again.tier()).toBe('participant');
    account.dispose();
    again.dispose();
  });

  it('роль «Разработчик» на сервере — уровень «разработчик»; не на сервере — «участник»', async () => {
    const developer = service(fakeDiscord({ roles: ['1', DISCORD.developerRoleId] }));
    await developer.start();
    expect((await developer.login(new AbortController().signal)).tier).toBe('developer');
    const outsider = service(fakeDiscord({ roles: null }));
    await outsider.start();
    expect((await outsider.login(new AbortController().signal)).tier).toBe('participant');
    developer.dispose();
    outsider.dispose();
  });

  it('роль автора сборок — авто-перевод сборок; у разработчика он есть всегда', async () => {
    const make = (roles: string[]) =>
      createAccountService({
        discord: fakeDiscord({ roles }),
        secrets: memorySecrets(),
        loopbackPorts: [0],
        openBrowser: browser().open,
        modpackRoleId: '777',
        log: createMemoryLogger(),
      });
    const author = make(['1', '777']);
    await author.start();
    expect(await author.login(new AbortController().signal)).toMatchObject({
      tier: 'participant',
      modpacks: true,
    });
    expect(author.modpacks()).toBe(true);
    const member = make(['1']);
    await member.start();
    expect((await member.login(new AbortController().signal)).modpacks).toBe(false);
    const developer = make([DISCORD.developerRoleId]);
    await developer.start();
    expect((await developer.login(new AbortController().signal)).modpacks).toBe(true);
    for (const account of [author, member, developer]) account.dispose();
  });

  it('отказ в Discord, чужой state и отмена — входа нет', async () => {
    const denied = service(fakeDiscord(), memorySecrets(), browser('deny').open);
    await expect(denied.login(new AbortController().signal)).rejects.toMatchObject({
      code: 'FORBIDDEN',
      details: { reason: 'denied' },
    });
    expect(denied.status()).toMatchObject({ tier: 'guest', pending: false });

    const controller = new AbortController();
    const forged = service(fakeDiscord(), memorySecrets(), async (url) => {
      await browser('wrong-state').open(url);
      setTimeout(() => controller.abort(), 100);
    });
    await expect(forged.login(controller.signal)).rejects.toMatchObject({ code: 'ABORTED' });
    expect(forged.tier()).toBe('guest');
  });

  it('выход: сессия удалена, токен отозван', async () => {
    const discord = fakeDiscord();
    const secrets = memorySecrets();
    const account = service(discord, secrets);
    await account.start();
    await account.login(new AbortController().signal);
    const statuses: AccountStatus[] = [];
    account.subscribe((status) => statuses.push(status));
    expect((await account.logout()).tier).toBe('guest');
    expect(secrets.values.has('account:discord')).toBe(false);
    expect(discord.revoked).toEqual(['refresh-1']);
    expect(statuses.at(-1)?.user).toBeNull();
    account.dispose();
  });

  it('нет связи с Discord — уровень по прошлой проверке 7 дней, потом гость; связь вернулась — снова участник', async () => {
    const discord = fakeDiscord();
    const secrets = memorySecrets();
    let clock = Date.now();
    const account = service(discord, secrets, browser().open, () => clock);
    await account.start();
    await account.login(new AbortController().signal);

    discord.fail = new DiscordError('fetch failed', 'network');
    clock += 3 * DAY;
    expect(await account.refresh()).toMatchObject({ tier: 'participant', offline: true });
    clock += OFFLINE_GRACE_MS;
    expect(await account.refresh()).toMatchObject({ tier: 'guest', offline: true });
    expect(account.status().user).not.toBeNull();

    discord.fail = null;
    expect(await account.refresh()).toMatchObject({ tier: 'participant', offline: false });
    account.dispose();
  });

  it('Discord не принял сессию — выход (а не «нет связи»)', async () => {
    const discord = fakeDiscord();
    const secrets = memorySecrets();
    const account = service(discord, secrets);
    await account.start();
    await account.login(new AbortController().signal);
    discord.fail = new DiscordError('token: 400 invalid_grant', 'auth');
    expect(await account.refresh()).toMatchObject({ tier: 'guest', user: null });
    expect(secrets.values.has('account:discord')).toBe(false);
    account.dispose();
  });

  it('токен скоро истечёт — обновляется перед проверкой', async () => {
    const discord = fakeDiscord();
    let clock = Date.now();
    const account = service(discord, memorySecrets(), browser().open, () => clock);
    await account.start();
    await account.login(new AbortController().signal);
    clock += 6.5 * DAY;
    await account.refresh();
    expect(discord.refresh).toHaveBeenCalledWith('refresh-1');
    account.dispose();
  });

  it('испорченная сохранённая сессия — гость, без ошибки', async () => {
    const secrets = memorySecrets();
    secrets.values.set('account:discord', '{"version":1,"tier":"developer"}');
    const account = service(fakeDiscord(), secrets);
    await account.start();
    expect(account.tier()).toBe('guest');
    expect(secrets.values.has('account:discord')).toBe(false);
    account.dispose();
  });
});

describe('аккаунт: вход в приложении Discord', () => {
  const withApp = (discordApp: DiscordApp, answer: 'allow' | 'deny' = 'allow') => {
    const discord = fakeDiscord();
    const { open, opened } = browser(answer);
    const statuses: AccountStatus[] = [];
    const account = createAccountService({
      discord,
      discordApp,
      secrets: memorySecrets(),
      loopbackPorts: [0],
      openBrowser: open,
      log: createMemoryLogger(),
    });
    account.subscribe((status) => statuses.push(status));
    return { account, discord, opened, statuses };
  };

  it('Discord запущен — код из приложения, браузер не открывается', async () => {
    const { account, discord, opened, statuses } = withApp({
      authorize: (options) => {
        options.onShown();
        return Promise.resolve({ kind: 'code', code: 'app-code' });
      },
    });
    const status = await account.login(new AbortController().signal);
    expect(status).toMatchObject({ tier: 'participant', pending: false, signInVia: null });
    expect(opened).toEqual([]);
    expect(discord.exchangeCode).toHaveBeenCalledWith(
      'app-code',
      expect.any(String),
      DISCORD.appRedirectUri,
    );
    expect(statuses.some((item) => item.pending && item.signInVia === 'app')).toBe(true);
    account.dispose();
  });

  it('приложения нет — вход в браузере', async () => {
    const { account, discord, opened, statuses } = withApp({
      authorize: () => Promise.resolve({ kind: 'unavailable', reason: 'not running' }),
    });
    expect((await account.login(new AbortController().signal)).tier).toBe('participant');
    expect(opened).toHaveLength(1);
    expect(discord.codes).toEqual(['the-code']);
    expect(statuses.some((item) => item.pending && item.signInVia === 'browser')).toBe(true);
    account.dispose();
  });

  it('«Войти через браузер» — окно в приложении закрывается, тот же вход идёт в браузере', async () => {
    const { account, opened } = withApp({
      authorize: (options) =>
        new Promise((_, reject) => {
          options.onShown();
          options.signal.addEventListener('abort', () =>
            reject(new AppError('ABORTED', 'Sign-in was cancelled')),
          );
        }),
    });
    const login = account.login(new AbortController().signal);
    setTimeout(() => account.useBrowser(), 20);
    expect((await login).tier).toBe('participant');
    expect(opened).toHaveLength(1);
    account.dispose();
  });

  it('отказ в окне Discord — входа нет, браузер не открывается', async () => {
    const { account, opened } = withApp({
      authorize: () =>
        Promise.reject(new AppError('FORBIDDEN', 'Sign-in was declined', { reason: 'denied' })),
    });
    await expect(account.login(new AbortController().signal)).rejects.toMatchObject({
      code: 'FORBIDDEN',
      details: { reason: 'denied' },
    });
    expect(opened).toEqual([]);
    expect(account.status()).toMatchObject({ tier: 'guest', pending: false, signInVia: null });
    account.dispose();
  });
});
