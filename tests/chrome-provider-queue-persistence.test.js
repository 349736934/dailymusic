'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
function source(file) { return fs.readFileSync(path.join(root, file), 'utf8'); }

function providerHarness() {
  const calls = [];
  const listeners = new Set();
  let state = { requiresAuthentication: true, authenticated: true, authAttemptId: 'attempt-1', account: { id: 'user-1' } };
  let playbackResolver = null;
  const window = {
    playQueue: [],
    currentIdx: -1,
    MineRadioI18n: { t(key) { return key; } },
    showToast() {},
  };
  const context = vm.createContext({ Map, Object, Promise, Set, String, console, window, setTimeout, clearTimeout, AbortController, Blob, URL });
  window.fetch = async () => new Response(new Uint8Array([1, 2, 3]), { headers: { 'Content-Type': 'audio/wav' } });
  window.URL = URL;
  window.audioCtx = { async decodeAudioData() { return { duration: 180, length: 8640000, numberOfChannels: 2 }; } };
  vm.runInContext(source('chrome-extension-src/providers/models.js'), context);
  vm.runInContext(source('chrome-extension-src/providers/music-provider.js'), context);
  const models = window.MineRadioProviderModels;
  window.MineRadioMusicProviders.register({
    id: 'netease',
    async initialize() {},
    async search() { return []; },
    async getLibrary() { return { tracks: [] }; },
    async getPlaylists() { return []; },
    async getTrack(track) { return track; },
    async getArtwork() { return ''; },
    async resolvePlayback(track) {
      calls.push(['resolvePlayback', track.id]);
      if (playbackResolver) return playbackResolver(track);
      return Object.assign({}, track, {
        mediaUrl: 'https://media.example/fresh.mp3?expires=soon',
        expiresAt: 12345,
        playbackSource: { mode: 'authorized-url', mediaUrl: 'https://media.example/fresh.mp3?expires=soon', expiresAt: 12345, bytePreflightAllowed: true },
      });
    },
    async play(track) { return this.resolvePlayback(track); },
    getState() { return state; },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    getCapabilities() { return models.normalizeCapabilities({ playback: true }); },
  });
  vm.runInContext(source('chrome-extension-src/provider-integration.js'), context);
  return {
    calls,
    window,
    integration: window.MineRadioProviderIntegration,
    models,
    setPlaybackResolver(value) { playbackResolver = value; },
    setState(value) {
      state = value;
      listeners.forEach((listener) => listener(state));
    },
  };
}

