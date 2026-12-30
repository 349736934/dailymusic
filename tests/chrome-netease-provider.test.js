'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
function read(file) { return fs.readFileSync(path.join(root, file), 'utf8'); }

function createHarness(options = {}) {
  const calls = [];
  const permissionCalls = [];
  let offline = options.offline === true;
  let session = options.session || { authenticated: false, account: null };
  const authSequence = Array.isArray(options.authSequence) ? options.authSequence.slice() : null;
  const capabilities = Object.assign({
    authentication: true, profile: true, search: true, playlists: true,
    playlistDetails: true, likedSongs: true, lyrics: true, artwork: true,
    trackMetadata: true, playback: false,
  }, options.capabilities || {});
  const config = options.config || {
    version: '1.4.0',
    netease: { enabled: true, gatewayConfigured: true, gatewayUrl: 'https://api.example.com', gatewayOrigin: 'https://api.example.com', optionalOriginPattern: 'https://api.example.com/*' },
  };
  const responses = Object.assign({
    getCapabilities: capabilities,
    getSession: session,
    getProfile: { id: '99', displayName: '网易用户', avatarUrl: 'https://img.example/avatar.jpg', authenticated: true },
    getPlaylists: { items: [{ id: 'netease:7', name: '我的列表', description: '用户说明' }], total: 1, hasMore: false },
    getPlaylist: { playlist: { id: 'netease:7', name: '我的列表' }, tracks: [{ id: 'netease:42', name: '用户歌曲', artist: 'User Artist', album: '用户专辑', artworkUrl: 'https://img.example/42.jpg', playable: false }] },
    getLikedSongs: { items: [{ id: 'netease:42', name: '用户歌曲', artist: 'User Artist', album: '用户专辑' }], total: 1, hasMore: false },
    search: { items: [{ id: 'netease:42', name: '用户歌曲', artist: 'User Artist', album: '用户专辑' }], total: 1, hasMore: false },
    getTrack: { id: 'netease:42', name: '用户歌曲', artist: 'User Artist', album: '用户专辑', artworkUrl: 'https://img.example/42.jpg', playable: false },
    getLyrics: { trackId: 'netease:42', lyric: '[00:01.00]用户歌词' },
    getPlayback: { trackId: 'netease:42', mediaUrl: 'https://media.example/42.mp3', expiresAt: Date.now() + 100000 },
    startAuth: { status: 'pending', qrImageDataUrl: 'data:image/svg+xml,mock', expiresAt: Date.now() + 100000 },
    checkAuth: { status: 'authorized', account: { id: '99', displayName: '网易用户', avatarUrl: '' } },
    inspectOfficialContract: { commandNames: ['search', 'playlist'], lines: ['search song', 'playlist list'] },
    logout: { authenticated: false },
  }, options.responses || {});
  const chrome = {
    permissions: {
      request(details) {
        permissionCalls.push(details);
        return Promise.resolve(options.permissionGranted !== false);
      },
    },
    runtime: {
    lastError: null,
    sendMessage(message, callback) {
      calls.push(message);
      if (options.intercept && options.intercept(message, callback)) return;
      if (message.type === 'provider:get-config') return callback({ ok: true, data: config });
      if (message.type === 'provider:request-permission') return callback({ ok: true, data: { granted: options.permissionGranted !== false } });
      if (message.type === 'netease:request') {
        if (options.permissionRequired) return callback({ ok: false, error: { code: 'PERMISSION_REQUIRED', message: 'permission required' } });
        if (offline) return callback({ ok: false, error: { code: 'GATEWAY_OFFLINE', message: 'offline', retryable: true } });
        if (message.operation === 'getSession') session = responses.getSession;
        if (message.operation === 'checkAuth' && authSequence && authSequence.length) {
          return callback({ ok: true, data: authSequence.shift() });
        }
        return callback({ ok: true, data: responses[message.operation] });
      }
      if (message.type === 'provider:request' && message.providerId === 'netease') {
        if (options.permissionRequired) return callback({ ok: false, error: { code: 'PERMISSION_REQUIRED', message: 'permission required' } });
        if (offline) return callback({ ok: false, error: { code: 'GATEWAY_OFFLINE', message: 'offline', retryable: true } });
        if (message.operation === 'getSession') session = responses.getSession;
        if (message.operation === 'checkAuth' && authSequence && authSequence.length) {
          return callback({ ok: true, data: authSequence.shift() });
        }
        return callback({ ok: true, data: responses[message.operation] });
      }
      callback({ ok: false, error: { code: 'UNKNOWN', message: 'unknown' } });
    },
    },
  };
  const storage = options.storage || new Map();
  const window = {
    crypto: {
      getRandomValues(bytes) {
        for (let index = 0; index < bytes.length; index += 1) bytes[index] = (index * 17 + 29) & 255;
        return bytes;
      },
    },
    localStorage: {
      getItem(key) { return storage.has(key) ? storage.get(key) : null; },
      setItem(key, value) { storage.set(key, String(value)); },
    },
    btoa(value) { return Buffer.from(value, 'binary').toString('base64'); },
  };
  const context = vm.createContext({
    Map, Object, Promise, String, console, chrome, window,
    clearTimeout,
    setTimeout: (callback, delay) => {
      // Compress QR polling only; do not turn the worker's network deadline into zero.
      const timer = setTimeout(callback, delay >= 15000 ? delay : 0);
      if (delay >= 15000) timer.unref();
      return timer;
    },
  });
  for (const file of [
    'chrome-extension-src/providers/models.js',
    'chrome-extension-src/providers/music-provider.js',
    'chrome-extension-src/providers/provider-auth-state.js',
    'chrome-extension-src/providers/gateway-client.js',
    'chrome-extension-src/providers/netease-music-provider.js',
  ]) {
    if (fs.existsSync(path.join(root, file))) vm.runInContext(read(file), context, { filename: file });
  }
  return {
    calls,
    permissionCalls,
    provider: window.NeteaseMusicProvider,
    registry: window.MineRadioMusicProviders,
    storage,
    setOffline(value) { offline = value === true; },
    window,
  };
}

