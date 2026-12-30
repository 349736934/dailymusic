'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const file = path.resolve(__dirname, '../chrome-extension-src/providers/provider-sidebar.js');

function render(sections, detail) {
  assert.ok(fs.existsSync(file), 'Chrome sidebar provider renderer is present');
  const window = {};
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), { window });
  return window.MineRadioProviderSidebar.render(sections, (key) => key, detail);
}

test('remote sidebar cards carry raw and qualified provenance without writable Local controls or active user HTML', () => {
  const html = render([{ providerId: 'netease', status: 'ready', playlists: [
    { id: 'netease:7', providerPlaylistId: '7', name: '<img src=x onerror=alert(1)> 用户列表', trackCount: 3 },
  ], pages: {} }], (record, provider) => `<div data-detail="${provider}:${record.id}"></div>`);
  assert.match(html, /data-playlist-provider="netease"/);
  assert.match(html, /data-playlist-id="7"/);
  assert.match(html, /data-detail="netease:7"/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt; 用户列表/);
  assert.doesNotMatch(html, /<img|data-local-|data-pl-detail-collection/);
});

test('sidebar loading, empty, error, signed-out and paging states use central translation keys', () => {
  for (const [status, key] of [['loading', 'providers.loading'], ['ready', 'providers.empty'], ['error', 'providers.error'], ['signed_out', 'providers.connect']]) {
    const html = render([{ providerId: 'netease', status, playlists: [], pages: {} }]);
    assert.ok(html.includes(key));
    if (status === 'error') assert.match(html, /data-provider-catalog-action="refresh"/);
    if (status === 'signed_out') assert.match(html, /data-provider-catalog-action="connect"/);
  }
  assert.match(render([{ providerId: 'netease', status: 'ready', playlists: [], pages: { playlists: { hasMore: true } } }]), /data-provider-catalog-action="more"/);
  assert.match(render([{ providerId: 'netease', status: 'ready', playlists: [], pages: { playlists: { error: { code: 'PAGINATION_STALLED' } } } }]), /data-provider-catalog-action="refresh"/);
});

test('the existing playlist detail renders English app copy but leaves user titles and artists untouched', () => {
  const root = path.resolve(__dirname, '..');
  const window = { MineRadioProviderIntegration: {}, innerHeight: 800 };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'chrome-extension-src/i18n/en-US.js'), 'utf8'), { window });
  const messages = window.MineRadioMessages['en-US'];
  const source = fs.readFileSync(path.join(root, 'public/js/modules/06-lyrics/02-playlist-detail.js'), 'utf8');
  const context = vm.createContext({ window, playlistPanelDetailState: { key: 'netease:7', tracks: [{ id: 'netease:42', name: '用户歌曲', artist: '用户歌手' }] },
    PLAYLIST_DETAIL_ROW_STEP: 56, PLAYLIST_DETAIL_VIRTUAL_OVERSCAN: 4, PLAYLIST_DETAIL_INITIAL_RENDER: 48,
    escHtml: (value) => String(value), songCoverSrc: () => '', playlistPanelDetailShellHeight: () => 400,
    mineRadioT: (key, fallback, params) => String(messages[key] || fallback).replace(/\{(\w+)\}/g, (_, name) => String(params && params[name] || '')),
  });
  for (const [start, end] of [['function normalizePlaylistProvider(', 'function playlistPanelProviderId('], ['function playlistPanelNoticeHtml(', 'var PLAYLIST_REORDER_STORE_KEY'], ['function playlistPanelDetailHtml(', 'function renderPlaylistPanelDetailState(']]) {
    vm.runInContext(source.slice(source.indexOf(start), source.indexOf(end)), context);
  }
  const html = context.playlistPanelDetailHtml({ id: '7', name: '用户列表', subscribed: true }, 'netease', { viewport: 400 });
  assert.ok(html.includes('用户歌曲') && html.includes('用户歌手') && html.includes('用户列表'));
  assert.doesNotMatch(html.replace(/用户歌曲|用户歌手|用户列表/g, ''), /[\u3400-\u9fff]/);
  assert.doesNotMatch(html, /data-pl-detail-collection/);
  context.playlistPanelDetailState.loading = true;
  context.playlistPanelDetailState.tracks = [];
  assert.doesNotMatch(context.playlistPanelDetailRowsHtml({}), /[\u3400-\u9fff]/);
});
