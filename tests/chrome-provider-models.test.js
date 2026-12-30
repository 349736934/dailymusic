'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');

function loadModels() {
  const window = {};
  const context = vm.createContext({ Error, Object, String, Array, Number, Boolean, window });
  vm.runInContext(fs.readFileSync(path.join(root, 'chrome-extension-src/providers/models.js'), 'utf8'), context);
  return window.MineRadioProviderModels;
}

test('full-byte playback validation requires explicit per-source authorization', () => {
  const models = loadModels();
  for (const value of [undefined, false, 'true', 1]) {
    const result = models.normalizePlaybackSource('netease', { trackId: '42', mode: 'authorized-url', mediaUrl: 'https://media.example/song', bytePreflightAllowed: value });
    assert.equal(result.bytePreflightAllowed, false);
  }
  const allowed = models.normalizePlaybackSource('netease', { trackId: '42', mode: 'authorized-url', mediaUrl: 'https://media.example/song', bytePreflightAllowed: true });
  assert.equal(allowed.bytePreflightAllowed, true);
});

test('provider references prevent local and NetEase identifiers from colliding', () => {
  const models = loadModels();

  assert.equal(models.providerRef('local', '42'), 'local:42');
  assert.equal(models.providerRef('netease', '42'), 'netease:42');
  assert.equal(models.providerRef('local', 'local:42'), 'local:42');
  assert.notEqual(models.providerRef('local', '42'), models.providerRef('netease', '42'));
});

test('track normalization preserves user content and emits a non-playable NetEase identity by default', () => {
  const models = loadModels();
  const track = models.normalizeTrack('netease', {
    id: '42',
    name: '未翻译的用户歌曲',
    artist: 'User Artist / 用户歌手',
    album: 'Ryan 的专辑',
    duration: 245.5,
    picUrl: 'https://img.example/42.jpg',
    sourceMetadata: { visible: true },
  });

  assert.equal(track.id, 'netease:42');
  assert.equal(track.providerId, 'netease');
  assert.equal(track.providerTrackId, '42');
  assert.equal(track.provider, 'netease');
  assert.equal(track.source, 'netease');
  assert.equal(track.name, '未翻译的用户歌曲');
  assert.equal(track.artist, 'User Artist / 用户歌手');
  assert.equal(track.album, 'Ryan 的专辑');
  assert.equal(track.duration, 245.5);
  assert.equal(track.cover, 'https://img.example/42.jpg');
  assert.equal(track.artworkUrl, 'https://img.example/42.jpg');
  assert.equal(track.playable, false);
  assert.equal(track.sourceMetadata.visible, true);
  assert.equal(Object.isFrozen(track.sourceMetadata), true);
});

test('playlist and account normalization retain provider identity without translating names', () => {
  const models = loadModels();
  const playlist = models.normalizePlaylist('netease', {
    id: '7', name: '我的 夜间播放列表', description: '用户写的说明', trackCount: 3,
  });
  const account = models.normalizeAccount('netease', {
    id: '99', displayName: 'A349 用户', avatarUrl: 'https://img.example/avatar.jpg', authenticated: true,
  });

  assert.equal(playlist.id, 'netease:7');
  assert.equal(playlist.providerPlaylistId, '7');
  assert.equal(playlist.name, '我的 夜间播放列表');
  assert.equal(playlist.description, '用户写的说明');
  assert.equal(playlist.trackCount, 3);
  assert.equal(account.providerId, 'netease');
  assert.equal(account.id, '99');
  assert.equal(account.displayName, 'A349 用户');
  assert.equal(account.avatarUrl, 'https://img.example/avatar.jpg');
  assert.equal(account.authenticated, true);
});