function operations(calls) {
  return calls.filter((call) => call.type === 'netease:request' || (call.type === 'provider:request' && call.providerId === 'netease')).map((call) => call.operation);
}

test('NetEase uses only provider-scoped transport while preserving its operation envelope', async () => {
  const harness = createHarness();
  await harness.provider.initialize();

  assert.deepEqual(operations(harness.calls), ['getCapabilities', 'getSession']);
  assert.equal(harness.calls.some((call) => call.type === 'netease:request'), false);
  assert.equal(harness.calls.filter((call) => call.type === 'provider:request').every((call) => call.providerId === 'netease'), true);
});

test('unconfigured NetEase initializes truthfully without permission or gateway traffic', async () => {
  const harness = createHarness({ config: { version: '1.4.0', netease: { enabled: false, gatewayConfigured: false, gatewayUrl: '', gatewayOrigin: '' } } });
  await harness.provider.initialize();
  assert.equal(harness.provider.getState().status, 'unconfigured');
  assert.equal(harness.provider.getState().authenticated, false);
  assert.deepEqual(operations(harness.calls), []);
  assert.equal(harness.calls.some((call) => call.type === 'provider:request-permission'), false);
});

test('initialization is deduplicated and permission/offline errors do not block the registry', async () => {
  const harness = createHarness({ offline: true });
  const first = harness.provider.initialize();
  const second = harness.provider.initialize();
  assert.equal(first, second);
  await first;
  assert.equal(harness.provider.getState().status, 'offline');
  assert.equal(harness.registry.get('netease').id, 'netease');
});

test('configured QR login remains discoverable before optional gateway permission is granted', async () => {
  const harness = createHarness({ permissionRequired: true });

  await harness.provider.initialize();

  assert.equal(harness.provider.getState().status, 'permission_required');
  assert.equal(harness.provider.getCapabilities().authentication, true);
  assert.equal(harness.provider.getCapabilities().canLogin, true);
  assert.equal(harness.provider.getCapabilities().supportsQrLogin, true);
});

test('a configured gateway with authentication disabled reports unavailable without requesting a session', async () => {
  const harness = createHarness({ capabilities: { authentication: false } });

  await harness.provider.initialize();

  assert.equal(harness.provider.getState().status, 'unavailable');
  assert.equal(harness.provider.getState().authenticated, false);
  assert.deepEqual(operations(harness.calls), ['getCapabilities']);
});

