'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');

function dictionary(file, locale) {
  const window = {};
  vm.runInNewContext(fs.readFileSync(path.join(root, file), 'utf8'), { window });
  return window.MineRadioMessages[locale];
}

test('provider copy has exact English and Simplified Chinese key parity', () => {
  const english = dictionary('chrome-extension-src/i18n/en-US.js', 'en-US');
  const chinese = dictionary('chrome-extension-src/i18n/zh-CN.js', 'zh-CN');
  assert.deepEqual(Object.keys(english).sort(), Object.keys(chinese).sort());
  const required = [
    'providers.local.name', 'providers.netease.name', 'providers.qishui.name',
    'providers.comingSoon', 'providers.status.unconfigured', 'providers.status.offline',
    'providers.status.pending', 'providers.status.authenticated', 'providers.signIn',
    'providers.profile', 'providers.playlists', 'providers.liked', 'providers.search',
    'providers.playbackUnavailable', 'providers.permissionDisclosure',
    'providers.searchAll', 'providers.partialFailure',
    'providers.status.blocked_by_provider', 'providers.status.coming_soon',
    'providers.qq.name', 'providers.spotify.name',
  ];
  required.forEach((key) => {
    assert.ok(english[key], `missing English ${key}`);
    assert.ok(chinese[key], `missing Chinese ${key}`);
  });
  assert.equal(english['providers.playbackUnavailable'], 'Playback through NetEase is not available for this integration yet.');
  assert.equal(chinese['providers.playbackUnavailable'], '当前网易云音乐接入暂不支持直接播放。');
});

test('fixture user content is never registered as a MineRadio translation key', () => {
  const english = dictionary('chrome-extension-src/i18n/en-US.js', 'en-US');
  for (const userValue of ['用户歌曲', 'User Artist', '用户专辑', '我的列表', '[00:01.00]用户歌词']) {
    assert.equal(Object.hasOwn(english, userValue), false);
  }
});
