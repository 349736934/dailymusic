'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

function harness() {
  const state = { authenticated: true, requiresAuthentication: true, account: { id: 'one' }, authAttemptId: 'a' };
  const capabilities = new Set(['albumMetadata', 'artistMetadata']);
  const calls = [];
  let registryListener = null;
  const provider = {
    getAlbum: async (record) => { calls.push(['album', record]); return { album: { id: '7', name: '用户专辑' }, songs: [{ id: '42', name: '用户歌曲' }] }; },
    getArtist: async (record) => { calls.push(['artist', record]); return { artist: { id: '8', name: '用户歌手' }, songs: [{ id: '43', name: 'Another' }] }; },
  };
  const window = { MineRadioMusicProviders: {
    get: (id) => id === 'netease' ? provider : null,
    getProviderState: () => state,
    supports: (id, key) => id === 'netease' && capabilities.has(key),
    subscribe: (listener) => { registryListener = listener; return () => { registryListener = null; }; },
  } };
  const context = vm.createContext({ window, setTimeout, clearTimeout });
  for (const file of ['providers/models.js', 'provider-integration.js']) vm.runInContext(read(`chrome-extension-src/${file}`), context);
  return { api: window.MineRadioProviderIntegration, context, state, capabilities, provider, calls,
    publish: () => registryListener && registryListener({ providerId: 'netease', type: 'state' }) };
}

test('album and artist details use qualified stable identities and preserve user metadata', async () => {
  const h = harness();
  assert.equal(typeof h.api.loadDetails, 'function');
  const song = h.context.window.MineRadioProviderModels.normalizeTrack('netease', {
    id: '42', al: { id: '7', name: '用户专辑' }, ar: [{ id: '8', name: '用户歌手' }],
  });
  const album = await h.api.loadDetails('album', song);
  const artist = await h.api.loadDetails('artist', song);
  assert.equal(h.calls[0][1].providerAlbumId, '7');
  assert.equal(h.calls[1][1].providerArtistId, '8');
  assert.equal(album.album.id, 'netease:7');
  assert.equal(album.album.name, '用户专辑');
  assert.equal(album.songs[0].id, 'netease:42');
  assert.equal(album.songs[0].name, '用户歌曲');
  assert.equal(artist.artist.id, 'netease:8');
  assert.equal(artist.songs[0].id, 'netease:43');
});

test('missing capability, identity or login never calls a details provider', async () => {
  const h = harness();
  assert.equal(typeof h.api.canLoadDetails, 'function');
  const song = { providerId: 'netease', albumId: '7' };
  h.capabilities.clear();
  assert.equal(h.api.canLoadDetails('album', song), false);
  await assert.rejects(h.api.loadDetails('album', song), { code: 'CAPABILITY_UNAVAILABLE' });
  h.capabilities.add('albumMetadata');
  assert.equal(h.api.canLoadDetails('album', { providerId: 'netease' }), false);
  h.state.authenticated = false;
  assert.equal(h.api.canLoadDetails('album', song), false);
  await assert.rejects(h.api.loadDetails('album', song), { code: 'AUTHENTICATION_REQUIRED' });
  assert.equal(h.calls.length, 0);
});

test('details discard results after account replacement or explicit cancellation', async () => {
  const h = harness();
  assert.equal(typeof h.api.loadDetails, 'function');
  let reply;
  h.provider.getAlbum = () => new Promise((resolve) => { reply = resolve; });
  const pending = h.api.loadDetails('album', { providerId: 'netease', albumId: '7' });
  h.state.account = { id: 'two' };
  reply({ songs: [{ id: 'private' }] });
  await assert.rejects(pending, { code: 'DETAIL_CANCELLED' });
  const abort = new AbortController();
  const cancelled = h.api.loadDetails('album', { providerId: 'netease', albumId: '7' }, { signal: abort.signal });
  abort.abort();
  reply({ songs: [{ id: 'private' }] });
  await assert.rejects(cancelled, { code: 'DETAIL_CANCELLED' });
});

test('same-account logout and relogin invalidates an older detail response', async () => {
  const h = harness();
  let reply;
  h.provider.getAlbum = () => new Promise((resolve) => { reply = resolve; });
  const pending = h.api.loadDetails('album', { providerId: 'netease', albumId: '7' });
  h.state.authenticated = false;
  h.publish();
  h.state.authenticated = true;
  h.publish();
  reply({ album: { id: '7' }, songs: [{ id: 'old-session' }] });
  await assert.rejects(pending, { code: 'DETAIL_CANCELLED' });
});