function snapshotHarness(serialized) {
  const storage = new Map();
  if (serialized) storage.set('mineradio-last-playback-v1', serialized);
  const elements = new Map();
  const context = vm.createContext({
    console,
    Date,
    Math,
    JSON,
    Object,
    Array,
    String,
    Number,
    setTimeout,
    clearTimeout,
    window: { __MINERADIO_LOCAL_EDITION__: true },
    localStorage: {
      getItem(key) { return storage.get(key) || null; },
      setItem(key, value) { storage.set(key, value); },
      removeItem(key) { storage.delete(key); },
    },
    document: {
      addEventListener() {},
      body: { classList: { contains() { return false; } } },
      getElementById(id) {
        if (!elements.has(id)) elements.set(id, { textContent: '', addEventListener() {}, classList: { add() {} } });
        return elements.get(id);
      },
    },
    LAST_PLAYBACK_STORE_KEY: 'mineradio-last-playback-v1',
    lastPlaybackSnapshotSavedAt: 0,
    restoredLastPlaybackSnapshot: null,
    startupAutoplayPreference: true,
    startupAutoplayAttempted: false,
    startupAutoplayJobId: 0,
    startupAutoplayAttemptCount: 0,
    startupAutoplayHomeFallbackTried: false,
    startupAutoplayRetryTimer: null,
    startupAutoplayHomeQueuedReason: '',
    startupHomeRevealReady: true,
    startupRestoreHomePending: false,
    pendingPlaybackResumeAt: 0,
    currentLocalSong: null,
    playQueue: [],
    currentIdx: -1,
    audio: null,
    playMode: 'loop',
    homeDiscoverState: { loaded: true, songs: [], loading: false },
    miniQueueOpen: false,
    currentCoverSong() {
      return context.currentIdx >= 0 ? context.playQueue[context.currentIdx] : context.currentLocalSong;
    },
    getPlaybackDurationSeconds() { return 180; },
    getPlaybackCurrentSeconds() { return 31; },
    playbackDurationFromSong(song) { return Number(song && song.duration) || 0; },
    hydrateCustomCover(song) { return song; },
    startupResumeSecondsFromSnapshot(value) { return Number(value && value.currentTime) || 0; },
    updateControlTrackInfo() {},
    setProgressVisual() {},
    formatProgramTime(value) { return String(value); },
    showRestoredPlaybackControls() {},
    forcePlaybackControlsInteractive() {},
    updateEmptyHomeVisibility() {},
    loadCoverFromUrl() {},
    songCoverSrc() { return ''; },
    songSourceLabel(song) { return song && song.providerId || ''; },
    clearTimeout,
    safeRenderQueuePanel() {},
    safeShelfRebuild() {},
    scheduleShelfRebuild() {},
    isQueueItemRecentlyPlaybackFailed() { return false; },
    nextUnblockedQueueIndex() { return -1; },
    hasPlayableMusicSource() { return false; },
    waitForHomeDiscoverIdle() { return Promise.resolve(); },
    loadHomeDiscover() { return Promise.resolve(); },
    playQueueAt() { context.playCalls += 1; return Promise.resolve(true); },
    playAudio() { context.playCalls += 1; return Promise.resolve(true); },
    playCalls: 0,
  });
  vm.runInContext(source('public/js/modules/05-playback/09-queue-snapshot-autoplay.js'), context);
  return { context, storage };
}

test('Chrome queue snapshots persist qualified identity and stable metadata only', () => {
  const h = providerHarness();
  const snapshot = h.integration.createQueueSnapshot({
    providerId: 'netease',
    providerTrackId: '42',
    id: 'netease:42',
    name: '用户歌曲',
    artist: '用户歌手',
    album: '用户专辑',
    duration: 180,
    albumRecord: { providerId: 'netease', providerAlbumId: '7', id: 'netease:7', name: '用户专辑', artworkUrl: 'https://images.example/cover.jpg' },
    artists: [{ providerId: 'netease', providerArtistId: '8', id: 'netease:8', name: '用户歌手', avatarUrl: 'https://images.example/avatar.jpg' }],
    cover: 'data:image/png;base64,private-artwork',
    mediaUrl: 'https://media.example/old.mp3?token=secret',
    localUrl: 'blob:old-object-url',
    playbackSource: { mode: 'authorized-url', mediaUrl: 'https://media.example/old.mp3', expiresAt: 99 },
    expiresAt: 99,
    requestHeaders: { Authorization: 'Bearer secret' },
    token: 'secret',
    cookie: 'secret',
    providerSession: { id: 'secret' },
    sourceMetadata: { safe: 'value', credential: 'secret' },
  });

  assert.deepEqual(JSON.parse(JSON.stringify(snapshot)), {
    providerId: 'netease',
    providerTrackId: '42',
    id: 'netease:42',
    provider: 'netease',
    source: 'netease',
    name: '用户歌曲',
    title: '用户歌曲',
    artist: '用户歌手',
    album: '用户专辑',
    duration: 180,
    artists: [{ providerId: 'netease', providerArtistId: '8', id: 'netease:8', name: '用户歌手' }],
    albumRecord: { providerId: 'netease', providerAlbumId: '7', id: 'netease:7', name: '用户专辑', title: '用户专辑' },
  });
  assert.doesNotMatch(JSON.stringify(snapshot), /blob:|data:image|https?:|token|cookie|authorization|session|credential|playbackSource|expiresAt/i);
  const localSnapshot = h.integration.createQueueSnapshot({
    providerId: 'local', id: 'local:stable-file-id', localFileId: 'stable-file-id',
    localKey: 'private/folder/track.mp3:123:456', localUrl: 'blob:local', name: 'track.mp3',
  });
  assert.equal(localSnapshot.localFileId, 'stable-file-id');
  assert.equal(localSnapshot.localKey, undefined);
  assert.equal(localSnapshot.localMissing, true);
});

