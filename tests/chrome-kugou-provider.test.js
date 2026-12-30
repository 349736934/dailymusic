'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

test('Kugou stays inspectable and every operation is zero-network until an official contract exists', async () => {
  const effects = [];
  const forbidden = () => { effects.push('external-effect'); throw new Error('Forbidden provider effect'); };
  const window = { fetch: forbidden, WebSocket: forbidden, XMLHttpRequest: forbidden,
    chrome: { permissions: { request: forbidden }, tabs: { create: forbidden } },
    document: { get cookie() { return forbidden(); } } };
  const context = vm.createContext({ window, fetch: forbidden, console, setTimeout, clearTimeout });
  for (const file of ['models.js', 'music-provider.js', 'kugou-music-provider.js']) {
    const filename = path.join(__dirname, '../chrome-extension-src/providers', file);
    if (fs.existsSync(filename)) vm.runInContext(fs.readFileSync(filename, 'utf8'), context);
  }
  const provider = window.MineRadioMusicProviders.get('kugou');
  assert.ok(provider, 'Kugou must be a registered provider, not fabricated by the UI');
  await provider.initialize();
  assert.equal(provider.getState().networkEnabled, false);
  assert.equal(provider.getState().authenticated, false);
  assert.equal(Object.values(provider.getCapabilities()).some(Boolean), false);
  assert.equal((await provider.search('用户歌曲')).length, 0);
  assert.equal((await provider.getLibrary()).tracks.length, 0);
  assert.equal((await provider.getPlaylists()).length, 0);
  assert.equal(await provider.getTrack('kugou:42'), null);
  assert.equal(await provider.getArtwork({ id: 'kugou:42' }), '');
  for (const method of ['login', 'logout', 'getProfile', 'getAlbum', 'getArtist', 'getPlaylist', 'getLikedSongs', 'getLyrics', 'getRecommendations', 'getRelatedTracks', 'play', 'resolvePlayback']) {
    await assert.rejects(provider[method]({ id: 'kugou:42' }), { code: 'CAPABILITY_UNAVAILABLE' });
  }
  assert.deepEqual(effects, []);
});
