'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

function harness(options = {}) {
  const calls = [];
  const localWrites = [];
  const providers = {
    local: {
      id: 'local',
      async getLibrary() { calls.push('local-library'); return { tracks: [{ id: '1', name: 'Local song', localUrl: 'blob:one', playable: true }] }; },
      async getPlaylists() { calls.push('local-playlists'); return [{ id: 'mine', name: 'My list' }]; },
    },
    netease: {
      id: 'netease',
      async getLibrary() { calls.push('netease-library'); return { items: [{ id: '2', name: '远程歌曲' }], cursor: 'library-next', hasMore: true }; },
      async getPlaylists(page) { calls.push('netease-playlists'); return options.getPlaylists ? options.getPlaylists(page) : { items: [{ id: '7', name: '<i>用户列表</i>' }], cursor: 'playlist-next', hasMore: false }; },
      async getLikedSongs() { calls.push('netease-liked'); return { items: [{ id: '3', name: '喜欢歌曲' }] }; },
    },
  };
  const capabilities = {
    local: { canLoadLibrary: true, canLoadPlaylists: true, playlists: true },
    netease: { canLoadLibrary: true, canLoadPlaylists: true, playlists: true, canLoadLikedSongs: true, likedSongs: true },
  };
  const states = { local: { status: 'ready' }, netease: { authenticated: true, requiresAuthentication: true, account: { id: 'a' } } };
  const registry = {
    getProviderState(id) { return states[id] || {}; },
    get(id) { return providers[id] || null; },
    supports(id, capability) { return !!(capabilities[id] && capabilities[id][capability]); },
  };
  const localPersistence = {
    async savePlaylist(value) { localWrites.push(value); },
    async importTrack(value) { localWrites.push(value); },
  };
  const window = {};
  const context = vm.createContext({ Error, Map, Object, Promise, String, window, setTimeout, clearTimeout });
  vm.runInContext(read('chrome-extension-src/providers/models.js'), context);
  vm.runInContext(read('chrome-extension-src/providers/provider-library.js'), context);
  return {
    calls, states,
    localPersistence,
    localWrites,
    controller: window.MineRadioProviderLibrary.create({ registry, models: window.MineRadioProviderModels, localPersistence, timeoutMs: 20, retryDelayMs: 1 }),
  };
}

test('remote library and playlists stay normalized, provider-scoped, and out of Local persistence', async () => {
  const h = harness();
  const view = await h.controller.load('netease', { library: { cursor: 'library-current' }, playlists: { offset: 0 } });

  assert.deepEqual(Array.from(view.tracks, (track) => track.id), ['netease:2']);
  assert.deepEqual(Array.from(view.playlists, (playlist) => playlist.id), ['netease:7']);
  assert.equal(view.playlists[0].name, '<i>用户列表</i>');
  assert.equal(view.libraryCursor, 'library-next');
  assert.equal(view.playlistCursor, 'playlist-next');
  assert.deepEqual(h.localWrites, []);
});

test('account changes and logout invalidate pending pages without repopulating the cache', async () => {
  let reply;
  const h = harness({ getPlaylists: () => new Promise((resolve) => { reply = resolve; }) });
  const pending = h.controller.load('netease');
  h.controller.handleLogout('netease');
  h.states.netease = { authenticated: true, requiresAuthentication: true, account: { id: 'b' } };
  reply({ items: [{ id: 'private-a' }] });
  await assert.rejects(pending, { code: 'LIBRARY_CANCELLED' });
  assert.equal(h.controller.getCached('netease'), null);
});

test('incremental playlist pages dedupe IDs, retain source offset and do not touch Local storage', async () => {
  const pages = [];
  const h = harness({ getPlaylists: (page) => {
    pages.push(page);
    return page.offset ? { items: [{ id: '7' }, { id: '8', name: 'Next' }], hasMore: false } : { items: [{ id: '7', name: 'First' }], cursor: 'next', hasMore: true };
  } });
  await h.controller.load('netease');
  const result = await h.controller.loadPage('netease', 'playlists');
  assert.equal(pages[1].offset, 1);
  assert.equal(pages[1].cursor, 'next');
  assert.deepEqual(Array.from(result.items, (item) => item.id), ['netease:7', 'netease:8']);
  assert.equal(result.nextOffset, 3);
  assert.equal(result.items[0].name, 'First');
  assert.deepEqual(h.localWrites, []);
});