test('URL- or credential-shaped values cannot hide inside persisted identity fields', () => {
  const h = providerHarness();
  assert.deepEqual(JSON.parse(JSON.stringify(h.integration.createQueueSnapshot({
    providerId: 'netease',
    providerTrackId: 'https://media.example/track.mp3?token=secret',
    name: 'unsafe',
  }))), {});
  const snapshot = h.integration.createQueueSnapshot({
    providerId: 'netease', providerTrackId: '42', name: 'safe',
    albumRecord: { providerAlbumId: 'https://images.example/album.jpg?authorization=secret', name: 'Album' },
    artists: [{ providerArtistId: 'artist?cookie=secret', name: 'Artist' }],
  });
  assert.equal(snapshot.id, 'netease:42');
  assert.equal(snapshot.albumRecord, undefined);
  assert.equal(snapshot.artists, undefined);
  assert.doesNotMatch(JSON.stringify(snapshot), /https?:|token|cookie|authorization|credential/i);
  const hidden = h.integration.createQueueSnapshot({
    providerId: 'local', id: 'local:stable-id', name: 'User content stays unchanged',
    type: 'https://media.example/type', localFileId: 'file:///private/track.mp3',
    programId: 'id?token=secret', radioId: 'https://radio.example/id', isrc: 'cookie=secret',
  });
  assert.equal(hidden.localFileId, 'stable-id');
  assert.doesNotMatch(JSON.stringify(hidden), /https?:|file:|token|cookie|private/);
});

test('Chrome persistence fails closed without the optional provider integration runtime', () => {
  const h = snapshotHarness();
  assert.deepEqual(JSON.parse(JSON.stringify(h.context.playbackRestoreSongSnapshot({
    providerId: 'netease', id: 'https://media.example/track?token=secret', name: 'Unsafe identity',
  }))), {});
  const safe = h.context.playbackRestoreSongSnapshot({
    providerId: 'local', id: 'local:stable-id', name: 'Safe identity', localFileId: 'file:///private/music',
  });
  assert.equal(safe.localFileId, 'stable-id');
  assert.doesNotMatch(JSON.stringify(safe), /file:|private/);
});

test('shared Chrome persistence uses the sanitizer for current and queue records', () => {
  const h = snapshotHarness();
  h.context.window.MineRadioProviderIntegration = providerHarness().integration;
  h.context.playQueue = [{
    providerId: 'netease', providerTrackId: '42', id: 'netease:42', name: '用户歌曲', artist: '用户歌手',
    mediaUrl: 'https://media.example/old.mp3', localUrl: 'blob:old', token: 'secret', cover: 'data:image/png;base64,art',
  }];
  h.context.currentIdx = 0;
  h.context.saveLastPlaybackSnapshot(true, 'test');
  const saved = JSON.parse(h.storage.get('mineradio-last-playback-v1'));
  assert.equal(saved.current.id, 'netease:42');
  assert.equal(saved.queue[0].id, 'netease:42');
  assert.doesNotMatch(JSON.stringify(saved), /blob:|data:image|https?:|token|cookie|authorization|session|credential|playbackSource|expiresAt/i);
});

