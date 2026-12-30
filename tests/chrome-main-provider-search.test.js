'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const source = () => fs.readFileSync(path.join(root, 'chrome-extension-src/providers/main-provider-search.js'), 'utf8');

function harness(options = {}) {
  const calls = [];
  const stored = new Map(Object.entries(options.stored || {}));
  const descriptors = options.descriptors || [
    { id: 'local', capabilities: { search: true }, state: { status: 'ready' } },
    { id: 'netease', capabilities: { search: true }, state: { status: 'signed_out' } },
    { id: 'qishui', capabilities: { search: false }, state: { status: 'blocked_by_provider' } },
    { id: 'qq', capabilities: { search: false }, state: { status: 'coming_soon' } },
    { id: 'kugou', capabilities: { search: false }, state: { status: 'coming_soon' } },
  ];
  const registry = {
    listDescriptors() { return descriptors; },
    supports(id, capability) {
      const descriptor = descriptors.find((item) => item.id === id);
      return !!(descriptor && descriptor.capabilities && descriptor.capabilities[capability]);
    },
  };
  const storage = {
    getItem(key) { return stored.has(key) ? stored.get(key) : null; },
    setItem(key, value) { stored.set(key, String(value)); },
    removeItem(key) { stored.delete(key); },
  };
  const search = async (query, searchOptions) => {
    calls.push({ query, options: searchOptions });
    if (options.search) return options.search(query, searchOptions);
    return {
      query,
      providerId: searchOptions.providerId,
      sections: [{ providerId: searchOptions.providerId === 'all' ? 'local' : searchOptions.providerId, items: [] }],
      items: [],
    };
  };
  // Services are searchable in editions that offer them; the Chrome default is tested below.
  const window = options.chromeEdition ? {} : { MineRadioComingSoonProviderIds: ['spotify', 'apple-music'] };
  vm.runInContext(source(), vm.createContext({ Object, String, window }));
  const controller = window.MineRadioMainProviderSearch.create({ registry, storage, search });
  return { calls, controller, descriptors, stored };
}

test('main search derives All, Local, and only truthful searchable provider tabs', () => {
  const h = harness({ stored: { 'mineradio-main-search-provider-v1': 'netease' } });

  assert.deepEqual(Array.from(h.controller.getTabs(), (tab) => tab.id), ['all', 'local', 'netease']);
  assert.equal(h.controller.getSelection(), 'netease');
  assert.equal(h.controller.select('qishui'), false);
  assert.equal(h.controller.getSelection(), 'netease');
  assert.equal(h.controller.select('local'), true);
  assert.equal(h.stored.get('mineradio-main-search-provider-v1'), 'local');
});

test('a persisted unavailable provider falls back to All without activating a provider', () => {
  const h = harness({ stored: { 'mineradio-main-search-provider-v1': 'qishui' } });

  assert.equal(h.controller.getSelection(), 'all');
  assert.equal(h.stored.get('mineradio-main-search-provider-v1'), undefined);
});

test('All search delegates once and preserves provider-qualified user records unchanged', async () => {
  const localTrack = Object.freeze({ id: 'local:42', providerId: 'local', name: '<b>用户歌曲</b>', artist: '用户歌手' });
  const remoteTrack = Object.freeze({ id: 'netease:42', providerId: 'netease', name: '<b>用户歌曲</b>', artist: '用户歌手' });
  const h = harness({
    search: async (query, options) => ({
      query,
      providerId: options.providerId,
      sections: [
        { providerId: 'local', items: [localTrack] },
        { providerId: 'netease', items: [remoteTrack], error: { code: 'GATEWAY_OFFLINE' } },
      ],
      items: [localTrack],
    }),
  });

  const result = await h.controller.search('用户查询');
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].options.providerId, 'all');
  assert.equal(result.sections[0].items[0], localTrack);
  assert.equal(result.sections[1].items[0], remoteTrack);
  assert.equal(result.sections[0].items[0].name, '<b>用户歌曲</b>');
  assert.equal(h.controller.trackActionId(remoteTrack), 'netease:42');
});

test('load more is scoped to one provider and advances its cursor and offset', async () => {
  const h = harness();
  const section = {
    providerId: 'netease',
    offset: 20,
    cursor: 'next-ne',
    items: [{ id: 'netease:1' }, { id: 'netease:2' }],
    hasMore: true,
  };

  await h.controller.loadMore('Song', section);
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].options.providerId, 'netease');
  assert.equal(h.calls[0].options.page.offset, 22);
  assert.equal(h.calls[0].options.page.cursor, 'next-ne');
});

test('an older query and its next page cannot republish after a new query or cancellation', async () => {
  const replies = [];
  const h = harness({ search: () => new Promise((resolve) => replies.push(resolve)) });
  const first = h.controller.search('first');
  const second = h.controller.search('second');
  replies[1]({ query: 'second', sections: [] });
  assert.equal((await second).query, 'second');
  replies[0]({ query: 'first', sections: [] });
  await assert.rejects(first, { code: 'SEARCH_CANCELLED' });
  const more = h.controller.loadMore('second', { providerId: 'netease', offset: 0, items: [] });
  h.controller.cancel();
  replies[2]({ query: 'second', sections: [] });
  await assert.rejects(more, { code: 'SEARCH_CANCELLED' });
});

test('section retry requests only that provider and merging uses raw-page offsets', async () => {
  const h = harness();
  await h.controller.retry('query', { providerId: 'netease' });
  assert.equal(h.calls[0].options.providerId, 'netease');
  assert.equal(h.calls[0].options.page.offset, 0);
  const first = { providerId: 'netease', items: [{ id: 'netease:1' }, { id: 'netease:2' }], offset: 0, nextOffset: 2 };
  const second = { providerId: 'netease', items: [{ id: 'netease:2' }, { id: 'netease:3' }], offset: 2, nextOffset: 4, cursor: 'next', hasMore: true };
  const merged = h.controller.mergeSection(first, second);
  assert.deepEqual(Array.from(merged.items, (item) => item.id), ['netease:1', 'netease:2', 'netease:3']);
  assert.equal(h.controller.nextPage(merged).offset, 4);
  assert.equal(h.controller.nextPage(merged).cursor, 'next');
  assert.deepEqual(first.items.map((item) => item.id), ['netease:1', 'netease:2']);
});

test('the Chrome edition searches only the local library, even if another service was chosen before', async () => {
  const h = harness({ chromeEdition: true, stored: { 'mineradio-main-search-provider-v1': 'netease' } });
  assert.deepEqual(Array.from(h.controller.getTabs(), (tab) => tab.id), ['all', 'local']);
  assert.equal(h.controller.getSelection(), 'all');
  assert.equal(h.controller.select('netease'), false);
  await assert.rejects(async () => h.controller.loadMore('Song', { providerId: 'netease', offset: 0, items: [] }), /no longer searchable/);
  assert.equal(h.calls.length, 0);
});
