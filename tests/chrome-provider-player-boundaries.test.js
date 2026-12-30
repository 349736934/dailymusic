'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('Chrome records listening history locally without posting to the donor statistics API', async () => {
  const requests = [];
  const storage = new Map();
  const context = vm.createContext({
    window: { __MINERADIO_LOCAL_EDITION__: true },
    fetch: async url => { requests.push(url); },
    localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
    HOME_LISTEN_STATS_KEY: 'stats', listenStatsState: { history: [], songs: {}, artists: {} },
    audio: { paused: true, duration: 180, currentTime: 90 }, emptyHomeActive: false,
    listenSession: { sessionId: 'session', key: 'netease:42', listenMs: 90000, maxProgress: 0.5, song: { id: 'netease:42', provider: 'netease', name: '用户歌曲', artist: 'User Artist' } },
  });
  vm.runInContext(read('public/js/modules/05-playback/02-listen-stats.js'), context);
  context.finalizeListenSession(false);
  await new Promise(setImmediate);
  assert.deepEqual(requests, []);
  assert.equal(JSON.parse(storage.get('stats')).history[0].name, '用户歌曲');
  assert.equal(JSON.parse(storage.get('stats')).history[0].listenMs, 90000);
});

test('Chrome playback failures cannot enter donor cross-provider recovery', async () => {
  let classified = false;
  const context = vm.createContext({
    window: { __MINERADIO_LOCAL_EDITION__: true },
    playbackRestrictionCategory() { classified = true; return 'unavailable'; },
    songProviderKey: () => 'netease',
    alternatePlaybackProviders: () => [],
    ensureSourceFallbackRecovery: () => null,
  });
  vm.runInContext(read('public/js/modules/05-playback/11-provider-fallback.js'), context);
  context.playbackRestrictionCategory = () => { classified = true; return 'unavailable'; };
  context.alternatePlaybackProviders = () => [];
  context.ensureSourceFallbackRecovery = () => null;
  assert.equal(await context.tryAutoPlaybackFallback({ providerId: 'netease', id: 'netease:42' }, {}, 0, 1, {}), null);
  assert.equal(classified, false);
});
