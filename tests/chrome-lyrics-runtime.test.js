'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const schemaResolver = require('../chrome-extension-src/lyrics/lyrics-resolver.js');
const aligner = require('../chrome-extension-src/lyrics/lyrics-aligner.js');
const match = require('../chrome-extension-src/lyrics/lyrics-match.js');
const runtimeModule = require('../chrome-extension-src/lyrics/runtime.js');

function registry(providers, capabilities) {
  return {
    get(id) { return providers[id] || null; },
    supports(id, name) { return !!(capabilities[id] && capabilities[id][name]); },
  };
}

test('valid sidecar lyrics win without captions, cache, or online access', async () => {
  const calls = [];
  const local = {
    async readLyricCache() { calls.push('cache'); return { ok: false }; },
    async requestLocalMusicCaptions() { calls.push('caption'); throw new Error('not expected'); },
  };
  const netease = { getState() { return { authenticated: true }; }, async search() { calls.push('online'); return { items: [] }; } };
  const runtime = runtimeModule.create({ local, registry: registry({ netease }, { netease: { search: true, lyrics: true } }), resolverModule: schemaResolver, aligner, match });
  const result = await runtime.resolveLocalTrack({ localFileId: 'a', fingerprint: `fp1:${'a'.repeat(64)}`, lyricSource: 'sidecar', lyric: '[00:01.000]Existing' });
  assert.equal(result.source, 'sidecar');
  assert.deepEqual(calls, []);
});

test('local metadata uses only an authenticated capability-gated NetEase adapter', async () => {
  const calls = [];
  const candidate = { id: 'netease:42', providerTrackId: '42', name: 'Exact Song', artist: 'Exact Artist', duration: 180 };
  const netease = {
    getState() { return { authenticated: true }; },
    async search() { calls.push('search'); return { items: [candidate] }; },
    async getLyrics(track) { calls.push(['lyrics', track.providerTrackId]); return { lyric: '[00:01.000]Official lyric' }; },
  };
  const local = { async readLyricCache() { return { ok: false }; }, async requestLocalMusicCaptions() { throw new Error('caption not expected'); }, async writeLyricCache() {} };
  const runtime = runtimeModule.create({ local, registry: registry({ netease }, { netease: { search: true, lyrics: true } }), resolverModule: schemaResolver, aligner, match });
  const result = await runtime.resolveLocalTrack({ localFileId: 'a', name: 'Exact Song', artist: 'Exact Artist', duration: 181, fingerprint: `fp1:${'b'.repeat(64)}` });
  assert.equal(result.source, 'netease-official');
  assert.deepEqual(calls, ['search', ['lyrics', '42']]);
});

test('unconfigured NetEase and Qishui remain zero-network and fall back to on-device captions', async () => {
  const calls = [];
  const qishui = { async search() { calls.push('qishui'); } };
  const netease = { getState() { return { authenticated: false, status: 'unconfigured' }; }, async search() { calls.push('netease'); } };
  const local = {
    async readLyricCache() { return { ok: false }; },
    async requestLocalMusicCaptions() {
      calls.push('caption');
      return { lyric: '[00:00.500]Local speech', segments: [{ start: 0.5, end: 1.5, text: 'Local speech' }], modelVersion: 'test-model' };
    },
    async writeLyricCache() {},
  };
  const runtime = runtimeModule.create({ local, registry: registry({ netease, qishui }, { netease: {}, qishui: { search: true, lyrics: true } }), resolverModule: schemaResolver, aligner, match });
  const result = await runtime.resolveLocalTrack({ localFileId: 'a', name: 'Song', artist: 'Artist', fingerprint: `fp1:${'c'.repeat(64)}` });
  assert.equal(result.source, 'on-device-caption');
  assert.deepEqual(calls, ['caption']);
});

test('remote exact lyrics stay on their owning authorized provider and Qishui is blocked', async () => {
  const calls = [];
  const netease = { async getLyrics(track) { calls.push(track.providerTrackId); return { lyric: '[00:00.000]Exact remote' }; } };
  const runtime = runtimeModule.create({ local: {}, registry: registry({ netease }, { netease: { lyrics: true } }), resolverModule: schemaResolver, aligner, match });
  const result = await runtime.resolveRemoteTrack({ providerId: 'netease', providerTrackId: '99', name: 'Remote' });
  assert.equal(result.source, 'netease-official');
  assert.deepEqual(calls, ['99']);
  const blocked = await runtime.resolveRemoteTrack({ providerId: 'qishui', providerTrackId: '1', name: 'Blocked' });
  assert.equal(blocked.source, 'title-fallback');
  assert.deepEqual(calls, ['99']);
});

