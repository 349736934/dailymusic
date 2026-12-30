import assert from 'node:assert/strict';
import test from 'node:test';
import { createGateway } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createEncryptedSessionStore, createMemorySessionBackend } from '../src/sessions.js';

const EXTENSION_ID = 'abcdefghijklmnopabcdefghijklmnop';
const ORIGIN = `chrome-extension://${EXTENSION_ID}`;
const REDIRECT = `https://${EXTENSION_ID}.chromiumapp.org/spotify`;
const SECRET = 'unit-test-session-encryption-key-at-least-32-bytes';
const ENV = {
  SPOTIFY_CLIENT_ID: 'spotify-public-client-id-1234567890', SPOTIFY_GATEWAY_ORIGIN: 'https://daily-music-spotify.example',
  SPOTIFY_REDIRECT_URI: REDIRECT, ALLOWED_EXTENSION_ORIGINS: ORIGIN, SESSION_SECRET: SECRET,
  SPOTIFY_SESSION_RUNTIME: 'vercel-blob', BLOB_READ_WRITE_TOKEN: 'presence-only', VERCEL: '1', SPOTIFY_VERIFIED_READ_ONLY: '1',
};

function fakeClient() {
  const calls = [];
  const response = (data, authorization) => ({ data, authorization });
  return {
    calls,
    async exchangeCode(input) { calls.push(['exchange', input]); return { accessToken: 'access-secret', refreshToken: 'refresh-secret', expiresAt: 9999999, scope: input.scopes.join(' ') }; },
    async getProfile(input) { calls.push(['profile', input]); return response({ providerId: 'spotify', id: 'stable-account', displayName: '用户 Display', avatarUrl: '', authenticated: true }, input.authorization); },
    async search(input) { calls.push(['search', input]); return response({ items: [{ id: 'spotify:track-1', name: '用户 Song', artist: 'Artist', playable: false }], total: 1, limit: input.limit, offset: input.offset }, input.authorization); },
    async getPlaylists(input) { calls.push(['playlists', input]); return response({ items: [{ id: 'spotify:playlist1', name: '我的 Playlist' }], total: 1, limit: input.limit, offset: input.offset }, input.authorization); },
    async getPlaylist(input) { calls.push(['playlist', input]); return response({ playlist: { id: 'spotify:playlist1', name: '我的 Playlist' }, tracks: [] }, input.authorization); },
    async getSavedTracks(input) { calls.push(['saved', input]); return response({ items: [{ id: 'spotify:track-1', name: '用户 Song', playable: false }], total: 1, limit: input.limit, offset: input.offset }, input.authorization); },
  };
}

function request(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (!path.startsWith('/health')) headers.set('origin', ORIGIN);
  return new Request(`https://daily-music-spotify.example${path}`, { ...options, headers });
}

async function parsed(response) { return { response, body: await response.json() }; }
function cookie(response) { return String(response.headers.get('set-cookie') || '').split(';', 1)[0]; }

function harness() {
  let now = 1000;
  const config = loadConfig(ENV, { mode: 'production', storageAvailable: true });
  const sessions = createEncryptedSessionStore({ secret: SECRET, backend: createMemorySessionBackend(), clock: () => now });
  const client = fakeClient();
  return { gateway: createGateway({ config, sessions, client, clock: () => now, logger: { warn() {}, error() {} } }), client, setNow(value) { now = value; } };
}

async function login(state) {
  const session = await parsed(await state.gateway.handle(request('/api/spotify/session')));
  const sessionCookie = cookie(session.response);
  const csrf = session.body.data.csrfToken;
  const start = await parsed(await state.gateway.handle(request('/api/spotify/auth/start', {
    method: 'POST', headers: { cookie: sessionCookie, 'x-mineradio-csrf': csrf, 'content-type': 'application/json' }, body: '{}',
  })));
  const callback = `${REDIRECT}?code=official-code&state=${new URL(start.body.data.authorizationUrl).searchParams.get('state')}`;
  const complete = await parsed(await state.gateway.handle(request('/api/spotify/auth/complete', {
    method: 'POST', headers: { cookie: sessionCookie, 'x-mineradio-csrf': csrf, 'content-type': 'application/json' }, body: JSON.stringify({ callbackUrl: callback }),
  })));
  assert.equal(complete.response.status, 200);
  return { cookie: sessionCookie, csrf };
}

test('health, CORS, capabilities, and anonymous session are safe', async () => {
  const state = harness();
  assert.deepEqual((await parsed(await state.gateway.handle(request('/health')))).body, { status: 'ok' });
  const caps = await parsed(await state.gateway.handle(request('/api/spotify/capabilities')));
  assert.equal(caps.body.data.playback, false);
  assert.equal(caps.body.data.lyrics, false);
  const session = await parsed(await state.gateway.handle(request('/api/spotify/session')));
  assert.equal(session.body.data.authenticated, false);
  assert.equal(typeof session.body.data.csrfToken, 'string');
  assert.match(session.response.headers.get('cache-control'), /no-store/);
  assert.equal(session.response.headers.get('access-control-allow-origin'), ORIGIN);
});

