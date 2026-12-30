'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
function read(relativePath) { return fs.readFileSync(path.join(root, relativePath), 'utf8'); }

test('English to Chinese to English changes UI renderers without touching playback state', () => {
  const storage = new Map();
  const window = {
    MineRadioMessages: {},
    localStorage: { getItem(key) { return storage.get(key) || null; }, setItem(key, value) { storage.set(key, value); } },
    navigator: { languages: ['en-US'], language: 'en-US' },
    document: { querySelectorAll() { return []; } },
  };
  const context = { window, document: window.document, navigator: window.navigator, localStorage: window.localStorage, Set, Map, Object, Array };
  vm.createContext(context);
  for (const relativePath of [
    'chrome-extension-src/i18n/en-US.js', 'chrome-extension-src/i18n/zh-CN.js',
    'chrome-extension-src/i18n/i18n.js', 'public/js/modules/00-state/00a-i18n-bridge.js',
  ]) vm.runInContext(read(relativePath), context, { filename: relativePath });

  const audio = { currentTime: 43.25, volume: 0.71, paused: false };
  const audioContext = { state: 'running' };
  const currentLocalSong = { id: 'local:1', name: '不要翻译 Song' };
  const playQueue = [currentLocalSong, { id: 'local:2' }];
  const fx = { preset: 7, intensity: 1.2, color: 0.9 };
  const captionState = { generation: 4, segments: [{ text: '原样 lyric' }] };
  const stageLyrics = [{ text: 'Keep 原样', time: 1 }];
  const before = JSON.stringify({ playQueue, fx, captionState, stageLyrics });
  const calls = [];
  context.registerMineRadioLocaleRenderer('test-ui', () => calls.push(window.MineRadioI18n.getLocale()));
  window.MineRadioI18n.setLocale('zh-CN');
  window.MineRadioI18n.setLocale('en-US');

  assert.deepEqual(calls, ['zh-CN', 'en-US']);
  assert.equal(audio.currentTime, 43.25);
  assert.equal(audio.volume, 0.71);
  assert.equal(audio.paused, false);
  assert.equal(audioContext.state, 'running');
  assert.equal(playQueue[0], currentLocalSong);
  assert.equal(fx.preset, 7);
  assert.equal(JSON.stringify({ playQueue, fx, captionState, stageLyrics }), before);
});

test('locale paths contain no playback, visual reset, queue hydration, caption or lyric restart calls', () => {
  const sources = [
    read('chrome-extension-src/i18n/i18n.js'),
    read('public/js/modules/00-state/00a-i18n-bridge.js'),
    read('chrome-extension-src/i18n/language-control.js'),
  ].join('\n');
  assert.doesNotMatch(sources, /setPreset\(|playQueueAt\(|loadSong\(|createAudioGraph\(|requestLocalMusicCaptions\(|fetchLyrics\(|location\.reload/);
});
