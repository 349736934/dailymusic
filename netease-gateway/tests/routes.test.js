import assert from 'node:assert/strict';
import test from 'node:test';
import { createGateway } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createMockNeteaseClient } from '../src/mock-netease-client.js';
import { createNeteaseClient } from '../src/netease-client.js';

const ORIGIN = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';
const ENV = {
  NETEASE_APP_ID: 'unit-test-app-id',
  NETEASE_PRIVATE_KEY: 'unit-test-server-key-material',
  ALLOWED_EXTENSION_ORIGINS: ORIGIN,
  SESSION_SECRET: 'unit-test-session-secret-32-bytes-minimum',
  NETEASE_CLI_RUNTIME: 'persistent',
  NETEASE_CLI_STATE_DIR: '/tmp/daily-music-route-test-state',
};

function request(pathname, options = {}) {
  const headers = new Headers(options.headers || {});
  if (pathname !== '/health') headers.set('origin', ORIGIN);
  return new Request(`https://gateway.test${pathname}`, { ...options, headers });
}

async function json(response) {
  return { status: response.status, headers: response.headers, body: await response.json() };
}

function cookieValue(response) {
  return String(response.headers.get('set-cookie') || '').split(';', 1)[0];
}

function createHarness(options = {}) {
  let now = 1_000_000;
  const client = options.client || createMockNeteaseClient({
    clock: () => now,
    authSequence: ['pending', 'authorized'],
    account: { id: '99', displayName: 'A349 用户', avatarUrl: 'https://img.example/avatar.jpg' },
    tracks: [{
      id: '42', name: '用户歌曲', artist: 'User Artist', album: '用户专辑',
      duration: 245, artworkUrl: 'https://img.example/42.jpg', lyric: '[00:01.00]用户歌词', playable: true,
    }],
    playlists: [{ id: '7', name: '我的 夜间播放列表', description: '用户写的说明', trackIds: ['42'] }],
  });
  const capabilities = { ...client.getCapabilities(), ...(options.capabilities || {}) };
  const config = loadConfig(ENV, { mode: 'production', officialCapabilities: capabilities });
  const gateway = createGateway({ config, client, clock: () => now, logger: { info() {}, warn() {}, error() {} } });
  return { gateway, client, setNow(value) { now = value; } };
}

async function authenticate(harness) {
  const start = await json(await harness.gateway.handle(request('/api/netease/auth/start', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ locale: 'zh-CN' }),
  })));
  assert.equal(start.status, 200);
  const csrf = start.body.data.csrfToken;
  let cookie = cookieValue({ headers: start.headers });

  const pending = await json(await harness.gateway.handle(request('/api/netease/auth/status', { headers: { cookie } })));
  assert.equal(pending.body.data.status, 'pending');
  cookie = cookieValue({ headers: pending.headers }) || cookie;
  const authorized = await json(await harness.gateway.handle(request('/api/netease/auth/status', { headers: { cookie } })));
  assert.equal(authorized.body.data.status, 'authorized');
  assert.equal(authorized.body.data.account.displayName, 'A349 用户');
  cookie = cookieValue({ headers: authorized.headers }) || cookie;
  return { cookie, csrf };
}

test('health is public, exact, and reveals no configuration', async () => {
  const { gateway } = createHarness();
  for (const pathname of ['/health', '/api/health']) {
    const result = await json(await gateway.handle(request(pathname)));
    assert.equal(result.status, 200);
    assert.deepEqual(result.body, { status: 'ok' });
    assert.deepEqual(Object.keys(result.body), ['status']);
    assert.doesNotMatch(JSON.stringify(result.body), /app|key|origin|session|capabil/i);
  }
});

