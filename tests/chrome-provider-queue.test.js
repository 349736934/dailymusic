'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
function source(file) { return fs.readFileSync(path.join(root, file), 'utf8'); }

function completeProvider(id, capabilities, overrides = {}) {
  return Object.assign({
    id,
    async initialize() {},
    async search() { return []; },
    async getLibrary() { return { count: 0, tracks: [] }; },
    async getPlaylists() { return []; },
    async getTrack(track) { return track; },
    async play(track) { return track; },
    async getArtwork() { return ''; },
    getCapabilities() { return capabilities; },
  }, overrides);
}

function harness(playback) {
  const calls = [];
  const window = {
    playQueue: [], currentIdx: -1,
    showToast(message) { calls.push(['toast', message]); },
    safeRenderQueuePanel(reason) { calls.push(['render', reason]); },
    scheduleShelfRebuild(reason) { calls.push(['shelf', reason]); },
    async playQueueAt(index, options) { calls.push(['playQueueAt', index, options]); return true; },
    MineRadioI18n: { t(key) { return key === 'providers.playbackUnavailable' ? 'Playback unavailable' : key; } },
  };
  const context = vm.createContext({ Map, Object, Promise, String, console, window });
  vm.runInContext(source('chrome-extension-src/providers/models.js'), context);
  vm.runInContext(source('chrome-extension-src/providers/music-provider.js'), context);
  const models = window.MineRadioProviderModels;
  window.MineRadioMusicProviders.register(completeProvider('local', models.normalizeCapabilities({ playback: true })));
  window.MineRadioMusicProviders.register(completeProvider('netease', models.normalizeCapabilities({ playback, playlistDetails: true, lyrics: true, recommendations: true, relatedTracks: true }), {
    async getPlaylist() { return { playlist: { id: 'netease:7', name: '用户列表' }, tracks: [] }; },
    async getLyrics() { return { lyric: '[00:01.00]用户歌词' }; },
    async getRecommendations() { return [{ id: '43', name: '推荐歌曲' }]; },
    async getRelatedTracks() { return [{ id: '44', name: '相关歌曲' }]; },
    async play(track) {
      calls.push(['providerPlay', track.id]);
      return Object.assign({}, track, { mediaUrl: 'https://media.example/42.mp3', localUrl: 'https://media.example/42.mp3', playable: true, expiresAt: 999999 });
    },
  }));
  vm.runInContext(source('chrome-extension-src/provider-integration.js'), context);
  return { calls, integration: window.MineRadioProviderIntegration, models, window };
}

function queueActionsHarness() {
  const context = vm.createContext({
    Number,
    Math,
    isFinite,
    playQueue: [],
    currentIdx: -1,
    playlist: [],
    homeForcedOpen: false,
    homeSuppressed: false,
    miniQueueOpen: false,
    cloneSong(song) { return Object.assign({}, song); },
    queueItemKey(song) { return String(song && song.id || ''); },
    safeRenderQueuePanel() {},
    safeShelfRebuild() {},
    saveLastPlaybackSnapshot() {},
    showToast() {},
    mineRadioT(key) { return key; },
    openArtistDetailForSong() {},
    setHomeControlsLocked() {},
    playQueueAt() { return Promise.resolve(true); },
    $results: { classList: { remove() {} } },
    $input: { value: '', blur() {} },
  });
  vm.runInContext(source('public/js/modules/05-playback/10-queue-actions.js'), context);
  return context;
}

test('provider-qualified records with the same source id remain distinct in a mixed queue', () => {
  const h = harness(true);
  const added = h.integration.addToQueue([
    h.models.normalizeTrack('local', { id: '42', name: 'Local 42', playable: true }),
    h.models.normalizeTrack('netease', { id: '42', name: '用户歌曲', artist: 'User Artist' }),
  ]);
  assert.deepEqual(Array.from(added, (track) => track.id), ['local:42', 'netease:42']);
  assert.deepEqual(Array.from(h.window.playQueue, (track) => track.id), ['local:42', 'netease:42']);
});

test('an unavailable remote playback preflight preserves queue, audio, index, captions, and visuals', async () => {
  const h = harness(false);
  h.window.playQueue = [{ id: 'local:one', providerId: 'local', name: 'Current' }];
  h.window.currentIdx = 0;
  h.window.audio = { currentTime: 37, paused: false, src: 'blob:local' };
  h.window.fx = { preset: 8, intensity: 1.4 };
  h.window.lyricsLines = [{ text: 'caption' }];
  const before = JSON.stringify({ queue: h.window.playQueue, currentIdx: h.window.currentIdx, time: h.window.audio.currentTime, src: h.window.audio.src, fx: h.window.fx, lyrics: h.window.lyricsLines });
  const result = await h.integration.playTrack(h.models.normalizeTrack('netease', { id: '42', name: '用户歌曲' }));
  const after = JSON.stringify({ queue: h.window.playQueue, currentIdx: h.window.currentIdx, time: h.window.audio.currentTime, src: h.window.audio.src, fx: h.window.fx, lyrics: h.window.lyricsLines });
  assert.equal(result, false);
  assert.equal(after, before);
  assert.equal(h.calls.some((call) => call[0] === 'providerPlay'), false);
  assert.equal(h.calls.some((call) => call[0] === 'toast' && call[1] === 'Playback unavailable'), true);
});