test('legacy version-one Chrome snapshots are sanitized before entering live state', () => {
  const provider = providerHarness();
  const polluted = JSON.stringify({
    version: 1, currentIdx: 0, currentTime: 17, duration: 180, playing: true,
    current: {
      providerId: 'netease', providerTrackId: '42', id: 'netease:42', name: 'Legacy',
      cover: 'https://images.example/cover.jpg', spotifyUrl: 'https://open.spotify.example/track',
      uri: 'spotify:track:secret', albumUri: 'spotify:album:secret', mediaUrl: 'https://media.example/old.mp3',
      playbackSource: { mode: 'authorized-url', mediaUrl: 'https://media.example/old.mp3' }, token: 'secret',
    },
    queue: [{
      providerId: 'netease', providerTrackId: '42', id: 'netease:42', name: 'Legacy',
      localUrl: 'blob:old', requestHeaders: { Authorization: 'secret' }, expiresAt: 99,
    }],
  });
  const h = snapshotHarness(polluted);
  h.context.window.MineRadioProviderIntegration = provider.integration;
  const migrated = h.context.readLastPlaybackSnapshot();
  assert.equal(migrated.current.id, 'netease:42');
  assert.equal(migrated.queue[0].id, 'netease:42');
  assert.doesNotMatch(JSON.stringify(migrated), /blob:|data:image|https?:|token|cookie|authorization|session|credential|playbackSource|expiresAt|spotifyUrl|albumUri/i);
  assert.deepEqual(JSON.parse(h.storage.get('mineradio-last-playback-v1')), JSON.parse(JSON.stringify(migrated)));
  assert.equal(h.context.restoreLastPlaybackSnapshot(), true);
  assert.doesNotMatch(JSON.stringify(h.context.playQueue), /blob:|https?:|token|authorization|playbackSource/i);
});

test('an invalid legacy current identity is removed from persistent Chrome storage', () => {
  const h = snapshotHarness(JSON.stringify({ version: 1, current: { providerId: 'netease', id: 'https://media.example/secret' } }));
  h.context.window.MineRadioProviderIntegration = providerHarness().integration;
  assert.equal(h.context.readLastPlaybackSnapshot(), null);
  assert.equal(h.storage.has('mineradio-last-playback-v1'), false);
});

for (const currentId of ['local:a', 'netease:42']) {
  test(`mixed-queue restart rehydrates Local entries without changing order when current is ${currentId}`, async () => {
    const queue = [
      { providerId: 'local', id: 'local:a', localFileId: 'a', type: 'local', name: 'Local A' },
      { providerId: 'netease', id: 'netease:42', name: 'Remote' },
      { providerId: 'local', id: 'local:deleted', localFileId: 'deleted', type: 'local', name: 'Deleted' },
      { providerId: 'local', id: 'local:b', localFileId: 'b', type: 'local', name: 'Local B' },
    ];
    const currentIdx = queue.findIndex(track => track.id === currentId);
    const h = snapshotHarness(JSON.stringify({ version: 1, current: queue[currentIdx], currentIdx, currentTime: 22, queue }));
    h.context.window.MineRadioProviderIntegration = providerHarness().integration;
    const liveLocal = ['a', 'b', 'not-in-queue'].map(id => ({
      source: 'local', id: `local:${id}`, localFileId: id, localKey: id,
      type: 'local', localUrl: `blob:fresh-${id}`, name: id,
    }));
    h.context.window.desktopWindow = { async listLocalMusicLibrary() { return { ok: true, tracks: liveLocal }; } };
    h.context.cloneSong = song => ({ ...song });
    h.context.persistentLocalLibraryTracks = [];
    vm.runInContext(source('public/js/modules/06-lyrics/05-upload-dragdrop.js'), h.context);

    h.context.restoreLastPlaybackSnapshot();
    assert.equal(h.context.playQueue.length, 4, 'restoring Local current must retain the saved mixed queue');
    await h.context.restorePersistedLocalLibrary();
    assert.deepEqual(Array.from(h.context.playQueue, track => track.id), ['local:a', 'netease:42', 'local:b']);
    assert.equal(h.context.playQueue[0].localUrl, 'blob:fresh-a');
    assert.equal(h.context.playQueue[0].providerId, 'local', 'legacy library records are normalized at the provider boundary');
    assert.equal(h.context.playQueue[2].localUrl, 'blob:fresh-b');
    assert.equal(h.context.playQueue[h.context.currentIdx].id, currentId);
    assert.equal(h.context.pendingPlaybackResumeAt, 22);
    assert.equal(h.context.playCalls, 0);
    assert.equal(h.context.audio, null);
    assert.doesNotMatch(h.storage.get('mineradio-last-playback-v1'), /blob:|deleted|not-in-queue/);
  });
}