test('authenticated discovery normalizes records while preserving user content exactly', async () => {
  const harness = createHarness({ session: { authenticated: true, account: { id: '99', displayName: '网易用户', avatarUrl: '' } } });
  await harness.provider.initialize();
  assert.equal(harness.provider.getState().authenticated, true);
  assert.equal(harness.provider.getCapabilities().canLoadLibrary, true);
  assert.equal(harness.provider.getCapabilities().supportsQrLogin, true);
  assert.equal(harness.provider.getCapabilities().requiresServer, true);
  assert.equal((await harness.provider.getLibrary()).tracks[0].id, 'netease:42');
  assert.equal((await harness.provider.getProfile()).displayName, '网易用户');
  assert.equal((await harness.provider.getPlaylists()).items[0].id, 'netease:7');
  assert.equal((await harness.provider.getPlaylist('netease:7')).tracks[0].name, '用户歌曲');
  assert.equal((await harness.provider.getLikedSongs()).items[0].artist, 'User Artist');
  assert.equal((await harness.provider.search('用户')).items[0].album, '用户专辑');
  assert.equal((await harness.provider.getTrack('netease:42')).artworkUrl, 'https://img.example/42.jpg');
  assert.equal((await harness.provider.getLyrics('netease:42')).lyric, '[00:01.00]用户歌词');
});

test('an authenticated provider publishes offline state when a later gateway read fails', async () => {
  const harness = createHarness({
    session: { authenticated: true, account: { id: '99', displayName: '网易用户', avatarUrl: '' } },
  });
  await harness.provider.initialize();
  harness.setOffline(true);
  await assert.rejects(harness.provider.search('用户'), (error) => error.code === 'GATEWAY_OFFLINE');
  assert.equal(harness.provider.getState().status, 'offline');
  assert.equal(harness.provider.getState().errorCode, 'GATEWAY_OFFLINE');
});

test('playback rejects before a gateway request when capability is false', async () => {
  const harness = createHarness({ capabilities: { playback: false } });
  await harness.provider.initialize();
  const before = operations(harness.calls).length;
  await assert.rejects(harness.provider.play({ id: 'netease:42' }), (error) => error.code === 'CAPABILITY_UNAVAILABLE');
  assert.equal(operations(harness.calls).length, before);
});

test('enabled playback returns one time-limited normalized media record', async () => {
  const harness = createHarness({ capabilities: { playback: true } });
  await harness.provider.initialize();
  const result = await harness.provider.play({ id: 'netease:42', name: '用户歌曲', artist: 'User Artist' });
  assert.equal(result.id, 'netease:42');
  assert.equal(result.name, '用户歌曲');
  assert.equal(result.mediaUrl, 'https://media.example/42.mp3');
  assert.equal(result.localUrl, 'https://media.example/42.mp3');
  assert.equal(result.playable, true);
  assert.equal(operations(harness.calls).at(-1), 'getPlayback');
});

test('login requests permission from a user action, exposes QR-safe state, then authenticates', async () => {
  const harness = createHarness();
  await harness.provider.initialize();
  const pending = await harness.provider.login({ locale: 'zh-CN' });
  assert.equal(pending.status, 'pending');
  assert.equal(Object.hasOwn(pending, 'authorizationPageOpened'), false);
  assert.match(pending.qrImageDataUrl, /^data:image\/svg\+xml/);
  await new Promise((resolve) => setTimeout(resolve, 15));
  assert.equal(harness.provider.getState().authenticated, true);
  assert.equal(harness.provider.getState().account.displayName, '网易用户');
  assert.deepEqual(Array.from(harness.provider.getState().officialContract.commandNames), ['search', 'playlist']);
  assert.ok(operations(harness.calls).includes('inspectOfficialContract'));
  assert.equal(JSON.stringify(harness.permissionCalls), JSON.stringify([{ origins: ['https://api.example.com/*'] }]));
  assert.equal(harness.calls.some((call) => call.type === 'provider:request-permission'), false);
});

test('QR retries reuse one opaque per-installation device token without publishing it in provider state', async () => {
  const first = createHarness();
  await first.provider.initialize();
  await first.provider.login({ locale: 'en-US' });
  const firstStart = first.calls.find((call) => call.type === 'provider:request' && call.operation === 'startAuth');
  assert.match(firstStart.params.installationToken, /^[A-Za-z0-9_-]{43}$/);
  assert.doesNotMatch(JSON.stringify(first.provider.getState()), new RegExp(firstStart.params.installationToken));

  const reloaded = createHarness({ storage: first.storage });
  await reloaded.provider.initialize();
  await reloaded.provider.login({ locale: 'zh-CN' });
  const secondStart = reloaded.calls.find((call) => call.type === 'provider:request' && call.operation === 'startAuth');
  assert.equal(secondStart.params.installationToken, firstStart.params.installationToken);
});

