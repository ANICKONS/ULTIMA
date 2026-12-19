import { describe, expect, it } from 'vitest';
import { createDiscordClient, createPkce, DISCORD, type Fetch } from './discord';

function fetchWith(answer: (url: string, init: RequestInit) => Response) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch: Fetch = (url, init) => {
    calls.push({ url, init });
    return Promise.resolve(answer(url, init));
  };
  return { fetch, calls };
}

const json = (status: number, value: unknown) =>
  new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });

describe('Discord: OAuth и профиль', () => {
  it('PKCE: challenge — SHA-256 от verifier, state случайный', () => {
    const a = createPkce();
    const b = createPkce();
    expect(a.verifier).not.toBe(b.verifier);
    expect(a.state).not.toBe(b.state);
    expect(a.challenge).toMatch(/^[\w-]{43}$/);
  });

  it('обмен кода: client_id и code_verifier без секрета', async () => {
    const { fetch, calls } = fetchWith(() =>
      json(200, { access_token: 'a', refresh_token: 'r', expires_in: 604800 }),
    );
    const tokens = await createDiscordClient(fetch).exchangeCode(
      'c',
      'v',
      'http://127.0.0.1:5/callback',
    );
    expect(tokens).toMatchObject({ accessToken: 'a', refreshToken: 'r' });
    const body = new URLSearchParams(String(calls[0]?.init.body));
    expect(Object.fromEntries(body)).toEqual({
      client_id: DISCORD.clientId,
      grant_type: 'authorization_code',
      code: 'c',
      redirect_uri: 'http://127.0.0.1:5/callback',
      code_verifier: 'v',
    });
  });

  it('ошибки: invalid_grant — auth, 429 и 5xx — network, сеть — network', async () => {
    const grant = fetchWith(() => json(400, { error: 'invalid_grant' }));
    await expect(createDiscordClient(grant.fetch).refresh('r')).rejects.toMatchObject({
      kind: 'auth',
    });
    const busy = fetchWith(() => json(429, { message: 'You are being rate limited.' }));
    await expect(createDiscordClient(busy.fetch).user('a')).rejects.toMatchObject({
      kind: 'network',
    });
    const offline: Fetch = () => Promise.reject(new TypeError('fetch failed'));
    await expect(createDiscordClient(offline).user('a')).rejects.toMatchObject({ kind: 'network' });
    const revoked = fetchWith(() => json(401, { message: '401: Unauthorized' }));
    await expect(createDiscordClient(revoked.fetch).user('a')).rejects.toMatchObject({
      kind: 'auth',
    });
  });

  it('роли на сервере ULTIMA; не на сервере — null', async () => {
    const member = fetchWith(() => json(200, { roles: ['1', '2'] }));
    expect(await createDiscordClient(member.fetch).roles('a')).toEqual(['1', '2']);
    expect(member.calls[0]?.url).toBe(`${DISCORD.api}/users/@me/guilds/${DISCORD.guildId}/member`);
    const outsider = fetchWith(() => json(404, { message: 'Unknown Guild', code: 10004 }));
    expect(await createDiscordClient(outsider.fetch).roles('a')).toBeNull();
  });

  it('аватар — картинкой data:, без аватара — стандартный Discord; не картинка — null', async () => {
    const png = fetchWith(
      () =>
        new Response(new Uint8Array([137, 80, 78, 71]), {
          status: 200,
          headers: { 'Content-Type': 'image/png' },
        }),
    );
    const client = createDiscordClient(png.fetch);
    expect(
      await client.avatar({
        id: '123456789012345678',
        username: 'u',
        globalName: null,
        avatar: 'abc',
      }),
    ).toBe('data:image/png;base64,iVBORw==');
    expect(png.calls[0]?.url).toBe(`${DISCORD.cdn}/avatars/123456789012345678/abc.png?size=96`);
    await client.avatar({
      id: '123456789012345678',
      username: 'u',
      globalName: null,
      avatar: null,
    });
    expect(png.calls[1]?.url).toMatch(/\/embed\/avatars\/[0-5]\.png$/);
    const html = fetchWith(
      () => new Response('<html>', { status: 200, headers: { 'Content-Type': 'text/html' } }),
    );
    expect(
      await createDiscordClient(html.fetch).avatar({
        id: '1',
        username: 'u',
        globalName: null,
        avatar: 'x',
      }),
    ).toBeNull();
  });
});