test('a deleted Local current does not select or autoplay a neighboring provider track on restart', async () => {
  const current = { providerId: 'local', id: 'local:deleted', localFileId: 'deleted', type: 'local' };
  const h = snapshotHarness(JSON.stringify({ version: 1, current, queue: [current, { providerId: 'netease', id: 'netease:42' }] }));
  h.context.window.MineRadioProviderIntegration = providerHarness().integration;
  h.context.window.desktopWindow = { async listLocalMusicLibrary() { return { ok: true, tracks: [] }; } };
  h.context.cloneSong = song => ({ ...song });
  h.context.persistentLocalLibraryTracks = [];
  vm.runInContext(source('public/js/modules/06-lyrics/05-upload-dragdrop.js'), h.context);
  h.context.restoreLastPlaybackSnapshot();
  await h.context.restorePersistedLocalLibrary();
  assert.deepEqual(Array.from(h.context.playQueue, track => track.id), ['netease:42']);
  assert.equal(h.context.currentIdx, -1);
  assert.equal(h.context.currentLocalSong, null);
  assert.equal(h.context.pendingPlaybackResumeAt, 0);
  assert.equal(h.context.playCalls, 0);
  assert.equal(h.storage.has('mineradio-last-playback-v1'), false);
});

test('restored provider records never autoplay and resolve a fresh source when selected', async () => {
  const provider = providerHarness();
  const current = provider.integration.createQueueSnapshot({ providerId: 'netease', providerTrackId: '42', id: 'netease:42', name: '用户歌曲' });
  const serialized = JSON.stringify({ version: 1, currentIdx: 0, currentTime: 22, duration: 180, playing: true, current, queue: [current] });
  const h = snapshotHarness(serialized);
  h.context.window.MineRadioProviderIntegration = provider.integration;

  assert.equal(h.context.restoreLastPlaybackSnapshot(), true);
  assert.equal(h.context.currentIdx, 0);
  assert.equal(h.context.queueItemKey(h.context.playQueue[0]), 'netease:42');
  assert.equal(h.context.scheduleStartupAutoplayFromSnapshot('test'), false);
  assert.equal(h.context.playCalls, 0);

  const resolved = await provider.integration.resolveForPlayback(h.context.playQueue[0]);
  assert.equal(resolved.playbackSource.mode, 'authorized-url');
  assert.match(resolved.mediaUrl, /fresh\.mp3/);
  assert.deepEqual(provider.calls, [['resolvePlayback', 'netease:42']]);
});

test('logout or account replacement discards an in-flight authorized playback URL', async () => {
  const provider = providerHarness();
  let finish;
  provider.setPlaybackResolver((track) => new Promise((resolve) => {
    finish = () => resolve(Object.assign({}, track, {
      mediaUrl: 'https://media.example/stale.mp3',
      playbackSource: { mode: 'authorized-url', mediaUrl: 'https://media.example/stale.mp3' },
    }));
  }));
  const pending = provider.integration.resolveForPlayback({ providerId: 'netease', providerTrackId: '42', id: 'netease:42', name: '用户歌曲' });
  await new Promise(setImmediate);
  provider.setState({ requiresAuthentication: true, authenticated: false, authAttemptId: 'attempt-2', account: null });
  finish();

  assert.equal(await pending, null);
  assert.deepEqual(provider.calls, [['resolvePlayback', 'netease:42']]);
});

test('the ephemeral playback lease becomes invalid during account replacement', async () => {
  const provider = providerHarness();
  const resolved = await provider.integration.resolveForPlayback({ providerId: 'netease', providerTrackId: '42', id: 'netease:42' });
  assert.equal(typeof resolved.__providerPlaybackLeaseValid, 'function');
  assert.equal(resolved.__providerPlaybackLeaseValid(), true);
  assert.equal(Object.keys(resolved).includes('__providerPlaybackLeaseValid'), false);
  provider.setState({ requiresAuthentication: true, authenticated: false, authAttemptId: 'attempt-2', account: null });
  assert.equal(resolved.__providerPlaybackLeaseValid(), false);
});

