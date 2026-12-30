'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

function harness(options = {}) {
  const calls = [];
  const permissionCalls = [];
  const configured = options.configured !== false;
  const providerConfig = {
    version: '1.5.2',
    providers: {
      spotify: configured ? {
        id: 'spotify', enabled: true, networkEnabled: true, gatewayConfigured: true,
        gatewayUrl: 'https://spotify-gateway.example', gatewayOrigin: 'https://spotify-gateway.example',
        optionalOriginPattern: 'https://spotify-gateway.example/*', authMode: 'oauth',
      } : { id: 'spotify', enabled: false, networkEnabled: false, gatewayConfigured: false, gatewayUrl: '', optionalOriginPattern: '', authMode: 'oauth' },
    },
  };
  const capabilities = Object.assign({
    authentication: true, profile: true, search: true, playlists: true,
    playlistDetails: true, savedTracks: true, playback: false, lyrics: false,
  }, options.capabilities || {});
  const responses = {
    getCapabilities: capabilities,
    getSession: options.session || { authenticated: false, account: null },
    getProfile: { id: 'stable-account', displayName: '用户 Display', avatarUrl: '', authenticated: true },
    search: { items: [{ id: 'spotify:track1', name: '用户 Song', artist: 'Artist', album: '用户 Album', playable: false }], total: 1, limit: 5, offset: 0 },
    getPlaylists: { items: [{ id: 'spotify:playlist1', name: '我的 Playlist', description: '用户 Description' }], total: 1 },
    getPlaylist: { playlist: { id: 'spotify:playlist1', name: '我的 Playlist' }, tracks: [] },
    getSavedTracks: { items: [{ id: 'spotify:track1', name: '用户 Song', artist: 'Artist', playable: false }], total: 1 },
    logout: { authenticated: false },
  };
  Object.assign(responses, options.responses || {});
  const chrome = {
    permissions: {
      contains(details) { permissionCalls.push(['contains', details]); return Promise.resolve(options.permissionGranted !== false); },
      request(details) { permissionCalls.push(['request', details]); return Promise.resolve(options.permissionGranted !== false); },
    },
    runtime: {
      lastError: null,
      sendMessage(message, callback) {
        calls.push(message);
        if (message.type === 'provider:get-config') return callback({ ok: true, data: providerConfig });
        if (message.type === 'provider:begin-oauth') {
          if (options.oauthError) return callback({ ok: false, error: { code: options.oauthError, message: 'OAuth failed' } });
          return callback({ ok: true, data: { authenticated: true, account: responses.getProfile } });
        }
        if (message.type === 'provider:request') {
          const errorCode = options.errors && options.errors[message.operation];
          if (errorCode) return callback({ ok: false, error: { code: errorCode, message: 'Session is no longer valid' } });
          return callback({ ok: true, data: responses[message.operation] });
        }
        callback({ ok: false, error: { code: 'UNKNOWN', message: 'Unknown request' } });
      },
    },
  };
  const window = { chrome };
  const context = vm.createContext({ Error, Map, Object, Promise, String, console, chrome, window, setTimeout, clearTimeout });
  for (const file of [
    'chrome-extension-src/providers/models.js',
    'chrome-extension-src/providers/music-provider.js',
    'chrome-extension-src/providers/gateway-client.js',
    'chrome-extension-src/providers/spotify-music-provider.js',
  ]) vm.runInContext(read(file), context, { filename: file });
  return { calls, permissionCalls, provider: window.SpotifyMusicProvider, registry: window.MineRadioMusicProviders };
}

function operations(calls) {
  return calls.filter((item) => item.type === 'provider:request' && item.providerId === 'spotify').map((item) => item.operation);
}

test('read-only Spotify playlist details preserve pagination instead of silently truncating at page one', async () => {
  const h = harness({ responses: { getPlaylist: { playlist: { id: 'playlist1' }, tracks: [{ id: 'track1' }], total: 3 } } });
  await h.provider.initialize();
  await h.provider.login();
  const first = await h.provider.getPlaylist('playlist1', { offset: 0, limit: 1 });
  assert.equal(first.hasMore, true);
  assert.equal(first.nextOffset, 1);
  const last = await h.provider.getPlaylist('playlist1', { offset: 2, limit: 1 });
  assert.equal(last.hasMore, false);
  assert.equal(last.nextOffset, 3);
});