test('authorized provider lyrics remain below embedded and sidecar lyrics and are local-cache only', async () => {
  const calls = [];
  const netease = {
    getState() { return { authenticated: true }; },
    async search() { calls.push('search'); return { items: [{ providerTrackId: '42', name: 'Same', artist: 'Artist' }] }; },
    async getLyrics() { calls.push('lyrics'); return { lyric: '[00:02.000]Provider' }; },
  };
  const local = {
    async readLyricCache() { calls.push('cache'); return { ok: false }; },
    async writeLyricCache(_key, payload) { calls.push(['write', payload.cachePolicy]); },
    async requestLocalMusicCaptions() { calls.push('caption'); return null; },
  };
  const runtime = runtimeModule.create({ local, registry: registry({ netease }, { netease: { search: true, lyrics: true } }), resolverModule: schemaResolver, aligner, match });

  const embedded = await runtime.resolveLocalTrack({ localFileId: 'a', name: 'Same', artist: 'Artist', lyricSource: 'embedded', lyric: '[00:01.000]Embedded' });
  assert.equal(embedded.source, 'embedded');
  assert.deepEqual(calls, []);

  const online = await runtime.resolveLocalTrack({ localFileId: 'b', name: 'Same', artist: 'Artist', duration: 0, fingerprint: `fp1:${'d'.repeat(64)}` });
  assert.equal(online.source, 'netease-official');
  assert.equal(online.cachePolicy, 'local-only');
  assert.deepEqual(calls, ['cache', 'search', 'lyrics', ['write', 'local-only']]);
});

test('remote record lyrics cannot masquerade as embedded Local lyrics', async () => {
  const netease = { async getLyrics() { return { lyric: '[00:02.000]Authorized' }; } };
  const runtime = runtimeModule.create({ local: {}, registry: registry({ netease }, { netease: { lyrics: true } }) });
  const result = await runtime.resolveRemoteTrack({ providerId: 'netease', id: 'netease:42', lyric: '[00:01.000]Unverified metadata' });
  assert.equal(result.source, 'netease-official');
  assert.equal(result.lyric, '[00:02.000]Authorized');
  const user = await runtime.resolveRemoteTrack({ providerId: 'netease', id: 'netease:42', lyricSource: 'sidecar', lyric: '[00:01.000]User sidecar' });
  assert.equal(user.source, 'sidecar');
});

test('logged-out remote lyrics neither read private cache nor call the provider', async () => {
  let reads = 0;
  let fetches = 0;
  const netease = {
    getState() { return { requiresAuthentication: true, authenticated: false }; },
    async getLyrics() { fetches++; return { lyric: '[00:01.000]Private online' }; },
  };
  const runtime = runtimeModule.create({
    registry: registry({ netease }, { netease: { lyrics: true } }),
    local: { async readLyricCache() { reads++; return { ok: true, payload: { schemaVersion: 1, lyric: '[00:01.000]Private cache' } }; } },
  });
  const result = await runtime.resolveRemoteTrack({ providerId: 'netease', id: 'netease:42', name: 'Title' });
  assert.equal(result.kind, 'fallback');
  assert.equal(reads, 0);
  assert.equal(fetches, 0);
});

test('logout and relogin during remote lyric fetch discard the former account result without caching it', async () => {
  let finish;
  let listener = () => {};
  let writes = 0;
  let state = { requiresAuthentication: true, authenticated: true, account: { id: 'a' } };
  const netease = { getState() { return state; }, getLyrics() { return new Promise(resolve => { finish = resolve; }); } };
  const reg = registry({ netease }, { netease: { lyrics: true } });
  reg.subscribe = callback => { listener = callback; };
  const runtime = runtimeModule.create({ registry: reg, local: { async writeLyricCache() { writes++; } } });
  const pending = runtime.resolveRemoteTrack({ providerId: 'netease', id: 'netease:42', name: 'Title' });
  await new Promise(setImmediate);
  state = { requiresAuthentication: true, authenticated: false, account: null };
  listener({ type: 'state', providerId: 'netease' });
  state = { requiresAuthentication: true, authenticated: true, account: { id: 'a' } };
  listener({ type: 'state', providerId: 'netease' });
  finish({ lyric: '[00:01.000]Stale account lyric' });
  assert.equal((await pending).kind, 'fallback');
  assert.equal(writes, 0);
});