test('a later playback selection supersedes an older unresolved provider request', async () => {
  const provider = providerHarness();
  let finishFirst;
  provider.setPlaybackResolver((track) => {
    const resolved = Object.assign({}, track, {
      mediaUrl: `https://media.example/${track.providerTrackId}.mp3`,
      playbackSource: { mode: 'authorized-url', mediaUrl: `https://media.example/${track.providerTrackId}.mp3` },
    });
    if (track.providerTrackId !== 'first') return Promise.resolve(resolved);
    return new Promise((resolve) => { finishFirst = () => resolve(resolved); });
  });

  const first = provider.integration.resolveForPlayback({ providerId: 'netease', providerTrackId: 'first', id: 'netease:first' });
  await new Promise(setImmediate);
  const second = await provider.integration.resolveForPlayback({ providerId: 'netease', providerTrackId: 'second', id: 'netease:second' });
  finishFirst();

  assert.equal(second.id, 'netease:second');
  assert.equal(await first, null);
});

function fakeMedia(play) {
  const listeners = new Map();
  return {
    src: 'blob:current', currentTime: 31, duration: 180, paused: false, pauses: 0, loads: 0, plays: 0,
    muted: false, autoplay: false, playbackRate: 1, preload: 'auto',
    onended() {}, onloadedmetadata() {},
    addEventListener(name, listener) { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(listener); },
    removeEventListener(name, listener) { listeners.get(name)?.delete(listener); },
    pause() { this.pauses++; this.paused = true; },
    load() { this.loads++; this.currentTime = 0; },
    async play() { this.plays++; await play(this); this.paused = false; },
    listenerCount() { return Array.from(listeners.values()).reduce((sum, group) => sum + group.size, 0); },
  };
}

test('decode rejection does not touch the live media element or publish a new queue item', async () => {
  const h = providerHarness();
  const media = fakeMedia(async () => {});
  h.window.audioCtx.decodeAudioData = async () => { throw new Error('decode failure'); };
  h.window.audio = media;
  const track = await h.integration.resolveForPlayback({ providerId: 'netease', id: '42' });
  assert.equal(await h.integration.stagePlayback(track), null);
  assert.equal(h.window.audio, media);
  assert.equal(media.src, 'blob:current');
  assert.equal(media.currentTime, 31);
  assert.equal(media.paused, false);
  assert.equal(media.muted, false);
  assert.equal(media.listenerCount(), 0);
  assert.equal(media.pauses + media.loads + media.plays, 0);
});

test('logout during byte validation leaves the current source untouched and never commits the candidate', async () => {
  const h = providerHarness();
  let finish;
  const media = fakeMedia(async () => {});
  h.window.fetch = () => new Promise(resolve => { finish = () => resolve(new Response(new Uint8Array([1]))); });
  h.window.audio = media;
  const track = await h.integration.resolveForPlayback({ providerId: 'netease', id: '42' });
  const stage = h.integration.stagePlayback(track);
  await new Promise(setImmediate);
  h.setState({ requiresAuthentication: true, authenticated: false, account: null });
  finish();
  assert.equal(await stage, null);
  assert.equal(media.src, 'blob:current');
  assert.equal(media.currentTime, 31);
  assert.equal(media.paused, false);
  assert.equal(media.listenerCount(), 0);
  assert.equal(media.pauses + media.loads + media.plays, 0);
});