test('capabilities are exact booleans and unavailable errors are stable', () => {
  const models = loadModels();
  const capabilities = models.normalizeCapabilities({
    search: 1,
    playback: 0,
    supportsOAuth: true,
    requiresServer: true,
    unknown: true,
  });

  assert.deepEqual(Object.keys(capabilities), [
    'authentication', 'profile', 'search', 'playlists', 'playlistDetails',
    'likedSongs', 'recommendations', 'relatedTracks', 'lyrics', 'translatedLyrics', 'artwork', 'trackMetadata',
    'albumMetadata', 'artistMetadata',
    'playback', 'audioQuality', 'canLogin', 'canSearch', 'canLoadProfile',
    'canLoadLibrary', 'canLoadPlaylists', 'canLoadLikedSongs', 'canLoadRecommendations',
    'canLoadRelatedTracks', 'canLoadLyrics',
    'canResolvePlayback', 'canControlRemotePlayback', 'requiresPremium',
    'requiresServer', 'supportsQrLogin', 'supportsOAuth',
  ]);
  assert.equal(capabilities.search, true);
  assert.equal(capabilities.canSearch, true);
  assert.equal(capabilities.playback, false);
  assert.equal(capabilities.canResolvePlayback, false);
  assert.equal(capabilities.supportsOAuth, true);
  assert.equal(capabilities.requiresServer, true);
  assert.equal(Object.hasOwn(capabilities, 'unknown'), false);
  assert.equal(Object.isFrozen(capabilities), true);

  const error = models.capabilityError('netease', 'playback');
  assert.equal(error.code, 'CAPABILITY_UNAVAILABLE');
  assert.equal(error.providerId, 'netease');
  assert.equal(error.capability, 'playback');
  assert.equal(error.retryable, false);
});

test('capability compatibility aliases work in both directions', () => {
  const models = loadModels();
  const modern = models.normalizeCapabilities({
    canLogin: true,
    canLoadProfile: true,
    canLoadPlaylists: true,
    canLoadLikedSongs: true,
    canLoadLyrics: true,
    canResolvePlayback: true,
  });

  assert.equal(modern.authentication, true);
  assert.equal(modern.profile, true);
  assert.equal(modern.playlists, true);
  assert.equal(modern.likedSongs, true);
  assert.equal(modern.lyrics, true);
  assert.equal(modern.playback, true);

  const legacy = models.normalizeCapabilities({ authentication: true, profile: true, search: true });
  assert.equal(legacy.canLogin, true);
  assert.equal(legacy.canLoadProfile, true);
  assert.equal(legacy.canSearch, true);
});

test('recommendation capabilities normalize in both directions without implying playback', () => {
  const models = loadModels();
  const legacy = models.normalizeCapabilities({ recommendations: true, relatedTracks: true });

  assert.equal(legacy.recommendations, true);
  assert.equal(legacy.canLoadRecommendations, true);
  assert.equal(legacy.relatedTracks, true);
  assert.equal(legacy.canLoadRelatedTracks, true);
  assert.equal(legacy.playback, false);
  assert.equal(legacy.canResolvePlayback, false);

  const modern = models.normalizeCapabilities({ canLoadRecommendations: true, canLoadRelatedTracks: true });
  assert.equal(modern.recommendations, true);
  assert.equal(modern.relatedTracks, true);
  assert.equal(modern.playback, false);
});

test('source metadata is recursively immutable and excludes credential-shaped fields', () => {
  const models = loadModels();
  const track = models.normalizeTrack('netease', {
    id: 'safe',
    name: '用户歌曲',
    accessToken: 'must-not-survive',
    sourceMetadata: {
      visible: true,
      nested: { market: 'CA', accessToken: 'must-not-survive' },
      cookie: 'must-not-survive',
      values: [{ id: 'one', refresh_token: 'must-not-survive' }],
    },
  });

  assert.equal(track.sourceMetadata.visible, true);
  assert.equal(Object.hasOwn(track, 'accessToken'), false);
  assert.equal(track.sourceMetadata.nested.market, 'CA');
  assert.equal(Object.hasOwn(track.sourceMetadata.nested, 'accessToken'), false);
  assert.equal(Object.hasOwn(track.sourceMetadata, 'cookie'), false);
  assert.equal(Object.hasOwn(track.sourceMetadata.values[0], 'refresh_token'), false);
  assert.equal(Object.isFrozen(track.sourceMetadata), true);
  assert.equal(Object.isFrozen(track.sourceMetadata.nested), true);
  assert.equal(Object.isFrozen(track.sourceMetadata.values), true);
});