test('QR polling publishes scanned before authorized without mutating playback state', async () => {
  const harness = createHarness({
    authSequence: [
      { status: 'scanned' },
      { status: 'authorized', account: null },
    ],
  });
  const playback = Object.freeze({ src: 'blob:local-track', currentTime: 47.25, queueId: 'local:track', preset: 8, caption: 'kept', lyric: 'kept' });
  harness.window.__playbackSentinel = playback;
  const statuses = [];
  harness.provider.subscribe((state) => statuses.push(state.status));
  await harness.provider.initialize();

  await harness.provider.login({ locale: 'en-US' });
  await new Promise((resolve) => setTimeout(resolve, 25));

  assert.ok(statuses.includes('scanned'));
  assert.equal(harness.provider.getState().status, 'authenticated');
  assert.equal(harness.provider.getState().authenticated, true);
  assert.equal(harness.window.__playbackSentinel, playback);
});

test('authenticated session restoration does not mutate player, queue, visuals, lyrics, or captions', async () => {
  const harness = createHarness({
    session: { authenticated: true, account: { id: '99', displayName: '网易用户', avatarUrl: '' } },
  });
  const playback = Object.freeze({ src: 'blob:local-track', currentTime: 83.5, queueId: 'local:track', preset: 6, caption: 'kept', lyric: 'kept', customization: 'kept' });
  harness.window.__playbackSentinel = playback;

  await harness.provider.initialize();
  await new Promise((resolve) => setTimeout(resolve, 10));

  assert.equal(harness.provider.getState().status, 'authenticated');
  assert.deepEqual(Array.from(harness.provider.getState().officialContract.commandNames), ['search', 'playlist']);
  assert.equal(harness.window.__playbackSentinel, playback);
  assert.equal(operations(harness.calls).includes('getPlayback'), false);
});

test('expired and failed QR states stop polling and clear the QR image', async () => {
  for (const terminal of ['expired', 'failed']) {
    const harness = createHarness({ authSequence: [{ status: terminal }] });
    await harness.provider.initialize();
    await harness.provider.login({ locale: 'en-US' });
    await new Promise((resolve) => setTimeout(resolve, 15));

    assert.equal(harness.provider.getState().status, terminal);
    assert.equal(harness.provider.getState().qrImageDataUrl, '');
    assert.equal(operations(harness.calls).filter((operation) => operation === 'checkAuth').length, 1);
  }
});

test('confirmed phone authorization advances one attempt through profile to connected', async () => {
  const harness = createHarness({ authSequence: [
    { status: 'scanned' },
    { status: 'confirmed' },
    { status: 'authorized', account: { id: '99', displayName: '用户' } },
  ] });
  const phases = [];
  harness.provider.subscribe((state) => phases.push([state.authPhase, state.authAttemptId]));
  await harness.provider.initialize();
  const pending = await harness.provider.login();
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(harness.provider.getState().authPhase, 'connected');
  const attemptPhases = phases.filter((entry) => entry[1] === pending.authAttemptId).map((entry) => entry[0]);
  for (const phase of ['requesting-login', 'qr-generating', 'qr-ready', 'waiting-for-scan', 'scanned', 'waiting-for-phone-confirmation', 'authorized', 'loading-profile', 'connected']) {
    assert.ok(attemptPhases.includes(phase), `missing ${phase}`);
  }
  assert.equal(operations(harness.calls).filter((operation) => operation === 'startAuth').length, 1);
});

test('a cancelled QR request cannot republish its image or begin polling', async () => {
  let reply;
  const harness = createHarness({ intercept(message, callback) {
    if (message.operation !== 'startAuth') return false;
    reply = callback;
    return true;
  } });
  await harness.provider.initialize();
  const login = harness.provider.login();
  for (let i = 0; i < 20 && !reply; i++) await Promise.resolve();
  assert.equal(typeof reply, 'function');
  assert.equal(typeof harness.provider.cancelLogin, 'function');
  harness.provider.cancelLogin();
  reply({ ok: true, data: { qrImageDataUrl: 'data:image/svg+xml,stale', expiresAt: Date.now() + 10000 } });
  await login;
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(harness.provider.getState().authPhase, 'logged-out');
  assert.equal(harness.provider.getState().qrImageDataUrl, '');
  assert.equal(operations(harness.calls).includes('checkAuth'), false);
});