test('enabled remote playback passes a resolved candidate to the shared player without publishing early', async () => {
  const h = harness(true);
  let candidate;
  h.window.playQueueAt = async (index, options) => {
    assert.equal(h.window.playQueue.length, 0, 'the shared player owns queue publication after validation');
    candidate = options.providerRecord;
    assert.equal(options.providerPrepared, true);
    assert.equal(index, 0);
    return true;
  };
  const result = await h.integration.playTrack(h.models.normalizeTrack('netease', { id: '42', name: '用户歌曲', artist: 'User Artist' }));
  assert.equal(result, true);
  assert.equal(candidate.id, 'netease:42');
  assert.equal(candidate.localUrl, 'https://media.example/42.mp3');
  assert.equal(candidate.playbackSource.mode, 'authorized-url');
  assert.deepEqual(h.calls.filter((call) => call[0] === 'providerPlay').length, 1);
});

test('failed shared-player validation does not add or replace a remote queue entry', async () => {
  for (const existing of [false, true]) {
    const h = harness(true);
    h.window.playQueue = [{ providerId: 'local', id: 'local:a' }];
    if (existing) h.window.playQueue.push({ providerId: 'netease', id: 'netease:42', name: 'Original metadata' });
    const original = h.window.playQueue.slice();
    h.window.currentIdx = 0;
    h.window.playQueueAt = async () => false;
    assert.equal(await h.integration.playTrack({ providerId: 'netease', id: 'netease:42', name: 'Candidate' }), false);
    assert.deepEqual(h.window.playQueue, original);
    assert.equal(h.window.currentIdx, 0);
  }
});

test('metadata-only Local and remote records are unplayable without mutating current state', async () => {
  const h = harness(true);
  h.window.playQueue = [{ id: 'local:current', providerId: 'local', name: 'Current', localUrl: 'blob:current', playable: true }];
  h.window.currentIdx = 0;
  h.window.audio = { currentTime: 19, src: 'blob:current' };
  const before = JSON.stringify({ queue: h.window.playQueue, index: h.window.currentIdx, audio: h.window.audio });

  assert.equal(await h.integration.playTrack({ id: 'local:missing', providerId: 'local', name: 'Metadata only', playable: false }), false);
  assert.equal(JSON.stringify({ queue: h.window.playQueue, index: h.window.currentIdx, audio: h.window.audio }), before);
});

test('an imported Local object URL is playable without a redundant playable flag', async () => {
  const h = harness(true);
  const result = await h.integration.playTrack({
    id: 'local:imported',
    localFileId: 'imported',
    source: 'local',
    type: 'local',
    localUrl: 'blob:imported',
    localMissing: false,
    name: 'Imported track',
  });

  assert.equal(result, true);
  const candidate = h.calls.find(call => call[0] === 'playQueueAt')[2].providerRecord;
  assert.equal(candidate.id, 'local:imported');
  assert.equal(candidate.playable, true);
  assert.equal(candidate.playbackSource.mode, 'local-object-url');
  assert.equal(candidate.localUrl, 'blob:imported');
});

test('provider playlist and lyric operations stay on the owning provider', async () => {
  const h = harness(true);
  assert.equal((await h.integration.openPlaylist({ id: 'netease:7', providerId: 'netease' })).playlist.name, '用户列表');
  assert.equal((await h.integration.loadLyrics({ id: 'netease:42', providerId: 'netease' })).lyric, '[00:01.00]用户歌词');
});

test('provider discovery operations stay capability-gated and normalize source identity', async () => {
  const h = harness(false);
  const recommendations = await h.integration.loadRecommendations('netease');
  const related = await h.integration.loadRelatedTracks({ id: 'netease:42', providerId: 'netease' });

  assert.deepEqual(Array.from(recommendations, (track) => track.id), ['netease:43']);
  assert.deepEqual(Array.from(related, (track) => track.id), ['netease:44']);
  await assert.rejects(h.integration.loadRecommendations('qishui'), (error) => error.code === 'CAPABILITY_UNAVAILABLE');
});

test('mixed queue reorder and play-next keep the exact selected qualified record', () => {
  const h = queueActionsHarness();
  h.playQueue = [
    { id: 'local:42', name: 'Local' },
    { id: 'netease:42', name: 'NetEase' },
    { id: 'spotify:42', name: 'Spotify' },
  ];
  h.currentIdx = 1;

  assert.equal(h.moveQueueIndex(0, 2), true);
  assert.deepEqual(Array.from(h.playQueue, (song) => song.id), ['netease:42', 'spotify:42', 'local:42']);
  assert.equal(h.currentIdx, 0);
  h.queueSongNext({ id: 'local:42', name: 'Local duplicate' });
  assert.deepEqual(Array.from(h.playQueue, (song) => song.id), ['netease:42', 'local:42', 'spotify:42']);
  assert.equal(h.currentIdx, 0);
  assert.equal(h.playQueue[h.currentIdx].id, 'netease:42');
});
