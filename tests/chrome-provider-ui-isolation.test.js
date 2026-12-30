'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

function dictionary(file, locale) {
  const window = {};
  vm.runInNewContext(read(file), { window });
  return window.MineRadioMessages[locale];
}

test('music account cards and actions derive from registry descriptors and capabilities', () => {
  const source = read('chrome-extension-src/provider-ui.js');
  assert.match(source, /registry\.listDescriptors\(\)/);
  assert.match(source, /descriptor\.capabilities|capabilitiesFor/);
  assert.match(source, /registry\.get\(providerId\)/);
  assert.doesNotMatch(source, /var\s+ACCOUNT_PROVIDER_IDS\s*=|var\s+provider\s*=\s*registry\.get\('netease'\)/);
});

test('provider actions are scoped by data attributes and Coming Soon providers cannot log in', () => {
  const source = read('chrome-extension-src/provider-ui.js');
  assert.match(source, /data-account-provider/);
  assert.match(source, /canLogin|authentication/);
  assert.match(source, /blocked_by_provider|account\.comingSoon/);
  assert.doesNotMatch(source, /fetch\s*\(|XMLHttpRequest|WebSocket|chrome\.permissions\.request/);
});

test('search tabs are capability-driven and use the isolated All-search controller', () => {
  const source = read('chrome-extension-src/provider-ui.js');
  assert.match(source, /providers\.searchAll/);
  assert.match(source, /MineRadioProviderIntegration\.search/);
  assert.match(source, /registry\.supports\([^,]+,\s*['"]search['"]\)/);
  assert.match(source, /result\.sections|view\.sections/);
});

test('all provider user content is assigned through textContent and never translated or injected', () => {
  const source = read('chrome-extension-src/provider-ui.js');
  for (const field of ['track.name', 'track.artist', 'track.album', 'playlist.name', 'state.account.displayName']) {
    assert.match(source, new RegExp(`String\\(${field.replace('.', '\\.')}`));
  }
  assert.doesNotMatch(source, /innerHTML|insertAdjacentHTML|document\.write/);
  assert.doesNotMatch(source, /t\(\s*(?:track|playlist|state\.account)\./);
});

test('descriptor UI copy has complete bilingual keys including disabled reasons and All search', () => {
  const english = dictionary('chrome-extension-src/i18n/en-US.js', 'en-US');
  const chinese = dictionary('chrome-extension-src/i18n/zh-CN.js', 'zh-CN');
  assert.deepEqual(Object.keys(english).sort(), Object.keys(chinese).sort());
  for (const key of [
    'providers.searchAll', 'providers.partialFailure',
    'providers.status.blocked_by_provider', 'providers.status.coming_soon',
    'providers.qq.name', 'providers.qq.description',
    'providers.spotify.name', 'providers.spotify.description',
  ]) {
    assert.ok(english[key], `missing English ${key}`);
    assert.ok(chinese[key], `missing Chinese ${key}`);
  }
});
