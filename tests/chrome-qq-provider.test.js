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
    },
    document: {
      get cookie() { effects.push('cookie-read'); return ''; },
      set cookie(_value) { effects.push('cookie-write'); },
    },
    fetch() { effects.push('fetch'); return Promise.reject(new Error('network forbidden')); },
  };
  const context = vm.createContext({ Error, Map, Object, Promise, String, console, window, fetch: window.fetch });
  for (const file of [
    'chrome-extension-src/providers/models.js',
    'chrome-extension-src/providers/music-provider.js',
    'chrome-extension-src/providers/qq-music-provider.js',
  ]) vm.runInContext(read(file), context, { filename: file });
  return { effects, provider: window.QQMusicProvider, registry: window.MineRadioMusicProviders };
}

test('QQ registers a normalized blocked zero-network descriptor with every capability false', async () => {
  const h = harness();
  const state = await h.provider.initialize();

  assert.equal(h.provider.id, 'qq');
  assert.equal(state.status, 'blocked_by_provider');
  assert.equal(state.networkEnabled, false);
  assert.equal(Object.values(h.provider.getCapabilities()).some(Boolean), false);
  assert.equal(h.registry.get('qq').id, 'qq');
});

test('every QQ operation is deterministic and causes no network, permission, tab, or cookie effect', async () => {
  const h = harness();
  await h.provider.initialize();
  assert.deepEqual(Array.from(await h.provider.search('用户')), []);
  const library = await h.provider.getLibrary();
  assert.equal(library.count, 0);
  assert.deepEqual(Array.from(library.tracks), []);
  assert.deepEqual(Array.from(await h.provider.getPlaylists()), []);
  assert.equal(await h.provider.getTrack('qq:42'), null);
  assert.equal(await h.provider.getArtwork({ id: 'qq:42' }), '');
  for (const operation of [
    () => h.provider.getProfile(),
    () => h.provider.login(),
    () => h.provider.logout(),
    () => h.provider.play({ id: 'qq:42' }),
  ]) await assert.rejects(operation, (error) => error.code === 'CAPABILITY_UNAVAILABLE');
  assert.deepEqual(h.effects, []);
});

test('QQ source contains no private transport, captured-account, signing, or playback-probe mechanism', () => {
  const source = read('chrome-extension-src/providers/qq-music-provider.js');
  assert.doesNotMatch(source, /https?:\/\/|qq\.com|y\.qq|musicu|vkey|uin|g_tk|sign(?:ing)?Salt|vipProbe|cookie|fetch\s*\(|XMLHttpRequest|WebSocket|permissions\.request|tabs\.create/i);
});
