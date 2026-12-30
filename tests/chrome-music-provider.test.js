'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const REQUIRED_METHODS = ['initialize', 'search', 'getLibrary', 'getPlaylists', 'getTrack', 'play', 'getArtwork'];
const OPTIONAL_METHODS = ['getPlaylist', 'getLikedSongs', 'getLyrics', 'login', 'logout'];

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), 'utf8');
}

function createProviderHarness() {
  const tracks = [
    { id: 'local:one', localFileId: 'one', name: 'Untranslated Song', artist: 'User Artist', cover: 'blob:cover-one' },
  ];
  const playlists = [{ id: 'user-list', name: 'Ryan 的列表', trackIds: ['one'] }];
  const calls = [];
  const window = {
    __MINERADIO_LOCAL_EDITION__: true,
    MineradioLocal: {
      async listTracks(requestPermission) {
        calls.push(['listTracks', requestPermission]);
        return { ok: true, count: tracks.length, tracks: tracks.slice(), missingCount: 0 };
      },
      async listPlaylists() {
        calls.push(['listPlaylists']);
        return playlists.slice();
      },
      async getTrack(id) {
        calls.push(['getTrack', id]);
        return tracks.find((track) => track.localFileId === String(id).replace(/^local:/, '')) || null;
      },
    },
  };
  const context = vm.createContext({ console, Map, Object, Promise, String, window });
  vm.runInContext(read('chrome-extension-src/providers/models.js'), context);
  vm.runInContext(read('chrome-extension-src/providers/music-provider.js'), context);
  vm.runInContext(read('chrome-extension-src/providers/local-music-provider.js'), context);
  return { calls, playlists, registry: window.MineRadioMusicProviders, tracks };
}

test('the registry activates exactly one complete LocalMusicProvider', async () => {
  const { registry } = createProviderHarness();
  await registry.ready();
  const provider = registry.getActive();

  assert.equal(provider.id, 'local');
  assert.deepEqual(Array.from(registry.list()), ['local']);
  for (const method of REQUIRED_METHODS) assert.equal(typeof provider[method], 'function', method);
  for (const method of OPTIONAL_METHODS) assert.equal(typeof provider[method], 'function', method);
  const state = registry.getState();
  assert.equal(state.activeMusicProvider, 'local');
  assert.equal(state.isLocalEdition, true);
  assert.equal(state.authenticated, false);
  assert.equal(state.requiresAuthentication, false);
  assert.equal(state.hasLocalLibrary, true);
  assert.equal(state.hasLocalTracks, true);
  assert.equal(state.capabilities.playback, true);
  assert.equal(state.capabilities.canLoadLibrary, true);
  assert.equal(state.capabilities.canResolvePlayback, true);
  assert.equal(state.capabilities.authentication, false);
  assert.equal(registry.supports('local', 'playback'), true);
  assert.equal(registry.supports('local', 'authentication'), false);
  assert.deepEqual(Array.from(registry.listDescriptors(), (item) => item.id), ['local']);
});

test('the local provider delegates library, search, track, playback and artwork without changing user content', async () => {
  const { registry, tracks, playlists } = createProviderHarness();
  await registry.ready();
  const provider = registry.getActive();

  const library = await provider.getLibrary();
  assert.equal(library.count, 1);
  assert.equal(library.tracks[0].id, 'local:one');
  assert.equal(library.tracks[0].name, 'Untranslated Song');
  const providerPlaylists = await provider.getPlaylists();
  assert.equal(providerPlaylists[0].id, 'local:user-list');
  assert.equal(providerPlaylists[0].name, playlists[0].name);
  const results = await provider.search('USER artist');
  assert.equal(results[0].name, tracks[0].name);
  assert.equal((await provider.getTrack('local:one')).name, 'Untranslated Song');
  assert.equal((await provider.play({ id: 'local:one' })).artist, 'User Artist');
  assert.equal(await provider.getArtwork(tracks[0]), 'blob:cover-one');
  await assert.rejects(provider.getLikedSongs(), (error) => error.code === 'CAPABILITY_UNAVAILABLE' && error.capability === 'likedSongs');
});

test('the provider boundary is local-only and keeps Manifest V3 permission-free', () => {
  const source = [
    read('chrome-extension-src/providers/models.js'),
    read('chrome-extension-src/providers/music-provider.js'),
    read('chrome-extension-src/providers/local-music-provider.js'),
  ].join('\n');
  const manifest = JSON.parse(read('chrome-extension-src/manifest.json'));

  assert.doesNotMatch(source, /NeteaseMusicProvider|QishuiMusicProvider|SpotifyMusicProvider/);
  assert.doesNotMatch(source, /https?:\/\/|\/api\/|launchWebAuthFlow|accounts\./i);
  assert.equal(manifest.permissions, undefined);
  assert.equal(manifest.host_permissions, undefined);
});

test('the generated-build validator audits Local, gateway NetEase/Spotify, and network-free QQ/Qishui boundaries', () => {
  const build = read('scripts/build-chrome-extension.js');
  assert.match(build, /providers\/music-provider\.js/);
  assert.match(build, /providers\/local-music-provider\.js/);
  assert.match(build, /Generated provider boundary/);
  assert.match(build, /providerIds:\s*\['local', 'netease', 'spotify', 'qq', 'kugou', 'qishui'\]/);
  assert.match(build, /providers\/spotify-music-provider\.js/);
  assert.match(build, /generatedProviderSource/);
  assert.match(build, /NeteaseCloudMusicApi/);
  assert.match(build, /qishui\\\.com/);
});

test('registry validation rejects incomplete or duplicate providers', () => {
  const window = { __MINERADIO_LOCAL_EDITION__: true };
  const context = vm.createContext({ console, Map, Object, Promise, String, window });
  vm.runInContext(read('chrome-extension-src/providers/models.js'), context);
  vm.runInContext(read('chrome-extension-src/providers/music-provider.js'), context);
  const registry = window.MineRadioMusicProviders;

  assert.throws(() => registry.register({ id: 'broken' }), /initialize/);
  const provider = Object.fromEntries(REQUIRED_METHODS.map((method) => [method, async () => null]));
  provider.id = 'complete';
  registry.register(provider);
  assert.throws(() => registry.register(provider), /already registered/);
});
