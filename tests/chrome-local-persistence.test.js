'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const captionCore = require('../chrome-extension-src/local-caption-core.js');

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), 'utf8');
}

function createStorage(initial) {
  const values = new Map(Object.entries(initial || {}));
  return {
    values,
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); },
  };
}

function createIndexedDb(initialStores) {
  const stores = new Map(Object.entries(initialStores).map(([name, rows]) => [
    name,
    new Map(rows.map((row) => [row.id || row.localFileId, row])),
  ]));
  const database = {
    objectStoreNames: { contains(name) { return stores.has(name); } },
    createObjectStore(name) { stores.set(name, new Map()); return { createIndex() {} }; },
    transaction(name) {
      const rows = stores.get(name);
      const transaction = {
        error: null,
        objectStore() {
          return {
            get(key) {
              const request = {};
              queueMicrotask(() => { request.result = rows.get(key); if (request.onsuccess) request.onsuccess(); });
              return request;
            },
            getAll() {
              const request = {};
              queueMicrotask(() => { request.result = Array.from(rows.values()); if (request.onsuccess) request.onsuccess(); });
              return request;
            },
            put(value) {
              rows.set(value.id || value.localFileId, value);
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
    open() {
      const request = { result: database };
      queueMicrotask(() => { if (request.onsuccess) request.onsuccess(); });
      return request;
    },
  };
}

function createProfile() {
  const track = {
    id: 'qa-track',
    relativePath: 'Private/qa-track.wav',
    name: 'User Song 标题',
    artist: 'User Artist',
    size: 48000,
    lastModified: 123,
    duration: 8,
    blob: new Blob(['private audio']),
    importedAt: 10,
  };
  const caption = {
    localFileId: track.id,
    schemaVersion: 1,
    fingerprint: captionCore.captionFingerprint(track),
    modelVersion: 'onnx-community/whisper-tiny@ff4177021cc41f7db950912b73ea4fdf7d01d8e7',
    status: 'complete',
    language: 'en',
    lyric: '[00:00.000]User caption text',
    lyricSource: 'transcribed',
    segments: [{ start: 0, end: 1, text: 'User caption text' }],
    createdAt: 20,
  };
  const fx = {
    currentAutosaveSchema: 'current-fx-autosave-v2',
    visualPresetSchema: 'skull-preset-v2',
    preset: 8,
    visualTintMode: 'custom',
    visualTintColor: '#123456',
    lyricOffsetY: 0.42,
    savedAt: 30,
  };
  const userFx = [{
    name: '深蓝 Topography',
    createdAt: 40,
    savedAt: 41,
    snapshot: { ...fx, preset: 7 },
  }];
  return {
    fx,
    userFx,
    storage: createStorage({
      'mineradio-language-v1': 'zh-CN',
      'mineradio-current-fx-autosave-v1': JSON.stringify(fx),
      'mineradio-user-fx-archives-v1': JSON.stringify(userFx),
      'apex-player-volume': '0.37',
      'mineradio-local-data-consent-v1': 'accepted-1.2',
    }),
    indexedDB: createIndexedDb({
      tracks: [track],
      playlists: [{ id: 'qa-list', name: 'Ryan 的列表', trackIds: [track.id], createdAt: 11, updatedAt: 12 }],
      captions: [caption],
      lyrics: [],
      tombstones: [],
      syncMeta: [],
      syncBackups: [],
    }),
  };
}

function openSession(profile) {
  const document = {
    documentElement: { dataset: {} },
    body: null,
    addEventListener() {},
    querySelectorAll() { return []; },
  };
  const window = {
    MineRadioCaptionCore: captionCore,
    MineRadioCaptionEngine: { create() { throw new Error('persisted caption must not start transcription'); } },
    fetch() { return Promise.resolve({ ok: true }); },
    addEventListener() {},
  };
  const context = vm.createContext({
    Array,
    Blob,
    Map,
    Object,
    Promise,
    Response,
    Set,
    String,
    TextEncoder,
    URL,
    WeakMap,
    chrome: { runtime: { getURL(value) { return `chrome-extension://test/${value}`; } } },
    console,
    crypto: globalThis.crypto,
    document,
    indexedDB: profile.indexedDB,
    localStorage: profile.storage,
    location: { href: 'chrome-extension://test/app/index.html', origin: 'chrome-extension://test' },
    navigator: { languages: ['en-US'], language: 'en-US', clipboard: { readText: async () => '', writeText: async () => {} } },
    MutationObserver: class { observe() {} },
    queueMicrotask,
    window,
  });
  window.window = window;
  window.document = document;
  window.localStorage = profile.storage;
  window.navigator = context.navigator;
  for (const file of ['en-US.js', 'zh-CN.js', 'i18n.js']) {
    vm.runInContext(read(`chrome-extension-src/i18n/${file}`), context, { filename: file });
  }
  vm.runInContext(read('chrome-extension-src/local-library-core.js'), context, { filename: 'local-library-core.js' });
  vm.runInContext(read('chrome-extension-src/extension-local.js'), context, { filename: 'extension-local.js' });
  return { context, window };
}

function extractFunction(source, name) {
  const start = source.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `missing ${name}`);
  const opening = source.indexOf('{', start);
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
    if (character === '}' && --depth === 0) return source.slice(start, index + 1);
  }
  throw new Error(`unterminated ${name}`);
}

function restoreUserFx(storage) {
  const source = read('public/js/modules/07-fx/00-preset-archive-data.js');
  const names = [
    'archiveNumber', 'archiveMode', 'archiveHasCameraState', 'archiveHasVisualRotationState',
    'normalizeFxArchiveSnapshot', 'readUserFxArchives', 'defaultUserFxArchiveName',
    'normalizeUserFxArchiveName',
  ];
  const fxDefaults = new Proxy({
    shelf: 'side', shelfPresence: 'auto', lyricDisplayMode: 'single', lyricTranslationMode: 'off',
    lyricMotionStyle: 'float', performanceQuality: 'balanced', foregroundFpsMode: 'vsync',
    sonicWorkshopTheme: 'coral-mirage', cam: 'off', shelfCameraMode: 'dynamic',
  }, { get(target, key) { return key in target ? target[key] : 0; } });
  const context = vm.createContext({
    BASE_FOV: 45,
    Date,
    Math,
    USER_FX_ARCHIVE_STORE_KEY: 'mineradio-user-fx-archives-v1',
    VISUAL_PRESET_SCHEMA: 'skull-preset-v2',
    clampRange(value, min, max) { return Math.max(min, Math.min(max, Number(value) || 0)); },
    fxDefaults,
    isFinite,
    localStorage: storage,
    mineRadioT(_key, fallback, params) { return String(fallback).replace('{count}', params && params.count); },
    normalizeCoverResolution(value) { return Number(value) || 1; },
    normalizeDesktopLyricsFps(value) { return Number(value) || 30; },
    normalizeForegroundFpsMode(value) { return value || 'vsync'; },
    normalizeHexColor(value, fallback) { return /^#[0-9a-f]{6}$/i.test(String(value)) ? value : fallback || '#000000'; },
    normalizeLyricDisplayMode(value) { return value || 'single'; },
    normalizeLyricFontKey(value) { return value || 'default'; },
    normalizeLyricMotionStyle(value) { return value || 'float'; },
    normalizeLyricTextureClarity(value) { return Number(value) || 1; },
    normalizeLyricTranslationMode(value) { return value || 'off'; },
    normalizePerformanceBackgroundMode(value) { return value || 'auto'; },
    normalizePerformanceQuality(value) { return value || 'balanced'; },
    presetMeta: new Array(9).fill(null),
  });
  vm.runInContext(names.map((name) => extractFunction(source, name)).join('\n'), context);
  return context.readUserFxArchives();
}

function restoreVolume(storage) {
  const source = read('public/js/modules/00-state/02-preferences-ui-modes.js');
  const context = vm.createContext({ isFinite, localStorage: storage, Math, parseFloat });
  vm.runInContext(`${extractFunction(source, 'readSavedVolume')}\nthis.restore = readSavedVolume;`, context);
  return context.restore();
}

test('locale, visuals, volume, library, playlists, captions and User FX survive a reconstructed Chrome session', async () => {
  const profile = createProfile();
  const first = openSession(profile);
  const firstLibrary = await first.window.MineradioLocal.listTracks(false);
  assert.equal(firstLibrary.count, 1);
  assert.equal(firstLibrary.tracks[0].name, 'User Song 标题');

  const restarted = openSession(profile);
  const restoredFx = restarted.window.desktopWindow.readCurrentFxAutosaveSync();
  const restoredLibrary = await restarted.window.MineradioLocal.listTracks(false);
  const restoredPlaylists = await restarted.window.MineradioLocal.listPlaylists();
  const restoredCaption = await restarted.window.desktopWindow.requestLocalMusicCaptions('qa-track', { generation: 2 });
  const restoredUserFx = restoreUserFx(profile.storage);

  assert.equal(restarted.window.MineRadioI18n.getLocale(), 'zh-CN');
  assert.equal(restoredFx.preset, 8);
  assert.equal(restoredFx.visualTintColor, '#123456');
  assert.equal(restoredFx.lyricOffsetY, 0.42);
  assert.equal(restoreVolume(profile.storage), 0.37);
  assert.equal(restoredLibrary.tracks.length, 1);
  assert.equal(restoredLibrary.tracks[0].name, 'User Song 标题');
  assert.equal(restoredPlaylists[0].name, 'Ryan 的列表');
  assert.equal(restoredUserFx[0].name, '深蓝 Topography');
  assert.equal(restoredUserFx[0].snapshot.preset, 7);
  assert.equal(restoredCaption.lyricSource, 'transcribed');
  assert.equal(restoredCaption.lyric, '[00:00.000]User caption text');
  assert.equal(restoredCaption.cached, true);
});

test('restart persistence keeps the established backward-compatible storage keys and stores', () => {
  const platform = read('chrome-extension-src/extension-local.js');
  const visual = read('public/js/modules/02-visual/04-visual-settings-persistence.js');
  const archive = read('public/js/modules/07-fx/00-preset-archive-data.js');
  const i18n = read('chrome-extension-src/i18n/i18n.js');

  assert.match(i18n, /mineradio-language-v1/);
  assert.match(visual, /CURRENT_FX_AUTOSAVE_STORE_KEY/);
  assert.match(archive, /mineradio-user-fx-archives-v1/);
  assert.match(platform, /mineradio-local-library/);
  assert.match(platform, /var TRACK_STORE = 'tracks'/);
  assert.match(platform, /var PLAYLIST_STORE = 'playlists'/);
  assert.match(platform, /var CAPTION_STORE = 'captions'/);
});