test('preflight and capability responses use the exact allowed extension origin', async () => {
  const { gateway } = createHarness({ capabilities: { playback: false } });
  const preflight = await gateway.handle(request('/api/netease/session', { method: 'OPTIONS' }));
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), ORIGIN);

  const capabilities = await json(await gateway.handle(request('/api/netease/capabilities')));
  assert.equal(capabilities.status, 200);
  assert.equal(capabilities.body.data.authentication, true);
  assert.equal(capabilities.body.data.search, true);
  assert.equal(capabilities.body.data.playback, false);
  assert.equal(capabilities.headers.get('access-control-allow-origin'), ORIGIN);
});

test('QR authorization creates a sealed session and exposes only UI-safe state', async () => {
  const harness = createHarness();
  const auth = await authenticate(harness);
  const session = await json(await harness.gateway.handle(request('/api/netease/session', { headers: { cookie: auth.cookie } })));
  const serialized = JSON.stringify(session.body);

  assert.equal(session.body.data.authenticated, true);
  assert.equal(session.body.data.account.displayName, 'A349 用户');
  assert.equal(session.body.data.csrfToken, auth.csrf);
  assert.doesNotMatch(serialized, /unit-test-server-key-material|unit-test-app-id|accessToken|authorizationHandle|cookie/i);
});

test('authenticated official contract inspection exposes only bounded command help', async () => {
  const baseClient = createMockNeteaseClient({
    clock: () => 1_000_000,
    authSequence: ['pending', 'authorized'],
    account: { id: '99', displayName: 'A349 用户' },
  });
  const client = Object.freeze({
    ...baseClient,
    async inspectOfficialContract() {
      return {
        commandNames: ['search', 'playlist'],
        lines: ['search song --keyword <text>', 'playlist list'],
      };
    },
  });
  const harness = createHarness({ client });
  const auth = await authenticate(harness);
  const result = await json(await harness.gateway.handle(request('/api/netease/contract', {
    headers: { cookie: auth.cookie },
  })));

  assert.equal(result.status, 200);
  assert.deepEqual(result.body.data.commandNames, ['search', 'playlist']);
  assert.deepEqual(result.body.data.lines, ['search song --keyword <text>', 'playlist list']);
  assert.doesNotMatch(JSON.stringify(result.body), /secret|private|cookie|authorization|runtime|token/i);
});

test('authorization start exposes only the validated official login URL needed by the extension', async () => {
  const baseClient = createMockNeteaseClient({ clock: () => 1_000_000 });
  let receivedInstallationToken = '';
  const client = Object.freeze({
    ...baseClient,
    async startAuth(options) {
      receivedInstallationToken = String(options.installationToken || '');
      const result = await baseClient.startAuth(options);
      return { ...result, authorizationUrl: 'https://163cn.tv/unit-login' };
    },
  });
  const harness = createHarness({ client });
  const start = await json(await harness.gateway.handle(request('/api/netease/auth/start', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ locale: 'en-US', installationToken: 'A'.repeat(43) }),
  })));

  assert.equal(start.status, 200);
  assert.equal(start.body.data.authorizationUrl, 'https://163cn.tv/unit-login');
  assert.equal(receivedInstallationToken, 'A'.repeat(43));
  assert.doesNotMatch(JSON.stringify(start.body), /unit-test-server-key-material|unit-test-app-id|authorizationId/);
});