test('concurrent login clicks share one request and one polling owner', async () => {
  let reply;
  const harness = createHarness({ intercept(message, callback) {
    if (message.operation !== 'startAuth') return false;
    reply = callback;
    return true;
  } });
  await harness.provider.initialize();
  const first = harness.provider.login();
  const second = harness.provider.login();
  assert.equal(first, second);
  for (let i = 0; i < 20 && !reply; i++) await Promise.resolve();
  reply({ ok: true, data: { qrImageDataUrl: 'data:image/svg+xml,current', expiresAt: Date.now() + 10000 } });
  await Promise.all([first, second]);
  await new Promise((resolve) => setTimeout(resolve, 15));
  assert.equal(operations(harness.calls).filter((operation) => operation === 'startAuth').length, 1);
  assert.equal(operations(harness.calls).filter((operation) => operation === 'checkAuth').length, 1);
  assert.equal(harness.provider.getState().authPhase, 'connected');
});

test('a lagging pending response does not reset the phone-confirmation state', async () => {
  let pendingReply;
  let checks = 0;
  const harness = createHarness({ intercept(message, callback) {
    if (message.operation !== 'checkAuth') return false;
    checks += 1;
    if (checks === 1) callback({ ok: true, data: { status: 'scanned' } });
    else if (checks === 2) callback({ ok: true, data: { status: 'pending' } });
    else pendingReply = callback;
    return true;
  } });
  await harness.provider.initialize();
  await harness.provider.login();
  await new Promise((resolve) => setTimeout(resolve, 15));
  assert.equal(harness.provider.getState().authPhase, 'waiting-for-phone-confirmation');
  assert.equal(harness.provider.getState().status, 'scanned');
  harness.provider.cancelLogin();
  pendingReply({ ok: true, data: { status: 'authorized', account: { id: 'stale', displayName: 'Old account' } } });
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(harness.provider.getState().authenticated, false);
  assert.equal(harness.provider.getState().account, null);
});

test('an incomplete QR response fails instead of starting an unbounded empty QR poll', async () => {
  const harness = createHarness({ responses: { startAuth: { status: 'pending' } } });
  await harness.provider.initialize();
  await assert.rejects(harness.provider.login(), { code: 'AUTHORIZATION_INVALID' });
  assert.equal(harness.provider.getState().authPhase, 'failed');
  assert.equal(harness.provider.getState().qrImageDataUrl, '');
  assert.equal(operations(harness.calls).includes('checkAuth'), false);
});

test('an expired content request invalidates the same auth attempt without inventing a profile', async () => {
  const harness = createHarness({ session: { authenticated: true, account: null }, intercept(message, callback) {
    if (message.operation !== 'search') return false;
    callback({ ok: false, error: { code: 'AUTHENTICATION_REQUIRED' } });
    return true;
  } });
  await harness.provider.initialize();
  assert.equal(harness.provider.getState().account, null);
  await assert.rejects(harness.provider.search('user query'), { code: 'AUTHENTICATION_REQUIRED' });
  assert.equal(harness.provider.getState().authPhase, 'logged-out');
  assert.equal(harness.provider.getState().authenticated, false);
  assert.equal(harness.provider.getState().officialContract, null);
});

test('a late rejected content request cannot sign out a newer login attempt', async () => {
  let rejectOld;
  const harness = createHarness({ session: { authenticated: true, account: { id: 'old' } }, intercept(message, callback) {
    if (message.operation !== 'search') return false;
    rejectOld = callback;
    return true;
  } });
  await harness.provider.initialize();
  const search = harness.provider.search('old');
  await harness.provider.logout();
  await harness.provider.login();
  await new Promise((resolve) => setTimeout(resolve, 15));
  rejectOld({ ok: false, error: { code: 'AUTHENTICATION_REQUIRED' } });
  await assert.rejects(search, { code: 'AUTHENTICATION_REQUIRED' });
  assert.equal(harness.provider.getState().authPhase, 'connected');
  assert.equal(harness.provider.getState().authenticated, true);
});

test('cancel-login cannot replace explicit logout of a connected account', async () => {
  const harness = createHarness({ session: { authenticated: true, account: { id: '99' } } });
  await harness.provider.initialize();
  const before = harness.provider.getState();
  harness.provider.cancelLogin();
  assert.equal(harness.provider.getState().authAttemptId, before.authAttemptId);
  assert.equal(harness.provider.getState().authenticated, true);
});