test('unconfigured Spotify registers a polished zero-network state', async () => {
  const h = harness({ configured: false });
  const state = await h.provider.initialize();
  assert.equal(state.status, 'unconfigured');
  assert.equal(state.authenticated, false);
  assert.equal(Object.values(h.provider.getCapabilities()).some(Boolean), false);
  assert.deepEqual(operations(h.calls), []);
  assert.equal(h.permissionCalls.length, 0);
  assert.equal(h.calls.some((call) => call.type === 'provider:begin-oauth'), false);
});

test('configured initialization restores a safe signed-out or authenticated session without prompting', async () => {
  const signedOut = harness();
  assert.equal((await signedOut.provider.initialize()).status, 'signed_out');
  assert.deepEqual(operations(signedOut.calls), ['getCapabilities', 'getSession']);
  assert.equal(signedOut.permissionCalls.some(([kind]) => kind === 'request'), false);

  const signedIn = harness({ session: { authenticated: true, account: { id: 'stable-account', displayName: '用户 Display', avatarUrl: '' } } });
  const state = await signedIn.provider.initialize();
  assert.equal(state.authenticated, true);
  assert.equal(state.account.displayName, '用户 Display');
});

test('OAuth starts only from login, after the exact gateway permission is granted', async () => {
  const h = harness();
  await h.provider.initialize();
  assert.equal(h.calls.some((call) => call.type === 'provider:begin-oauth'), false);
  const state = await h.provider.login();
  assert.equal(state.authenticated, true);
  assert.equal(state.account.displayName, '用户 Display');
  assert.deepEqual(JSON.parse(JSON.stringify(h.permissionCalls.at(-1))), ['request', { origins: ['https://spotify-gateway.example/*'] }]);
  assert.deepEqual(JSON.parse(JSON.stringify(h.calls.at(-1))), { type: 'provider:begin-oauth', providerId: 'spotify' });
});

test('read-only discovery normalizes records and preserves user content byte-for-byte', async () => {
  const h = harness({ session: { authenticated: true, account: { id: 'stable-account', displayName: '用户 Display' } } });
  await h.provider.initialize();
  assert.equal((await h.provider.getProfile()).displayName, '用户 Display');
  assert.equal((await h.provider.search('用户')).items[0].name, '用户 Song');
  assert.equal((await h.provider.getPlaylists()).items[0].name, '我的 Playlist');
  assert.deepEqual((await h.provider.getPlaylist('spotify:playlist1')).tracks, []);
  assert.equal((await h.provider.getLikedSongs()).items[0].album, '');
});

test('Spotify playback, lyrics, SDK, and remote scripts remain unavailable', async () => {
  const h = harness();
  await h.provider.initialize();
  assert.equal(h.provider.getCapabilities().playback, false);
  assert.equal(h.provider.getCapabilities().lyrics, false);
  await assert.rejects(h.provider.play({ id: 'spotify:track1' }), (error) => error.code === 'CAPABILITY_UNAVAILABLE');
  const source = await h.provider.resolvePlayback({ id: 'spotify:track1' });
  assert.equal(source.mode, 'unavailable');
  assert.equal(operations(h.calls).includes('getPlayback'), false);
});

test('logout clears only Spotify provider state through its fixed route', async () => {
  const h = harness({ session: { authenticated: true, account: { id: 'stable-account', displayName: 'User' } } });
  await h.provider.initialize();
  const state = await h.provider.logout();
  assert.equal(state.status, 'signed_out');
  assert.equal(state.authenticated, false);
  assert.equal(operations(h.calls).at(-1), 'logout');
  assert.equal(h.registry.get('spotify').id, 'spotify');
});

test('revoked gateway session returns Spotify to signed out without affecting other providers', async () => {
  const h = harness({
    session: { authenticated: true, account: { id: 'stable-account', displayName: 'User' } },
    errors: { getProfile: 'SESSION_REQUIRED' },
  });
  await h.provider.initialize();
  await assert.rejects(h.provider.getProfile(), (error) => error.code === 'SESSION_REQUIRED');
  assert.equal(h.provider.getState().status, 'signed_out');
  assert.equal(h.provider.getState().authenticated, false);
  assert.equal(h.provider.getState().account, null);
});
