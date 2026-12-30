'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const appRoot = path.resolve(__dirname, '..');
const captionCore = require('../chrome-extension-src/local-caption-core.js');
const localLibraryCore = require('../chrome-extension-src/local-library-core.js');

function read(relativePath) {
  return fs.readFileSync(path.join(appRoot, relativePath), 'utf8');
}

function createIndexedDb(initialStores) {
  const stores = new Map(Object.entries(initialStores || {}).map(([name, rows]) => [
    name,
    new Map((rows || []).map((row) => [row.id || row.localFileId, { ...row }])),
  ]));

  const database = {
    objectStoreNames: { contains(name) { return stores.has(name); } },
    createObjectStore(name) {
      stores.set(name, new Map());
      return { createIndex() {} };
    },
    transaction(name) {
      const rows = stores.get(name);
      if (!rows) throw new Error(`missing object store ${name}`);
      const transaction = {
        error: null,
        objectStore() {
          return {
            get(key) {
              const request = {};
              queueMicrotask(() => {
                request.result = rows.get(key);
                if (request.onsuccess) request.onsuccess();
              });
              return request;
            },
            getAll() {
              const request = {};
              queueMicrotask(() => {
                request.result = Array.from(rows.values());
                if (request.onsuccess) request.onsuccess();
              });
              return request;
            },
            put(value) {
              rows.set(value.localFileId || value.id, { ...value });
              queueMicrotask(() => { if (transaction.oncomplete) transaction.oncomplete(); });
            },
            delete(key) {
              rows.delete(key);
              queueMicrotask(() => { if (transaction.oncomplete) transaction.oncomplete(); });
            },
          };
        },
      };
      return transaction;
    },
  };

  return {
    stores,
    indexedDB: {
      open() {
        const request = { result: database };
        queueMicrotask(() => { if (request.onsuccess) request.onsuccess(); });
        return request;
      },
    },
  };
}

function createHarness({ tracks, captions, lyrics, engineRequest }) {
  const memory = createIndexedDb({ tracks, playlists: [], captions: captions || [], lyrics: lyrics || [], tombstones: [], syncMeta: [], syncBackups: [] });
  const progress = [];
  let engineRequests = 0;
  let engineOptions;
  const document = {
    documentElement: { dataset: {} },
    addEventListener() {},
  };
  const window = {
    MineRadioLocalLibraryCore: localLibraryCore,
    MineRadioCaptionCore: captionCore,
    MineRadioCaptionEngine: {
      create(options) {
        engineOptions = options;
        return {
          async request(localFileId, requestOptions) {
            engineRequests += 1;
            return engineRequest(localFileId, requestOptions, options);
          },
          cancel() {},
          dispose() {},
        };
      },
    },
    fetch() { return Promise.resolve({ ok: true }); },
    addEventListener() {},
  };
  const context = {
    Array,
    Blob,
    Map,
    Promise,
    Response,
    Set,
    TextEncoder,
    URL,
    WeakMap,
    chrome: { runtime: { getURL(value) { return `chrome-extension://test/${value}`; } } },
    crypto: globalThis.crypto,
    document,
    indexedDB: memory.indexedDB,
    location: { href: 'chrome-extension://test/app/index.html', origin: 'chrome-extension://test' },
    localStorage: { getItem() { return null; }, setItem() {} },
    MutationObserver: class { observe() {} },
    navigator: { clipboard: { readText: async () => '', writeText: async () => {} } },
    queueMicrotask,
    window,
  };
  window.window = window;
  window.document = document;
  vm.runInNewContext(read('chrome-extension-src/extension-local.js'), context);
  const unsubscribe = window.desktopWindow.onLocalMusicCaptionProgress((result) => progress.push(result));

  return {
    api: window.desktopWindow,
    window,
    memory,
    progress,
    unsubscribe,
    get engineRequests() { return engineRequests; },
    get engineOptions() { return engineOptions; },
  };
}

test('Chrome local playback reports memory-only beat caching without requesting a missing server route', async () => {
  const harness = createHarness({ tracks: [], engineRequest: async () => ({ ok: false }) });

  const response = await harness.window.fetch('/api/beatmap/cache/status?t=1');
  const data = await response.json();

  assert.equal(response.ok, true);
  assert.deepEqual(JSON.parse(JSON.stringify(data)), {
    enabled: false,
    mode: 'memory-only',
    reason: 'CHROME_LOCAL_EDITION',
  });
});

