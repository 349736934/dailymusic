'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const appRoot = path.resolve(__dirname, '..');

function read(relativePath) {
  return fs.readFileSync(path.join(appRoot, relativePath), 'utf8');
}

function extractFunction(source, name) {
  const marker = `function ${name}(`;
  const start = source.indexOf(marker);
  assert.notEqual(start, -1, `expected production function ${name}()`);
  const opening = source.indexOf('{', start + marker.length);
  let depth = 0;
  let quote = '';
  let escaped = false;
  for (let index = opening; index < source.length; index += 1) {
    const character = source[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === quote) quote = '';
      continue;
    }
    if (character === '"' || character === "'" || character === '`') { quote = character; continue; }
    if (character === '{') depth += 1;
    if (character === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  throw new Error(`unterminated function ${name}`);
}

function playbackFunctions() {
  const source = read('public/js/modules/05-playback/13-playback-start-audio.js');
  return [
    'isUsableTimedLocalLyric', 'hasRealTimedLyric',
    'clearLocalCaptionProgressSubscription',
    'isCurrentLocalCaptionTarget',
    'applyAutomaticCaptionUpdate',
    'startLocalAutomaticCaptions',
    'applyLocalTrackLyricOnDemand',
  ].map((name) => extractFunction(source, name)).join('\n');
}

function flushAsyncWork() {
  return new Promise((resolve) => setImmediate(resolve));
}

function createPlaybackHarness(readResult) {
  let progressListener = null;
  let progressUnsubscribed = 0;
  const captionRequest = {};
  captionRequest.promise = new Promise((resolve) => { captionRequest.resolve = resolve; });
  const captionCalls = [];
  const applied = [];
  const song = { id: 'local:track-a', localFileId: 'track-a', localKey: 'track-a', hasLyric: !!(readResult && readResult.lyric) };
  const playback = { src: 'blob:track-a', currentTime: 8.25 };
  const queue = [song];
  const visuals = { preset: 7, energy: 0.42 };
  const window = {
    desktopWindow: {
      async readLocalMusicLyric() { return readResult; },
      onLocalMusicCaptionProgress(listener) {
        progressListener = listener;
        return function unsubscribe() { progressUnsubscribed += 1; progressListener = null; };
      },
      requestLocalMusicCaptions(localFileId, options) {
        captionCalls.push({ localFileId, options });
        return captionRequest.promise;
      },
    },
  };
  const context = {
    Promise,
    console,
    currentLocalSong: song,
    trackSwitchToken: 7,
    localCaptionProgressUnsubscribe: null,
    cancelPendingTrackFallbackLyrics() {},
    setOriginalLyricsState() {},
    withLyricFallback(lines) { return lines; },
    applyPreferredLyricsForCurrent() {},
    queueItemKey(value) { return value && value.localKey; },
    applyFetchedLyricResponse(target, token, response) {
      applied.push({ target, token, lyric: response.lyric });
    },
    window,
  };
  vm.runInNewContext(`${playbackFunctions()}\nthis.api = { applyLocalTrackLyricOnDemand };`, context);
  return {
    applied,
    captionCalls,
    captionRequest,
    context,
    playback,
    queue,
    song,
    visuals,
    get progressListener() { return progressListener; },
    get progressUnsubscribed() { return progressUnsubscribed; },
  };
}

test('keeps a synchronized local lyric and does not start automatic transcription', async () => {
  const harness = createPlaybackHarness({
    ok: true,
    lyric: '[00:00.000]Existing synchronized lyric',
    lyricSource: 'sidecar',
  });

  harness.context.api.applyLocalTrackLyricOnDemand(harness.song, 7);
  await flushAsyncWork();

  assert.equal(harness.applied.at(-1).lyric, '[00:00.000]Existing synchronized lyric');
  assert.equal(harness.captionCalls.length, 0);
});

test('replaces plain embedded text with progressive automatic captions without mutating playback state', async () => {
  const harness = createPlaybackHarness({
    ok: true,
    lyric: 'Plain embedded lyric without timestamps',
    lyricSource: 'embedded',
  });
  const playbackBefore = { ...harness.playback };
  const queueBefore = harness.queue.slice();
  const visualsBefore = { ...harness.visuals };

  harness.context.api.applyLocalTrackLyricOnDemand(harness.song, 7);
  await flushAsyncWork();
  assert.equal(harness.captionCalls.length, 1);
  assert.equal(harness.captionCalls[0].localFileId, 'track-a');
  assert.equal(harness.captionCalls[0].options.generation, 7);
  assert.equal(harness.song.captionStatus, 'generating');

  harness.progressListener({
    ok: true,
    status: 'working',
    localFileId: 'track-a',
    generation: 7,
    lyric: '[00:00.000]Private captions',
    lyricSource: 'transcribed',
  });
  assert.equal(harness.applied.at(-1).lyric, '[00:00.000]Private captions');
  assert.equal(harness.song.lyricSource, 'transcribed');

  harness.captionRequest.resolve({
    ok: true,
    status: 'complete',
    localFileId: 'track-a',
    generation: 7,
    lyric: '[00:00.000]Private captions\n[00:01.000]stay local',
    lyricSource: 'transcribed',
  });
  await flushAsyncWork();

  assert.equal(harness.applied.at(-1).lyric, '[00:00.000]Private captions\n[00:01.000]stay local');
  assert.equal(harness.progressUnsubscribed, 1);
  assert.deepEqual(harness.playback, playbackBefore);
  assert.deepEqual(harness.queue, queueBefore);
  assert.deepEqual(harness.visuals, visualsBefore);
});

test('ignores caption progress after the playback token changes', async () => {
  const harness = createPlaybackHarness({ ok: true, lyric: '', lyricSource: '' });
  harness.context.api.applyLocalTrackLyricOnDemand(harness.song, 7);
  await flushAsyncWork();
  const listener = harness.progressListener;
  harness.context.trackSwitchToken = 8;

  listener({
    ok: true,
    status: 'working',
    localFileId: 'track-a',
    generation: 7,
    lyric: '[00:00.000]stale caption',
    lyricSource: 'transcribed',
  });

  assert.equal(harness.applied.some((entry) => entry.lyric.includes('stale caption')), false);
  harness.captionRequest.resolve({
    ok: true,
    status: 'complete',
    localFileId: 'track-a',
    generation: 7,
    lyric: '[00:00.000]stale final caption',
    lyricSource: 'transcribed',
  });
  await flushAsyncWork();
  assert.equal(harness.song.captionStatus, 'generating');
});

test('Chrome lyrics runtime applies a tested aligned result through the existing lyric renderer', async () => {
  const harness = createPlaybackHarness({ ok: true, lyric: 'Plain user lyric', lyricSource: 'embedded' });
  harness.context.window.MineRadioLyricsRuntime = {
    async resolveLocalTrack(track, options) {
      assert.equal(track, harness.song);
      assert.equal(options.generation, 7);
      return { kind: 'timed', source: 'aligned:embedded', lyric: '[00:00.500]Plain user lyric' };
    },
  };
  harness.context.api.applyLocalTrackLyricOnDemand(harness.song, 7);
  await flushAsyncWork();
  assert.equal(harness.applied.at(-1).lyric, '[00:00.500]Plain user lyric');
  assert.equal(harness.song.lyricSource, 'aligned:embedded');
  assert.equal(harness.song.captionStatus, 'complete');
  assert.equal(harness.captionCalls.length, 0);
});

test('caption source labels use the optional central translator with Chinese fallbacks', () => {
  const source = read('public/js/modules/05-playback/06-track-detail-lyrics-actions.js');
  const code = [
    extractFunction(source, 'localCaptionUiText'),
    extractFunction(source, 'lyricSourceLabelForSong'),
    'this.label = lyricSourceLabelForSong;',
  ].join('\n');
  const fallbackContext = { window: {}, lyricSourceMode: 'original', lyricsTimingSource: 'lrc-line' };
  vm.runInNewContext(code, fallbackContext);
  assert.equal(fallbackContext.label({ lyricSource: 'transcribed' }), '自动字幕');
  assert.equal(fallbackContext.label({ captionStatus: 'generating' }), '正在生成自动字幕…');

  const translatedContext = {
    window: { MineRadioI18n: { t(key) { return key === 'captions.source' ? 'Automatic captions' : ''; } } },
    lyricSourceMode: 'original',
    lyricsTimingSource: 'lrc-line',
  };
  vm.runInNewContext(code, translatedContext);
  assert.equal(translatedContext.label({ lyricSource: 'transcribed' }), 'Automatic captions');
});
