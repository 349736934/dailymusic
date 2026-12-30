'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

function harness() {
  const effects = [];
  const window = {
    chrome: {
      permissions: { request() { effects.push('permission'); return Promise.resolve(true); } },
      tabs: { create() { effects.push('tab'); return Promise.resolve(); } },
      storage: { local: { get() { effects.push('storage'); return Promise.resolve({}); } } },
    },
    fetch() { effects.push('fetch'); return Promise.reject(new Error('network forbidden')); },
  };
  const context = vm.createContext({
    Error, Map, Object, Promise, String, console, window, fetch: window.fetch,
    setTimeout() { effects.push('timer'); return 1; },
  });
  for (const file of [
    'chrome-extension-src/providers/models.js',
    'chrome-extension-src/providers/music-provider.js',
    'chrome-extension-src/providers/qishui-music-provider.js',
  ]) vm.runInContext(read(file), context, { filename: file });
  return { effects, provider: window.QishuiMusicProvider, registry: window.MineRadioMusicProviders };
}

test('Qishui registers a normalized blocked zero-network descriptor with every capability false', async () => {
  const h = harness();
  const state = await h.provider.initialize();

  assert.equal(h.provider.id, 'qishui');
  assert.equal(state.status, 'blocked_by_provider');
  assert.equal(state.networkEnabled, false);
  assert.equal(Object.values(h.provider.getCapabilities()).some(Boolean), false);
  assert.equal(h.registry.get('qishui').id, 'qishui');
});

test('every Qishui method is deterministic and causes no network, permission, tab, storage, or polling effect', async () => {
  const h = harness();
  await h.provider.initialize();
  assert.deepEqual(Array.from(await h.provider.search('用户')), []);
  const library = await h.provider.getLibrary();
  assert.equal(library.count, 0);
  assert.deepEqual(Array.from(library.tracks), []);
  assert.deepEqual(Array.from(await h.provider.getPlaylists()), []);
  assert.equal(await h.provider.getTrack('qishui:42'), null);
  assert.equal(await h.provider.getArtwork({ id: 'qishui:42' }), '');
  for (const operation of [
    () => h.provider.getProfile(),
    () => h.provider.login(),
    () => h.provider.logout(),
    () => h.provider.getLyrics({ id: 'qishui:42' }),
    () => h.provider.play({ id: 'qishui:42' }),
  ]) await assert.rejects(operation, (error) => error.code === 'CAPABILITY_UNAVAILABLE');
  assert.deepEqual(h.effects, []);
});

test('Qishui source and generated output contain no private endpoint, signer, decryption, bypass, or credential path', () => {
  const source = [
    read('chrome-extension-src/providers/qishui-music-provider.js'),
    read('chrome-extension/providers/qishui-music-provider.js'),
  ].join('\n');
  assert.doesNotMatch(source, /https?:\/\/|douyin|passport|luna\/|spade_a|AES-?CTR|decrypt|a_bogus|msToken|entitlementBypass|cookie|secret|fetch\s*\(|XMLHttpRequest|WebSocket/i);
});
