'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');

function loadModels() {
  const window = {};
  const context = vm.createContext({ Error, Object, String, Array, Number, Boolean, Map, Set, WeakSet, window });
  vm.runInContext(fs.readFileSync(path.join(root, 'chrome-extension-src/providers/models.js'), 'utf8'), context);
  return window.MineRadioProviderModels;
}

test('canonical track fields preserve content without inventing unsupported data', () => {
  const models = loadModels();
  const track = models.normalizeTrack('spotify', {
    id: 'track-1',
    name: '用户自己的 Title',
    artists: [{ id: 'artist-1', name: 'Artist 用户' }],
    album: { id: 'album-1', name: 'Album 用户' },
    durationMs: 123456,
    explicit: true,
    isrc: 'US-ABC-12-34567',
    lyricsAvailable: false,
    playbackAvailable: false,
  });

  assert.equal(track.id, 'spotify:track-1');
  assert.equal(track.title, '用户自己的 Title');
  assert.equal(track.name, track.title);
  assert.equal(track.artists[0].id, 'spotify:artist-1');
  assert.equal(track.artists[0].name, 'Artist 用户');
  assert.equal(track.artist, 'Artist 用户');
  assert.equal(track.albumRecord.id, 'spotify:album-1');
  assert.equal(track.album, 'Album 用户');
  assert.equal(track.durationMs, 123456);
  assert.equal(track.explicit, true);
  assert.equal(track.isrc, 'US-ABC-12-34567');
  assert.equal(track.lyricsAvailable, false);
  assert.equal(track.playbackAvailable, false);
  assert.equal(track.playable, false);

  const minimal = models.normalizeTrack('qq', { id: '2', title: '最小歌曲' });
  assert.equal(minimal.durationMs, 0);
  assert.equal(minimal.explicit, null);
  assert.equal(minimal.isrc, '');
  assert.equal(minimal.lyricsAvailable, false);
  assert.equal(minimal.playbackAvailable, false);
  assert.deepEqual(Array.from(minimal.artists), []);
});

test('artist and album records keep provider identity and optional fields', () => {
  const models = loadModels();
  const artist = models.normalizeArtist('spotify', { id: 'a1', name: 'Artist 用户', artworkUrl: 'https://img.example/a.jpg' });
  const album = models.normalizeAlbum('spotify', {
    id: 'b1', title: 'Album 用户', artists: [{ id: 'a1', name: 'Artist 用户' }], releaseDate: '2026-08-26',
  });

  assert.equal(artist.id, 'spotify:a1');
  assert.equal(artist.providerArtistId, 'a1');
  assert.equal(artist.name, 'Artist 用户');
  assert.equal(album.id, 'spotify:b1');
  assert.equal(album.providerAlbumId, 'b1');
  assert.equal(album.title, 'Album 用户');
  assert.equal(album.name, album.title);
  assert.equal(album.artists[0].id, 'spotify:a1');
  assert.equal(album.releaseDate, '2026-08-26');
});

test('lyrics, entitlement, and search pages remain truthful and provider scoped', () => {
  const models = loadModels();
  const lyrics = models.normalizeLyrics('netease', {
    trackId: '42', text: '[00:01.00]用户歌词', format: 'lrc', synchronized: true, provenance: 'provider',
  });
  const entitlement = models.normalizeEntitlement({ status: 'premium_required', verified: true, requiresPremium: true });
  const page = models.normalizeSearchPage('netease', {
    kind: 'track',
    items: [{ id: '42', name: '用户歌曲' }],
    offset: 20,
    total: 45,
    hasMore: true,
  });

  assert.equal(lyrics.trackId, 'netease:42');
  assert.equal(lyrics.text, '[00:01.00]用户歌词');
  assert.equal(lyrics.synchronized, true);
  assert.equal(lyrics.confidence, null);
  assert.equal(entitlement.status, 'premium_required');
  assert.equal(entitlement.verified, true);
  assert.equal(entitlement.requiresPremium, true);
  assert.equal(page.providerId, 'netease');
  assert.equal(page.items[0].id, 'netease:42');
  assert.equal(page.offset, 20);
  assert.equal(page.total, 45);
  assert.equal(page.hasMore, true);
  assert.equal(page.error, null);
});

test('playback sources accept only explicit modes and never infer a media URL', () => {
  const models = loadModels();
  const unavailable = models.normalizePlaybackSource('spotify', { trackId: 'x', mode: 'unavailable', reason: 'PLAYBACK_UNSUPPORTED' });
  const authorized = models.normalizePlaybackSource('netease', {
    trackId: '42', mode: 'authorized-url', mediaUrl: 'https://media.example/42.mp3', expiresAt: 1_900_000_000_000,
  });

  assert.equal(unavailable.available, false);
  assert.equal(unavailable.mediaUrl, '');
  assert.equal(unavailable.reason, 'PLAYBACK_UNSUPPORTED');
  assert.equal(authorized.available, true);
  assert.equal(authorized.mediaUrl, 'https://media.example/42.mp3');
  assert.equal(authorized.trackId, 'netease:42');
  assert.throws(() => models.normalizePlaybackSource('qq', { trackId: 'x', mode: 'direct-mp3' }), /playback source mode/i);
});

test('provider errors expose a safe normalized envelope without upstream secrets', () => {
  const models = loadModels();
  const error = models.normalizeProviderError('spotify', 'getProfile', {
    code: 'SESSION_EXPIRED',
    message: 'Bearer secret-access-token cookie=session-secret',
    retryable: true,
    retryAfter: 30,
    responseBody: { refresh_token: 'secret' },
  });

  assert.equal(error.name, 'MusicProviderError');
  assert.equal(error.code, 'SESSION_EXPIRED');
  assert.equal(error.providerId, 'spotify');
  assert.equal(error.operation, 'getProfile');
  assert.equal(error.retryable, true);
  assert.equal(error.retryAfter, 30);
  assert.doesNotMatch(error.message, /secret|bearer|cookie|token/i);
  assert.doesNotMatch(JSON.stringify(error), /secret-access|refresh_token|session-secret/i);
});

test('provider capability model explicitly represents metadata and translated-lyrics boundaries', () => {
  const models = loadModels();
  for (const key of ['albumMetadata', 'artistMetadata', 'translatedLyrics']) {
    assert.equal(models.capabilityKeys.includes(key), true, key);
  }
  const disabled = models.normalizeCapabilities({});
  assert.equal(disabled.albumMetadata, false);
  assert.equal(disabled.artistMetadata, false);
  assert.equal(disabled.translatedLyrics, false);
  const enabled = models.normalizeCapabilities({ albumMetadata: true, artistMetadata: true, translatedLyrics: true });
  assert.equal(enabled.albumMetadata, true);
  assert.equal(enabled.artistMetadata, true);
  assert.equal(enabled.translatedLyrics, true);
});
