'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
function read(file) { return fs.readFileSync(path.join(root, file), 'utf8'); }

test('English to Chinese to English provider rendering preserves active playback and provider state', () => {
  const values = new Map();
  const document = {
    documentElement: { lang: '' },
    querySelectorAll() { return []; },
  };
  const window = {
    document,
    navigator: { languages: ['en-US'] },
    localStorage: { getItem(key) { return values.get(key) || null; }, setItem(key, value) { values.set(key, value); } },
    audio: { identity: 'audio-element-1', src: 'blob:local-song', currentTime: 37.25, paused: false },
    playQueue: [
      { id: 'local:one', name: '用户本地歌曲', providerId: 'local' },
      { id: 'netease:42', name: '用户歌曲', artist: 'User Artist', providerId: 'netease' },
    ],
    currentIdx: 0,
    captions: [{ text: 'User caption' }],
    lyrics: [{ text: '[00:01.00]用户歌词' }],
    fx: { preset: 8, intensity: 1.4 },
    userFx: [{ name: '用户自定义视觉' }],
    providerState: { selectedProvider: 'netease', authenticated: true, accountName: '网易用户', authPollIdentity: 'poll-1' },
  };
  const context = vm.createContext({ Map, Object, Set, String, console, document, window });
  vm.runInContext(read('chrome-extension-src/i18n/en-US.js'), context);
  vm.runInContext(read('chrome-extension-src/i18n/zh-CN.js'), context);
  vm.runInContext(read('chrome-extension-src/i18n/i18n.js'), context);
  vm.runInContext(read('public/js/modules/00-state/00a-i18n-bridge.js'), context);
  let renders = 0;
  context.registerMineRadioLocaleRenderer('account-ui', () => { renders += 1; });

  const snapshot = () => JSON.stringify({
    audio: window.audio,
    queue: window.playQueue,
    currentIdx: window.currentIdx,
    captions: window.captions,
    lyrics: window.lyrics,
    fx: window.fx,
    userFx: window.userFx,
    providerState: window.providerState,
  });
  const before = snapshot();
  assert.equal(window.MineRadioI18n.setLocale('zh-CN'), 'zh-CN');
  assert.equal(window.MineRadioI18n.setLocale('en-US'), 'en-US');
  assert.equal(snapshot(), before);
  assert.equal(renders, 2);
});

test('actual account locale registration contains only a render call', () => {
  const source = read('chrome-extension-src/provider-ui.js');
  const match = /registerMineRadioLocaleRenderer\('account-ui',\s*function\s*\(\)\s*\{([\s\S]*?)\}\);/.exec(source);
  assert.ok(match);
  assert.match(match[1], /render\(\)/);
  assert.doesNotMatch(match[1], /play|audio|queue|caption|lyric|preset|activate|login|logout|poll/i);
});

test('main provider-search locale refresh rerenders only tabs and existing results', () => {
  const source = read('chrome-extension-src/local-only-adapter.js');
  const match = /registerMineRadioLocaleRenderer\('main-provider-search',\s*function\s*\(\)\s*\{([\s\S]*?)\}\);/.exec(source);
  assert.ok(match);
  assert.match(match[1], /renderMainProviderSearchTabs\(\)/);
  assert.match(match[1], /renderMainProviderSearchResults\(mainProviderSearchResult\)/);
  assert.doesNotMatch(match[1], /play|audio|queue|caption|lyric|preset|activate|search\(|login|logout|poll/i);
});
