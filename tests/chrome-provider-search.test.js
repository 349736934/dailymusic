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
  const states = Object.assign({ local: { status: 'ready' }, netease: { status: 'authenticated', authenticated: true } }, options.states || {});
  const capabilities = Object.assign({ local: { search: true }, netease: { search: true }, qq: { search: false }, qishui: { search: false } }, options.capabilities || {});
  const providers = {
    local: {
      id: 'local',
      async search(query, page) {
        calls.push(['local', query, page]);
        return options.localResult || [{ id: '42', name: '<b>同名歌曲</b>', artist: '用户歌手' }];
      },
    },
    netease: {
      id: 'netease',
      async search(query, page) {
        calls.push(['netease', query, page]);
        if (options.neteaseSearch) return options.neteaseSearch(query, page);
        if (options.neteaseReject) throw Object.assign(new Error('private upstream body'), { code: 'GATEWAY_OFFLINE', retryable: true });
        if (options.neteasePending) return new Promise(() => {});
        return options.neteaseResult || { items: [{ id: '42', name: '<b>同名歌曲</b>', artist: '用户歌手' }], offset: 20, cursor: 'next-ne', total: 40, hasMore: true };
      },
    },
    qq: { id: 'qq', async search() { calls.push(['qq']); return []; } },
    qishui: { id: 'qishui', async search() { calls.push(['qishui']); return []; } },
  };
  const registry = {
    get(id) { return providers[id] || null; },
    supports(id, capability) { return !!(capabilities[id] && capabilities[id][capability]); },
    getProviderState(id) { return states[id] || {}; },
    listDescriptors() {
      return Object.keys(providers).map((id) => ({ id, capabilities: capabilities[id] || {}, state: states[id] || {} }));
    },
  };
  const window = {};
  const context = vm.createContext({ clearTimeout, Error, Map, Object, Promise, Set, String, setTimeout, window });
  vm.runInContext(read('chrome-extension-src/providers/models.js'), context);
  vm.runInContext(read('chrome-extension-src/providers/provider-search.js'), context);
  return {
    calls, states,
    controller: window.MineRadioProviderSearch.create({ registry, models: window.MineRadioProviderModels, timeoutMs: options.timeoutMs || 20 }),
  };
}

test('All search isolates remote rejection and returns Local results without calling Coming Soon providers', async () => {
  const h = harness({ neteaseReject: true });
  const result = await h.controller.search('<b>query</b>', { providerId: 'all' });

  assert.deepEqual(Array.from(result.items, (item) => item.id), ['local:42']);
  assert.equal(result.sections.find((section) => section.providerId === 'netease').error.code, 'GATEWAY_OFFLINE');
  assert.deepEqual(h.calls.map((call) => call[0]), ['local', 'netease']);
});

test('logout during All search discards only the late remote page and keeps Local', async () => {
  let respond;
  const h = harness({ neteaseSearch: () => new Promise((resolve) => { respond = resolve; }) });
  const pending = h.controller.search('歌曲', { providerId: 'all' });
  await Promise.resolve();
  h.states.netease = { status: 'signed_out', authenticated: false };
  respond({ items: [{ id: 'private-old-account-song', name: 'Old account' }] });
  const result = await pending;
  assert.deepEqual(Array.from(result.items, (item) => item.id), ['local:42']);
  assert.equal(result.sections[1].error.code, 'AUTHENTICATION_REQUIRED');
});

test('search waits for required authentication even while a QR is pending', async () => {
  const h = harness({ states: { netease: { status: 'scanned', requiresAuthentication: true, authenticated: false } } });
  const result = await h.controller.search('Song');
  assert.deepEqual(h.calls.map((call) => call[0]), ['local']);
  assert.equal(result.sections[1].error.code, 'AUTHENTICATION_REQUIRED');
});

test('duplicate IDs within a page are deduplicated without corrupting the next offset', async () => {
  const h = harness({ neteaseResult: { items: [{ id: '1', name: 'first' }, { id: '1', name: 'duplicate' }, { id: '2', name: 'second' }], offset: 10, hasMore: true } });
  const result = await h.controller.search('Song', { providerId: 'netease' });
  assert.deepEqual(Array.from(result.items, (item) => item.id), ['netease:1', 'netease:2']);
  assert.equal(result.items[0].name, 'first');
  assert.equal(result.sections[0].nextOffset, 13);
});

test('All search skips signed-out providers and bounds a hung remote without hiding Local', async () => {
  const signedOut = harness({ states: { netease: { status: 'signed_out', authenticated: false } } });
  const first = await signedOut.controller.search('Song', { providerId: 'all' });
  assert.deepEqual(signedOut.calls.map((call) => call[0]), ['local']);
  assert.equal(first.sections.find((section) => section.providerId === 'netease').error.code, 'AUTHENTICATION_REQUIRED');

  const timedOut = harness({ neteasePending: true, timeoutMs: 5 });
  const second = await timedOut.controller.search('Song', { providerId: 'all' });
  assert.equal(second.items.some((item) => item.providerId === 'local'), true);
  assert.equal(second.sections.find((section) => section.providerId === 'netease').error.code, 'NETWORK_TIMEOUT');
});

test('same user content remains byte-identical and distinct across providers', async () => {
  const h = harness();
  const result = await h.controller.search('同名', { providerId: 'all' });

  assert.deepEqual(Array.from(result.items, (item) => item.id), ['local:42', 'netease:42']);
  assert.deepEqual(Array.from(result.items, (item) => item.name), ['<b>同名歌曲</b>', '<b>同名歌曲</b>']);
  assert.deepEqual(Array.from(result.items, (item) => item.artist), ['用户歌手', '用户歌手']);
});

test('paging, cursors, and errors remain scoped to their provider section', async () => {
  const h = harness();
  const result = await h.controller.search('Song', {
    providerId: 'all',
    pages: { local: { offset: 3, limit: 5 }, netease: { offset: 20, limit: 20, cursor: 'current-ne' } },
  });

  assert.equal(h.calls[0][2].offset, 3);
  assert.equal(h.calls[1][2].cursor, 'current-ne');
  const local = result.sections.find((section) => section.providerId === 'local');
  const netease = result.sections.find((section) => section.providerId === 'netease');
  assert.equal(local.cursor, '');
  assert.equal(netease.cursor, 'next-ne');
  assert.equal(netease.hasMore, true);
});