function sharedDetailHarness(options = {}) {
  const chrome = options.chrome !== false;
  const integration = options.integration !== false;
  const h = harness();
  const messages = {};
  vm.runInNewContext(read('chrome-extension-src/i18n/en-US.js'), { window: messages });
  h.context.window.MineRadioI18n = { t: (key, params) => {
    const value = messages.MineRadioMessages['en-US'][key] || key;
    return value.replace(/\{(\w+)\}/g, (_, name) => String(params && params[name] == null ? '' : params[name]));
  } };
  h.context.window.__MINERADIO_LOCAL_EDITION__ = chrome;
  if (!integration) delete h.context.window.MineRadioProviderIntegration;
  const elements = new Map();
  const routes = [];
  Object.assign(h.context, {
    document: { getElementById: (id) => {
      if (!elements.has(id)) elements.set(id, { innerHTML: '', textContent: '', querySelector: () => null, querySelectorAll: () => [], classList: { toggle() {} } });
      return elements.get(id);
    } },
    loginStatus: {}, playQueue: [], currentIdx: -1, currentLocalSong: null, audio: null,
    immersiveMode: false, songCoverSrc: () => '', songProviderKey: (song) => song.providerId || song.provider || 'local',
    isCloudSong: (song) => song.providerId === 'netease', escHtml: (value) => String(value),
    cloneSong: (song) => ({ ...song }), hydrateCustomCover: (song) => song, apiJson: async (url) => { routes.push(url); return { songs: [] }; },
    bindSmoothWheelScroll() {}, openAnimatedModal() {}, closeAnimatedModal: (_, callback) => callback(),
    artistCollectTrayIconSvg: () => '', artistNextPlusIconSvg: () => '',
    playbackDurationFromSong: () => 0, formatProgramTime: () => '', isSongLiked: () => false,
    getCustomCoverForSong: () => '', hasCustomLyricForSong: () => false,
  });
  vm.runInContext(read('public/js/modules/05-playback/06-track-detail-lyrics-actions.js'), h.context);
  return { ...h, elements, routes };
}

test('Chrome shared album and artist UI uses provider hooks, not desktop API routes', async () => {
  const h = sharedDetailHarness();
  const song = { providerId: 'netease', name: 'Track', album: '用户专辑', artist: '用户歌手', albumId: '7', artistId: '8' };
  h.context.openTrackDetailModal('album', song);
  await new Promise(setImmediate);
  assert.equal(h.context.detailAlbumSongs[0]?.id, 'netease:42', JSON.stringify({ calls: h.calls, html: h.elements.get('album-song-list')?.innerHTML }));
  assert.doesNotMatch(h.elements.get('track-detail-body').innerHTML, /album-collection-toggle/);
  assert.doesNotMatch(h.elements.get('album-song-list').innerHTML, /artist-song-action collect/);
  h.context.openTrackDetailModal('artist', song);
  await new Promise(setImmediate);
  assert.equal(h.context.detailArtistSongs[0]?.id, 'netease:43');
  assert.doesNotMatch(h.elements.get('artist-hot-songs').innerHTML, /artist-song-action collect/);
  await h.context.resolveArtistSongForDetail({ providerId: 'qishui' }, '用户歌手');
  assert.equal(h.context.detailCommentsConfig(song), null);
  assert.equal(h.context.currentAlbumKey({ providerId: 'netease', albumId: 'netease:7' }), 'netease:7');
  const canonical = h.context.window.MineRadioProviderModels.normalizeTrack('netease', { id: '42', al: { id: '7', name: '用户专辑' } });
  assert.equal(h.context.currentAlbumKey(canonical), 'netease:7');
  h.context.openTrackDetailModal('album', canonical);
  await new Promise(setImmediate);
  assert.equal(h.context.detailAlbumContext.albumKey, 'netease:7');
  assert.deepEqual(h.routes, []);
});

test('Chrome unavailable details keep static metadata with no request and desktop retains routes', async () => {
  const h = sharedDetailHarness();
  h.capabilities.clear();
  const song = { providerId: 'netease', name: 'Track', album: '用户专辑', artist: '用户歌手', albumId: '7', artistId: '8' };
  h.context.openTrackDetailModal('album', song);
  assert.match(h.elements.get('track-detail-body').innerHTML, /Provider album details are unavailable/);
  h.context.openTrackDetailModal('artist', song);
  await new Promise(setImmediate);
  assert.match(h.elements.get('track-detail-body').innerHTML, /用户歌手/);
  assert.match(h.elements.get('track-detail-body').innerHTML, /Provider artist details are unavailable/);
  assert.deepEqual(h.routes, []);
  assert.equal(h.calls.length, 0);
  const desktop = sharedDetailHarness({ chrome: false, integration: false });
  assert.equal(desktop.context.albumDetailUrlForSong(song), '/api/album/detail?id=7&limit=120');
  assert.equal(desktop.context.albumCollectionConfig(song).endpoint, '/api/album/subscribe');
});

test('Chrome stays fail-closed when the provider integration script is unavailable', async () => {
  const h = sharedDetailHarness({ chrome: true, integration: false });
  const song = { providerId: 'netease', name: 'Track', album: 'Album', artist: 'Artist', albumId: '7', artistId: '8' };
  h.context.openTrackDetailModal('album', song);
  h.context.openTrackDetailModal('artist', song);
  await h.context.resolveArtistSongForDetail(song, 'Artist');
  assert.equal(h.context.albumDetailUrlForSong(song), '');
  assert.equal(h.context.albumCollectionConfig(song), null);
  assert.equal(h.context.detailCommentsConfig(song), null);
  assert.deepEqual(h.routes, []);
});