test('authenticated profile, playlists, liked songs, search, track, lyrics, and playback return normalized data', async () => {
  const harness = createHarness();
  const auth = await authenticate(harness);
  const headers = { cookie: auth.cookie };

  const profile = await json(await harness.gateway.handle(request('/api/netease/profile', { headers })));
  assert.deepEqual(profile.body.data, {
    providerId: 'netease', id: '99', displayName: 'A349 用户',
    avatarUrl: 'https://img.example/avatar.jpg', authenticated: true,
  });

  const playlists = await json(await harness.gateway.handle(request('/api/netease/playlists?limit=20&offset=0', { headers })));
  assert.equal(playlists.body.data.items[0].id, 'netease:7');
  assert.equal(playlists.body.data.items[0].name, '我的 夜间播放列表');

  const detail = await json(await harness.gateway.handle(request('/api/netease/playlists/7', { headers })));
  assert.equal(detail.body.data.playlist.name, '我的 夜间播放列表');
  assert.equal(detail.body.data.tracks[0].id, 'netease:42');

  const liked = await json(await harness.gateway.handle(request('/api/netease/liked?limit=20&offset=0', { headers })));
  assert.equal(liked.body.data.items[0].name, '用户歌曲');

  const search = await json(await harness.gateway.handle(request('/api/netease/search?q=%E7%94%A8%E6%88%B7&type=song&limit=20&offset=0', { headers })));
  assert.equal(search.body.data.items[0].artist, 'User Artist');

  const track = await json(await harness.gateway.handle(request('/api/netease/tracks/42', { headers })));
  assert.equal(track.body.data.album, '用户专辑');
  assert.equal(track.body.data.artworkUrl, 'https://img.example/42.jpg');

  const lyrics = await json(await harness.gateway.handle(request('/api/netease/tracks/42/lyrics', { headers })));
  assert.equal(lyrics.body.data.lyric, '[00:01.00]用户歌词');

  const playback = await json(await harness.gateway.handle(request('/api/netease/tracks/42/playback', { headers })));
  assert.equal(playback.body.data.mediaUrl, 'https://media.example/42.mp3');
  assert.equal(playback.body.data.expiresAt > 1_000_000, true);
});

test('disabled playback fails before returning media while discovery remains available', async () => {
  const harness = createHarness({ capabilities: { playback: false } });
  const auth = await authenticate(harness);
  const playback = await json(await harness.gateway.handle(request('/api/netease/tracks/42/playback', { headers: { cookie: auth.cookie } })));
  const search = await json(await harness.gateway.handle(request('/api/netease/search?q=%E7%94%A8%E6%88%B7', { headers: { cookie: auth.cookie } })));

  assert.equal(playback.status, 501);
  assert.equal(playback.body.error.code, 'CAPABILITY_UNAVAILABLE');
  assert.equal(search.status, 200);
  assert.equal(search.body.data.items[0].name, '用户歌曲');
});

test('logout requires CSRF, clears the cookie, and leaves the next session signed out', async () => {
  const harness = createHarness();
  const auth = await authenticate(harness);
  const denied = await json(await harness.gateway.handle(request('/api/netease/logout', {
    method: 'POST', headers: { cookie: auth.cookie },
  })));
  assert.equal(denied.status, 403);
  assert.equal(denied.body.error.code, 'CSRF_INVALID');

  const logout = await json(await harness.gateway.handle(request('/api/netease/logout', {
    method: 'POST', headers: { cookie: auth.cookie, 'x-mineradio-csrf': auth.csrf },
  })));
  assert.equal(logout.status, 200);
  assert.equal(logout.body.data.authenticated, false);
  assert.match(logout.headers.get('set-cookie'), /Max-Age=0/);
});

test('unknown routes, wrong methods, arbitrary proxy URLs, and malformed IDs fail closed', async () => {
  const { gateway } = createHarness();
  const unknown = await json(await gateway.handle(request('/api/netease/unknown')));
  const method = await json(await gateway.handle(request('/api/netease/profile', { method: 'POST' })));
  const proxy = await json(await gateway.handle(request('/proxy?url=https://example.com')));
  const malformed = await json(await gateway.handle(request('/api/netease/tracks/..%2Fsecret')));

  assert.equal(unknown.status, 404);
  assert.equal(method.status, 405);
  assert.equal(proxy.status, 404);
  assert.equal(malformed.status, 400);
  assert.doesNotMatch(JSON.stringify([unknown.body, method.body, proxy.body, malformed.body]), /stack|unit-test-server-key-material/i);
});

test('the production official-client boundary is network-free and unavailable without a verified transport', async () => {
  const client = createNeteaseClient();

  assert.equal(client.getCapabilities().search, false);
  assert.equal(client.getCapabilities().playback, false);
  await assert.rejects(client.search({ query: '用户' }), (error) => error.code === 'CAPABILITY_UNAVAILABLE' && error.status === 501);
});
