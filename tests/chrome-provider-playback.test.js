'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
function read(file) { return fs.readFileSync(path.join(root, file), 'utf8'); }

function playerControlHarness() {
  const source = read('public/js/modules/05-playback/14-player-controls.js');
  const start = source.indexOf('function nextTrack');
  const end = source.indexOf('function playModeLabel', start);
  const calls = [];
  const storage = new Map([['last', 'old-playback']]);
  const context = vm.createContext({
    Promise,
    Math,
    Number,
    isFinite,
    playQueue: [],
    currentIdx: -1,
    playMode: 'loop',
    playToggleBusy: false,
    queueHydrationState: null,
    currentLocalSong: null,
    startupRestoreHomePending: false,
    pendingPlaybackResumeAt: 0,
    restoredLastPlaybackSnapshot: null,
    audio: { paused: false, src: 'blob:current', pause() { this.paused = true; }, removeAttribute() { this.src = ''; }, load() {} },
    playing: true,
    LAST_PLAYBACK_STORE_KEY: 'last',
    window: { __MINERADIO_LOCAL_EDITION__: true },
    trackSwitchToken: 1,
    localStorage: { removeItem(key) { storage.delete(key); } },
    forcePlaybackControlsInteractive() {},
    setPlayIcon() {},
    hideLoading() {},
    resetPlaybackAudioGraphForSourceSwitch() {},
    playQueueAt(index) { calls.push(index); return Promise.resolve(false); },
    safeRenderQueuePanel() {},
    safeShelfRebuild() {},
    updateCustomCoverButton() {},
    updateCustomLyricControls() {},
    updateEmptyHomeVisibility() {},
    cancelPlaylistQueueHydration() {},
  });
  vm.runInContext(source.slice(start, end), context);
  return { context, calls, storage };
}

test('logout while fast-resume play is pending cannot restart old-account audio', async () => {
  const h = playerControlHarness();
  let allowed = true;
  let finish;
  Object.assign(h.context, {
    setTimeout, clearTimeout, console, trackSwitchToken: 7,
    restorePlaybackGain() {}, switchPlaybackVisualToEmily() {},
    applyAudioOutputDevice() {}, ensurePlaybackAudioGraph() {}, ensureAudiblePlaybackGain() {},
    schedulePlaybackAnalyserRecovery() {}, schedulePlaybackStallRecovery() {},
    queueItemKey: song => song.id,
  });
  const source = read('public/js/modules/05-playback/14-player-controls.js');
  vm.runInContext(source.slice(0, source.indexOf('function setPlayIcon')), h.context);
  h.context.playQueue = [{ id: 'netease:42', __providerPlaybackLeaseValid: () => allowed }];
  h.context.currentIdx = 0;
  h.context.playing = false;
  const media = h.context.audio;
  media.paused = true;
  media.__mineradioQueueItemKey = 'netease:42';
  media.play = () => new Promise(resolve => { finish = () => { media.paused = false; resolve(); }; });
  const pending = h.context.resumePausedAudioFast({ manual: true });
  allowed = false;
  finish();
  assert.equal(await pending, false);
  assert.equal(media.paused, true);
  assert.equal(h.context.playing, false);
});

test('shared playback calls the optional provider preflight before any player mutation', () => {
  const source = read('public/js/modules/05-playback/13-playback-start-audio.js');
  const start = source.indexOf('async function playQueueAt');
  const end = source.indexOf("markPlayPhase('session-finalize')", start);
  const prefix = source.slice(start, end);
  assert.match(prefix, /prepareProviderQueueTrack/);
  assert.match(prefix, /if \(!preparedProviderTrack\) return false/);
  assert.equal(source.indexOf('prepareProviderQueueTrack', start) < source.indexOf('currentIdx = idx', start), true);
  assert.doesNotMatch(prefix.slice(0, prefix.indexOf('prepareProviderQueueTrack')), /audio\.pause|resetLyrics|trackSwitchToken\+\+|currentIdx\s*=/);
});

test('queue identity and restart snapshots retain provider-qualified ids', () => {
  const source = read('public/js/modules/05-playback/09-queue-snapshot-autoplay.js');
  assert.match(source, /song\.providerId/);
  assert.match(source, /song\.providerTrackId/);
  assert.match(source, /'providerId', 'providerTrackId'/);
});

test('resolved provider media bypasses local captions and the obsolete desktop audio proxy', () => {
  const source = read('public/js/modules/05-playback/13-playback-start-audio.js');
  assert.match(source, /preparedProviderTrack\.mediaUrl/);
  assert.match(source, /directMedia:\s*true/);
  assert.match(source, /data\.directMedia\s*\?\s*data\.url/);
  const localBranch = source.slice(source.indexOf('var chromePlaybackProvider'), source.indexOf("safePlaybackStep('show-loading'"));
  assert.match(localBranch, /chromePlaybackProvider === 'local'/);
  assert.match(localBranch, /!chromePlaybackProvider\s*&&\s*\(song\.type === 'local' \|\| song\.localUrl\)/);
});

test('failed next and previous provider selections retain the playing queue identity', async () => {
  const h = playerControlHarness();
  h.context.playQueue = [
    { id: 'local:1', providerId: 'local' },
    { id: 'netease:1', providerId: 'netease' },
    { id: 'spotify:1', providerId: 'spotify' },
  ];
  h.context.currentIdx = 0;
  h.context.nextTrack(true);
  await new Promise(setImmediate);
  assert.equal(h.context.currentIdx, 0);
  assert.equal(h.context.playQueue[h.context.currentIdx].id, 'local:1');

  h.context.currentIdx = 2;
  h.context.prevTrack(true);
  await new Promise(setImmediate);
  assert.equal(h.context.currentIdx, 2);
  assert.equal(h.context.playQueue[h.context.currentIdx].id, 'spotify:1');
  assert.deepEqual(h.calls, [1, 1]);
});

test('removing a different mixed-queue item preserves the selected qualified identity', () => {
  const h = playerControlHarness();
  h.context.playQueue = [
    { id: 'local:42', providerId: 'local' },
    { id: 'netease:42', providerId: 'netease' },
    { id: 'spotify:42', providerId: 'spotify' },
  ];
  h.context.currentIdx = 1;
  h.context.removeFromQueue(0);
  assert.deepEqual(Array.from(h.context.playQueue, (song) => song.id), ['netease:42', 'spotify:42']);
  assert.equal(h.context.currentIdx, 0);
  assert.equal(h.context.playQueue[h.context.currentIdx].id, 'netease:42');
});

test('removing the playing item stops it instead of identifying neighboring audio as current', () => {
  const h = playerControlHarness();
  h.context.playQueue = [
    { id: 'local:42', providerId: 'local' },
    { id: 'netease:42', providerId: 'netease' },
    { id: 'spotify:42', providerId: 'spotify' },
  ];
  h.context.currentIdx = 1;
  h.context.removeFromQueue(1);
  assert.deepEqual(Array.from(h.context.playQueue, (song) => song.id), ['local:42', 'spotify:42']);
  assert.equal(h.context.currentIdx, -1);
  assert.equal(h.context.audio.paused, true);
  assert.equal(h.context.playing, false);
  assert.equal(h.storage.has('last'), false, 'removed current must not return after restart');
  assert.equal(h.context.trackSwitchToken, 2, 'late callbacks for the removed current must be invalidated');
});