test('successful media validation supplies a verified ephemeral blob without starting another player', async () => {
  const h = providerHarness();
  const media = fakeMedia(async () => {});
  h.window.audio = media;
  const track = await h.integration.resolveForPlayback({ providerId: 'netease', id: '42' });
  const stage = await h.integration.stagePlayback(track, { resumeAt: 12 });
  assert.equal(stage.media, media);
  assert.match(stage.sourceUrl, /^blob:/);
  assert.equal(media.src, 'blob:current');
  assert.equal(media.pauses + media.loads + media.plays, 0);
  media.src = stage.sourceUrl;
  assert.equal(stage.commit(), true);
  assert.equal(media.currentTime, 31);
  assert.equal(media.muted, false);
  assert.equal(media.paused, false);
  assert.equal(media.listenerCount(), 0);
  assert.equal(stage.commit(), false);
  media.src = 'blob:local-next';
  h.integration.releaseUnusedMediaSource();
  await assert.rejects(fetch(stage.sourceUrl));
});

test('network and size-limit failures leave the playing item unchanged', async () => {
  for (const response of [() => Promise.reject(new Error('offline')), () => Promise.resolve(new Response('oversized', { headers: { 'Content-Length': '999999999' } }))]) {
    const h = providerHarness();
    const media = h.window.audio = fakeMedia(async () => {});
    h.window.fetch = response;
    const track = await h.integration.resolveForPlayback({ providerId: 'netease', id: '42' });
    assert.equal(await h.integration.stagePlayback(track), null);
    assert.equal(media.src, 'blob:current');
    assert.equal(media.pauses + media.loads + media.plays, 0);
  }
});

test('ordinary authorized streaming does not authorize downloading bytes for preflight', async () => {
  const h = providerHarness();
  const media = h.window.audio = fakeMedia(async () => {});
  h.setPlaybackResolver(track => ({ ...track, playbackSource: { mode: 'authorized-url', mediaUrl: 'https://media.example/stream' } }));
  let fetched = false;
  h.window.fetch = async () => { fetched = true; return new Response(''); };
  const track = await h.integration.resolveForPlayback({ providerId: 'netease', id: '42' });
  assert.equal(await h.integration.stagePlayback(track), null);
  assert.equal(fetched, false);
  assert.equal(media.plays + media.loads + media.pauses, 0);
});

test('byte validation omits credentials and rejects streamed overflow and oversized decoded audio', async () => {
  const h = providerHarness();
  const media = h.window.audio = fakeMedia(async () => {});
  let request;
  h.window.fetch = async (_url, options) => {
    request = options;
    return new Response(new ReadableStream({ start(controller) {
      controller.enqueue(new Uint8Array(16 * 1024 * 1024));
      controller.enqueue(new Uint8Array(17 * 1024 * 1024));
      controller.close();
    } }));
  };
  let track = await h.integration.resolveForPlayback({ providerId: 'netease', id: '42' });
  assert.equal(await h.integration.stagePlayback(track), null);
  assert.equal(request.credentials, 'omit');
  assert.equal(request.redirect, 'error');
  assert.equal(request.cache, 'no-store');
  assert.equal(request.referrerPolicy, 'no-referrer');
  h.window.fetch = async () => new Response(new Uint8Array([1]));
  h.window.audioCtx.decodeAudioData = async () => ({ duration: 8000, length: 384000000, numberOfChannels: 8, sampleRate: 48000 });
  track = await h.integration.resolveForPlayback({ providerId: 'netease', id: '42' });
  assert.equal(await h.integration.stagePlayback(track), null);
  assert.equal(media.pauses + media.plays + media.loads, 0);
});

test('cancel after validation revokes the candidate blob exactly once without altering the current player', async () => {
  const h = providerHarness();
  const revoked = [];
  h.window.URL = { createObjectURL: URL.createObjectURL, revokeObjectURL(value) { revoked.push(value); URL.revokeObjectURL(value); } };
  const media = h.window.audio = fakeMedia(async () => {});
  const track = await h.integration.resolveForPlayback({ providerId: 'netease', id: '42' });
  const stage = await h.integration.stagePlayback(track);
  const candidateUrl = stage.sourceUrl;
  h.integration.invalidatePlaybackRequests();
  stage.cancel();
  assert.deepEqual(revoked, [candidateUrl]);
  assert.equal(stage.commit(), false);
  assert.equal(media.pauses + media.plays + media.loads, 0);
});