test('caches a completed transcription and reuses it without a second worker job', async () => {
  const track = {
    id: 'track-a',
    relativePath: 'Music/track-a.wav',
    size: 48000,
    lastModified: 123,
    blob: new Blob(['audio']),
  };
  const harness = createHarness({
    tracks: [track],
    engineRequest: async (localFileId, options, engine) => {
      const result = {
        ok: true,
        status: 'complete',
        localFileId,
        language: 'en',
        progress: 1,
        segments: [{ start: 0, end: 1, text: 'Private captions' }],
        lyric: '[00:00.000]Private captions',
        lyricSource: 'transcribed',
        modelVersion: engine.modelVersion,
      };
      engine.emit({ ...result, status: 'working', progress: 0.5 });
      return result;
    },
  });

  const first = await harness.api.requestLocalMusicCaptions('local:track-a', { generation: 7 });
  const second = await harness.api.requestLocalMusicCaptions('track-a', { generation: 7 });

  assert.equal(first.status, 'complete');
  assert.equal(second.cached, true);
  assert.equal(second.lyric, '[00:00.000]Private captions');
  assert.equal(harness.engineRequests, 1);
  assert.equal(harness.progress.length, 1);
  assert.equal(harness.progress[0].generation, 7);
});

test('invalidates a caption record after the local file identity changes', async () => {
  const track = {
    id: 'track-b',
    relativePath: 'Music/track-b.wav',
    size: 99000,
    lastModified: 456,
    blob: new Blob(['audio']),
  };
  const stale = {
    localFileId: 'track-b',
    schemaVersion: 1,
    fingerprint: 'Music/track-b.wav|98000|456',
    modelVersion: 'onnx-community/whisper-tiny@ff4177021cc41f7db950912b73ea4fdf7d01d8e7',
    status: 'complete',
    lyric: '[00:00.000]Old caption',
  };
  const harness = createHarness({
    tracks: [track],
    captions: [stale],
    engineRequest: async (localFileId, options, engine) => ({
      ok: true,
      status: 'complete',
      localFileId,
      language: 'zh',
      progress: 1,
      segments: [{ start: 0, end: 1, text: '新字幕' }],
      lyric: '[00:00.000]新字幕',
      lyricSource: 'transcribed',
      modelVersion: engine.modelVersion,
    }),
  });

  const result = await harness.api.requestLocalMusicCaptions('track-b', { generation: 9 });

  assert.equal(result.lyric, '[00:00.000]新字幕');
  assert.equal(result.cached, false);
  assert.equal(harness.engineRequests, 1);
});

test('retries an old no-vocals result instead of caching silence forever', async () => {
  const track = {
    id: 'track-silence',
    relativePath: 'Music/track-silence.wav',
    size: 12000,
    lastModified: 987,
    blob: new Blob(['audio']),
  };
  const harness = createHarness({
    tracks: [track],
    captions: [{
      localFileId: track.id,
      schemaVersion: 1,
      fingerprint: captionCore.captionFingerprint(track),
      modelVersion: 'onnx-community/whisper-tiny@ff4177021cc41f7db950912b73ea4fdf7d01d8e7',
      status: 'no-vocals',
      lyric: '',
      segments: [],
      createdAt: 0,
    }],
    engineRequest: async (localFileId, options, engine) => ({
      ok: true,
      status: 'complete',
      localFileId,
      language: 'en',
      progress: 1,
      segments: [{ start: 0, end: 1, text: 'Speech appeared' }],
      lyric: '[00:00.000]Speech appeared',
      lyricSource: 'transcribed',
      modelVersion: engine.modelVersion,
    }),
  });

  const result = await harness.api.requestLocalMusicCaptions(track.id);

  assert.equal(result.lyric, '[00:00.000]Speech appeared');
  assert.equal(harness.engineRequests, 1);
});

test('unsubscribing from progress prevents later caption notifications', async () => {
  const track = {
    id: 'track-c',
    relativePath: 'Music/track-c.wav',
    size: 1000,
    lastModified: 789,
    blob: new Blob(['audio']),
  };
  const harness = createHarness({
    tracks: [track],
    engineRequest: async (localFileId, options, engine) => {
      engine.emit({ ok: true, status: 'working', localFileId, generation: options.generation, progress: 0.25 });
      return { ok: true, status: 'no-vocals', localFileId, language: '', progress: 1, lyric: '', lyricSource: 'transcribed', modelVersion: engine.modelVersion };
    },
  });
  harness.unsubscribe();

  await harness.api.requestLocalMusicCaptions('track-c', { generation: 11 });

  assert.deepEqual(harness.progress, []);
});

test('versioned lyric resolver cache stays local and rejects incompatible records', async () => {
  const harness = createHarness({ tracks: [], engineRequest: async () => ({ ok: false }) });
  const payload = {
    schemaVersion: 1,
    fingerprint: `fp1:${'d'.repeat(64)}`,
    lyric: '[00:00.000]Aligned private lyric',
    source: 'aligned:embedded',
    kind: 'timed',
  };
  assert.equal((await harness.api.writeLyricCache('track-cache', payload)).ok, true);
  const hit = await harness.api.readLyricCache('track-cache');
  assert.equal(hit.ok, true);
  assert.equal(hit.hit, true);
  assert.equal(hit.payload.lyric, payload.lyric);
  assert.equal(harness.memory.stores.get('lyrics').get('track-cache').localFileId, 'track-cache');

  await assert.rejects(
    harness.api.writeLyricCache('track-cache', { schemaVersion: 99, lyric: 'bad' }),
    /LYRIC_CACHE_INVALID/,
  );
});
