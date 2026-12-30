'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const root = path.resolve(__dirname, '..');

function shelfItems(catalog, localPlayable = false) {
  const source = fs.readFileSync(path.join(root, 'public/js/modules/04-shelf/01-manager-core.js'), 'utf8');
  // Execute the real shelf data-selection closure, without allocating its WebGL renderer.
  const dataClosure = source.slice(0, source.indexOf('  function makeRoundRect(')) + 'return currentItems();\n}';
  const context = vm.createContext({ window: { MineRadioProviderCatalog: catalog }, userPlaylists: [], playlistCatalogRevision: 1,
    playQueue: [], myPodcastCollections: [], fx: {}, hasPlayableMusicSource: () => localPlayable, compactCount: String });
  vm.runInContext(dataClosure, context);
  return context.makeShelfManager();
}

test('the existing shelf includes the shared provider catalog even when Local has no playlists', () => {
  const rows = [{ id: 'netease:7', providerPlaylistId: '7', providerId: 'netease', name: '用户歌单', trackCount: 4 }];
  const items = shelfItems({ playlists: (local) => local.concat(rows), shelfItem: (record) => ({ type: 'playlist', title: record.name, playlistId: record.id, provider: record.providerId }) });
  assert.equal(items.length, 1);
  assert.equal(items[0].playlistId, 'netease:7');
  assert.equal(items[0].title, '用户歌单');
});

test('desktop shelf without the Chrome catalog retains its existing empty behavior', () => {
  assert.equal(shelfItems(undefined).length, 0);
});

test('shelf row localization accepts only synthetic status messages and preserves user titles', () => {
  const source = fs.readFileSync(path.join(root, 'public/js/modules/04-shelf/03-content-list-manager.js'), 'utf8');
  const context = vm.createContext({ mineRadioT: (key) => ({ 'providers.loading': 'Loading…', 'providers.netease': 'NetEase' })[key] });
  vm.runInContext(source.slice(source.indexOf('  function contentRowTitle('), source.indexOf('  function isLoadingContent(')), context);
  assert.equal(context.contentRowTitle({ name: '加载中...', uiStatusKey: 'providers.loading' }), 'Loading…');
  assert.equal(context.contentRowTitle({ id: 'netease:7', name: '用户歌曲', uiStatusKey: 'providers.loading' }), '用户歌曲');
  assert.equal(context.contentRowTitle({ name: '用户歌曲', uiStatusKey: 'providers.netease' }), '用户歌曲');
});

test('account invalidation closes only that provider’s open shelf detail', () => {
  let closed = 0;
  const window = { __fixtureContentList: { getProviderId: () => 'netease', close: () => { closed++; } } };
  // Replace only the expensive WebGL detail renderer at its ownership boundary.
  const source = fs.readFileSync(path.join(root, 'public/js/modules/04-shelf/01-manager-core.js'), 'utf8')
    .replace('var contentList = null;', 'var contentList = window.__fixtureContentList;');
  const context = vm.createContext({ window });
  vm.runInContext(source, context);
  assert.equal(typeof context.shelfManager.invalidateProvider, 'function');
  context.shelfManager.invalidateProvider('spotify');
  assert.equal(closed, 0);
  context.shelfManager.invalidateProvider('netease');
  assert.equal(closed, 1);
});

test('the actual 3D detail header translates app-owned counts without translating its title', () => {
  const window = {};
  vm.runInNewContext(fs.readFileSync(path.join(root, 'chrome-extension-src/i18n/en-US.js'), 'utf8'), { window });
  const labels = [];
  const ctx = new Proxy({}, { get: (_, key) => key === 'fillText' ? (text) => labels.push(text) : key === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => {} });
  const source = fs.readFileSync(path.join(root, 'public/js/modules/04-shelf/03-content-list-manager.js'), 'utf8');
  const context = vm.createContext({ ensurePanel() {}, panel: { canvas: { width: 900, height: 1024, getContext: () => ctx } },
    makeRoundRect() {}, shelfSettings: () => ({ bgOpacity: 0.5 }), canvasAccent: () => '', playlistTitle: '用户歌单',
    ellipsize: (_, text) => text, allTracks: [{ id: 'netease:7' }], contentKind: 'playlist', contentTotalCount: 1,
    isLoadingLabel: () => false, mineRadioT: (key, fallback, params) => (window.MineRadioMessages['en-US'][key] || fallback).replace(/\{count\}/g, String(params && params.count)),
  });
  vm.runInContext(source.slice(source.indexOf('  function drawPanel()'), source.indexOf('    var coverUrl = sourceCard')) + '}', context);
  context.drawPanel();
  assert.equal(labels[0], '用户歌单');
  assert.equal(labels[1], '1 tracks');
});
