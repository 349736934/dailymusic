'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const root = path.resolve(__dirname, '..');

function harness(getPlaylist) {
  const state = { requiresAuthentication: true, authenticated: true, authAttemptId: 'a', account: { id: 'one' } };
  const calls = [];
  const window = { MineRadioMusicProviders: {
    getProviderState: () => state,
    supports: (id, capability) => id === 'netease' && capability === 'playlistDetails',
    get: () => ({ getPlaylist: (record, options) => { calls.push({ record, options }); return getPlaylist(record, options); } }),
  } };
  const context = vm.createContext({ window, setTimeout, clearTimeout });
  for (const file of ['providers/models.js', 'provider-integration.js']) vm.runInContext(fs.readFileSync(path.join(root, 'chrome-extension-src', file), 'utf8'), context);
  return { api: window.MineRadioProviderIntegration, state, calls };
}

test('playlist pages normalize qualified IDs and preserve user text through the authorized provider interface', async () => {
  const h = harness(() => ({ playlist: { id: '7', name: '用户列表' }, tracks: [{ id: '42', name: '<b>歌曲</b>' }], hasMore: false }));
  assert.equal(typeof h.api.loadPlaylistPage, 'function');
  const result = await h.api.loadPlaylistPage('netease', 'netease:7', { offset: 0, limit: 50 });
  assert.equal(h.calls[0].record.providerPlaylistId, '7');
  assert.equal(h.calls[0].options.limit, 50);
  assert.equal(result.tracks[0].id, 'netease:42');
  assert.equal(result.tracks[0].name, '<b>歌曲</b>');
  assert.equal(result.playlist.name, '用户列表');
  assert.equal(result.playlist.editable, false);
  assert.equal(result.nextOffset, 1);
});

test('logout or a different account discards an in-flight playlist detail', async () => {
  let reply;
  const h = harness(() => new Promise((resolve) => { reply = resolve; }));
  assert.equal(typeof h.api.loadPlaylistPage, 'function');
  const pending = h.api.loadPlaylistPage('netease', '7');
  h.state.account = { id: 'two' };
  reply({ tracks: [{ id: 'private' }] });
  await assert.rejects(pending, { code: 'LIBRARY_CANCELLED' });
});

test('signed-out or unavailable playlist details never reach a provider', async () => {
  const h = harness(() => { throw new Error('must not be reached'); });
  assert.equal(typeof h.api.loadPlaylistPage, 'function');
  h.state.authenticated = false;
  await assert.rejects(h.api.loadPlaylistPage('netease', '7'), { code: 'AUTHENTICATION_REQUIRED' });
  await assert.rejects(h.api.loadPlaylistPage('qishui', '7'), { code: 'CAPABILITY_UNAVAILABLE' });
  assert.equal(h.calls.length, 0);
});