test('PKCE auth completes server-side and never returns code, verifier, or tokens', async () => {
  const state = harness();
  const auth = await login(state);
  const session = await parsed(await state.gateway.handle(request('/api/spotify/session', { headers: { cookie: auth.cookie } })));
  assert.equal(session.body.data.authenticated, true);
  assert.equal(session.body.data.account.displayName, '用户 Display');
  assert.doesNotMatch(JSON.stringify(session.body), /official-code|access-secret|refresh-secret|codeVerifier/i);
});

test('profile, search, playlists, playlist items, and saved tracks are read-only metadata', async () => {
  const state = harness();
  const auth = await login(state);
  const headers = { cookie: auth.cookie };
  const profile = await parsed(await state.gateway.handle(request('/api/spotify/profile', { headers })));
  const search = await parsed(await state.gateway.handle(request('/api/spotify/search?q=%E7%94%A8%E6%88%B7&type=song&limit=10&offset=0', { headers })));
  const playlists = await parsed(await state.gateway.handle(request('/api/spotify/playlists?limit=20&offset=0', { headers })));
  const detail = await parsed(await state.gateway.handle(request('/api/spotify/playlists/playlist1?limit=20&offset=0', { headers })));
  const saved = await parsed(await state.gateway.handle(request('/api/spotify/saved-tracks?limit=20&offset=0', { headers })));
  assert.equal(profile.body.data.displayName, '用户 Display');
  assert.equal(search.body.data.items[0].playable, false);
  assert.equal(playlists.body.data.items[0].name, '我的 Playlist');
  assert.deepEqual(detail.body.data.tracks, []);
  assert.equal(saved.body.data.items[0].name, '用户 Song');
});

test('logout requires CSRF, deletes the server session, and playback/lyrics/proxy routes do not exist', async () => {
  const state = harness();
  const auth = await login(state);
  const denied = await parsed(await state.gateway.handle(request('/api/spotify/logout', { method: 'POST', headers: { cookie: auth.cookie } })));
  assert.equal(denied.response.status, 403);
  const logout = await parsed(await state.gateway.handle(request('/api/spotify/logout', { method: 'POST', headers: { cookie: auth.cookie, 'x-mineradio-csrf': auth.csrf } })));
  assert.equal(logout.response.status, 200);
  assert.match(logout.response.headers.get('set-cookie'), /Max-Age=0/);
  for (const path of ['/api/spotify/playback', '/api/spotify/lyrics', '/proxy?url=https://api.spotify.com/v1/me']) {
    assert.equal((await state.gateway.handle(request(path))).status, 404);
  }
});

test('February 2026 search maximum and strict identifiers fail closed', async () => {
  const state = harness();
  const auth = await login(state);
  assert.equal((await state.gateway.handle(request('/api/spotify/search?q=x&limit=11', { headers: { cookie: auth.cookie } }))).status, 400);
  assert.equal((await state.gateway.handle(request('/api/spotify/playlists/..%2Fsecret', { headers: { cookie: auth.cookie } }))).status, 400);
});

test('OAuth completion is bound to one server session and consumed before exchange', async () => {
  const state = harness();
  const first = await parsed(await state.gateway.handle(request('/api/spotify/session')));
  const firstCookie = cookie(first.response);
  const csrf = first.body.data.csrfToken;
  const start = await parsed(await state.gateway.handle(request('/api/spotify/auth/start', {
    method: 'POST', headers: { cookie: firstCookie, 'x-mineradio-csrf': csrf, 'content-type': 'application/json' }, body: '{}',
  })));
  const callback = `${REDIRECT}?code=one-time-code&state=${new URL(start.body.data.authorizationUrl).searchParams.get('state')}`;

  const other = await parsed(await state.gateway.handle(request('/api/spotify/session')));
  const wrongSession = await parsed(await state.gateway.handle(request('/api/spotify/auth/complete', {
    method: 'POST', headers: { cookie: cookie(other.response), 'x-mineradio-csrf': other.body.data.csrfToken, 'content-type': 'application/json' }, body: JSON.stringify({ callbackUrl: callback }),
  })));
  assert.equal(wrongSession.response.status, 401);

  const completeOptions = { method: 'POST', headers: { cookie: firstCookie, 'x-mineradio-csrf': csrf, 'content-type': 'application/json' }, body: JSON.stringify({ callbackUrl: callback }) };
  assert.equal((await state.gateway.handle(request('/api/spotify/auth/complete', completeOptions))).status, 200);
  assert.equal((await state.gateway.handle(request('/api/spotify/auth/complete', completeOptions))).status, 401);
  assert.equal(state.client.calls.filter(([operation]) => operation === 'exchange').length, 1);
});
