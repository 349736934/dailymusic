'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const root = path.resolve(__dirname, '..');

function harness() {
  let event;
  let libraryEvent;
  let pages = [];
  const calls = [];
  const capabilities = { content: true };
  const states = { netease: { authenticated: true, account: { id: 'a' } }, qishui: { status: 'coming_soon' } };
  const registry = {
    listDescriptors: () => [{ id: 'netease' }, { id: 'qishui' }],
    supports: (id, capability) => capabilities.content && id === 'netease' && ['playlists', 'canLoadLibrary'].includes(capability),
    getProviderState: (id) => states[id],
    subscribe: (listener) => { event = listener; },
  };
  const library = {
    subscribe: (listener) => { libraryEvent = listener; },
    clearProvider: (id) => { calls.push(['clear', id]); pages = pages.filter((page) => page.providerId !== id); },
    load: async (id) => { calls.push(['load', id]); pages = [{ providerId: id, playlists: [{ id: 'netease:7', providerId: id, providerPlaylistId: '7', name: '<b>用户歌单</b>', trackCount: 3 }] }]; libraryEvent({ providerId: id }); },
    snapshot: () => pages,
  };
  const window = {};
  vm.runInNewContext(fs.readFileSync(path.join(root, 'chrome-extension-src/providers/provider-catalog.js'), 'utf8'), { window });
  const catalog = window.MineRadioProviderCatalogModule.create({ registry, library, translate: (key) => key });
  return { catalog, calls, states, capabilities, event: (id) => event({ providerId: id }) };
}

test('sidebar and shelf consume the same read-only provider catalog without changing Local arrays', async () => {
  const h = harness();
  await h.catalog.refresh('netease');
  const local = [{ id: 'mine', provider: 'local', name: 'My local list' }];
  const before = JSON.stringify(local);
  const combined = h.catalog.playlists(local);
  assert.equal(combined.length, 2);
  assert.equal(combined[0], local[0]);
  assert.equal(combined[1].name, '<b>用户歌单</b>');
  assert.equal(combined[1].editable, false);
  assert.equal(h.catalog.shelfItem(combined[1]).playlistId, 'netease:7');
  assert.equal(h.catalog.shelfItem(combined[0]).playlistId, 'local:mine');
  assert.equal(JSON.stringify(local), before);
});

test('catalog automatically refreshes a newly connected account and clears its rows on logout', async () => {
  const h = harness();
  h.event('netease');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(h.catalog.playlists([]).length, 1);
  const count = h.calls.length;
  h.event('netease');
  assert.equal(h.calls.length, count, 'duplicate state updates do not refetch');
  h.states.netease = { authenticated: false, status: 'signed_out', requiresAuthentication: true };
  h.event('netease');
  assert.equal(h.catalog.playlists([]).length, 0);
});

test('catalog never fetches a Coming Soon provider', async () => {
  const h = harness();
  await h.catalog.refresh('qishui');
  h.event('qishui');
  assert.equal(h.calls.some((call) => call[0] === 'load' && call[1] === 'qishui'), false);
});

test('a contract arriving after login refreshes the catalog without another account change', async () => {
  const h = harness();
  h.capabilities.content = false;
  h.event('netease');
  assert.equal(h.catalog.snapshot().length, 0);
  h.capabilities.content = true;
  h.event('netease');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(h.catalog.playlists([]).length, 1);
});

test('Account and sidebar concurrent loads share a result without leaving a cancelled catalog error', async () => {
  const window = {};
  const context = vm.createContext({ window, setTimeout, clearTimeout });
  for (const name of ['models', 'provider-library', 'provider-catalog']) {
    vm.runInContext(fs.readFileSync(path.join(root, `chrome-extension-src/providers/${name}.js`), 'utf8'), context);
  }
  const replies = [];
  const provider = { getPlaylists: () => new Promise((resolve) => replies.push(resolve)) };
  const registry = {
    get: () => provider, listDescriptors: () => [{ id: 'netease' }],
    supports: (_, key) => key === 'playlists',
    getProviderState: () => ({ authenticated: true, account: { id: 'one' } }),
  };
  const library = window.MineRadioProviderLibrary.create({ registry });
  const catalog = window.MineRadioProviderCatalogModule.create({ registry, library, translate: (key) => key });
  const sidebar = catalog.refresh('netease');
  const drawer = library.load('netease');
  replies.forEach((resolve) => resolve({ items: [{ id: '7', name: '用户歌单' }] }));
  await Promise.all([sidebar, drawer]);
  assert.equal(catalog.snapshot()[0].status, 'ready');
  assert.equal(catalog.snapshot()[0].error, '');
  assert.equal(catalog.snapshot()[0].playlists[0].id, 'netease:7');
  assert.equal(replies.length, 1);
  const refreshed = library.load('netease');
  assert.equal(replies.length, 2, 'a later explicit refresh still reloads');
  replies[1]({ items: [{ id: '8', name: 'Updated' }] });
  await refreshed;
  assert.equal(catalog.snapshot()[0].playlists[0].id, 'netease:8');
});