test('a repeated cursor stops exhaustive paging instead of looping forever', async () => {
  const h = harness({ getPlaylists: () => ({ items: [{ id: '7' }], cursor: 'same', hasMore: true }) });
  await h.controller.load('netease');
  const page = await h.controller.loadPage('netease', 'playlists');
  assert.equal(page.hasMore, false);
  assert.equal(page.error.code, 'PAGINATION_STALLED');
  assert.equal(page.items.length, 1);
});

test('catalog change notifications and account-scoped snapshots never contain Local mutations', async () => {
  const h = harness();
  const changes = [];
  const unsubscribe = h.controller.subscribe((value) => changes.push(value.providerId));
  await h.controller.load('netease');
  assert.equal(h.controller.snapshot().length, 1);
  h.states.netease.account = { id: 'b' };
  assert.equal(h.controller.getCached('netease'), null);
  assert.equal(h.controller.snapshot().length, 0);
  unsubscribe();
  assert.ok(changes.includes('netease'));
});

test('liked songs remain an isolated provider page and never become a Local playlist', async () => {
  const h = harness();
  const page = await h.controller.loadLikedSongs('netease', { limit: 50 });

  assert.deepEqual(Array.from(page.items, (track) => track.id), ['netease:3']);
  assert.deepEqual(h.localWrites, []);
});

test('logout clears only the selected provider view cache', async () => {
  const h = harness();
  await h.controller.load('local');
  await h.controller.load('netease');
  const localBefore = h.controller.getCached('local');

  h.controller.handleLogout('netease');

  assert.equal(h.controller.getCached('netease'), null);
  assert.equal(h.controller.getCached('local'), localBefore);
});

test('unsupported providers fail before a library or playlist call', async () => {
  const h = harness();
  await assert.rejects(h.controller.load('qishui'), (error) => error.code === 'CAPABILITY_UNAVAILABLE');
  assert.equal(h.calls.some((call) => call.startsWith('qishui')), false);
});

test('a stalled library request times out without allowing its late result into the cache', { timeout: 300 }, async () => {
  let reply;
  const h = harness({ getPlaylists: () => new Promise((resolve) => { reply = resolve; }) });
  await assert.rejects(h.controller.load('netease'), { code: 'PROVIDER_TIMEOUT' });
  reply({ items: [{ id: 'late' }] });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(h.controller.getCached('netease').playlists.length, 0);
});

test('transient page failures receive bounded retries and preserve the successful page', async () => {
  let attempts = 0;
  const h = harness({ getPlaylists: () => {
    attempts++;
    if (attempts < 3) throw Object.assign(new Error('Temporary outage'), { code: 'GATEWAY_UNAVAILABLE' });
    return { items: [{ id: 'restored' }] };
  } });
  await h.controller.load('netease');
  assert.equal(attempts, 3);
  assert.equal(h.controller.getCached('netease').playlists[0].id, 'netease:restored');
  const unavailable = harness({ getPlaylists: () => { throw Object.assign(new Error('Offline'), { code: 'GATEWAY_UNAVAILABLE' }); } });
  await assert.rejects(unavailable.controller.load('netease'), { code: 'GATEWAY_UNAVAILABLE' });
  assert.equal(unavailable.calls.filter((call) => call === 'netease-playlists').length, 3);
});

test('signed-out library reads never fetch even when content capabilities remain known', async () => {
  const h = harness();
  h.states.netease.authenticated = false;
  await assert.rejects(h.controller.load('netease'), { code: 'AUTHENTICATION_REQUIRED' });
  assert.equal(h.calls.length, 0);
});
