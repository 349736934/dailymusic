'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../public/js/modules/06-lyrics/00-lyrics-fetch-parse.js'), 'utf8');

function harness(resolveRemoteTrack) {
  const calls = [];
  const context = vm.createContext({
    console, setTimeout, clearTimeout, trackSwitchToken: 7,
    startupAutoplayPreference: true, restoredLastPlaybackSnapshot: null, pendingPlaybackResumeAt: 0,
    window: {
      __MINERADIO_LOCAL_EDITION__: true,
      MineRadioLyricsRuntime: resolveRemoteTrack && { resolveRemoteTrack },
      MineRadioProviderIntegration: { async loadLyrics() { calls.push('bypass'); return {}; } },
    },
    songProviderKey: song => song.providerId,
    simpleSearchNorm: value => String(value || '').toLowerCase(),
    cloneLyricLines: lines => JSON.parse(JSON.stringify(lines)),
    normalizeStageLyricText: text => String(text || '').trim(),
    apiJson: async () => { calls.push('desktop'); return {}; },
    setOriginalLyricsState(lines, karaoke, timing) { context.rendered = { lines, karaoke, timing }; },
    applyPreferredLyricsForCurrent() {},
    document: { getElementById() { return { textContent: '' }; } },
  });
  vm.runInContext(source, context);
  return { context, calls };
}

for (const behavior of ['plain', 'fallback', 'missing', 'error']) {
  test(`Chrome ${behavior} lyric result never falls through to donor APIs or bypasses the resolver`, async () => {
    const h = harness(behavior === 'missing' ? null : async () => {
      if (behavior === 'error') throw new Error('Provider unavailable');
      return { kind: behavior, lyric: behavior === 'plain' ? 'First line\n第二行' : '' };
    });
    await h.context.fetchLyric({ providerId: 'netease', id: 'netease:42', name: 'User title' }, 7);
    assert.deepEqual(h.calls, []);
    assert.equal(h.context.rendered.karaoke, false);
    if (behavior === 'plain') {
      assert.equal(h.context.rendered.timing, 'plain');
      assert.equal(h.context.rendered.lines.length, 1, 'plain text is one static block, not fabricated synchronized lines');
      assert.equal(h.context.rendered.lines[0].text, 'First line\n第二行');
    }
  });
}

test('Chrome cannot schedule a donor cross-provider lyric translation fallback', () => {
  const h = harness(async () => null);
  assert.equal(h.context.shouldFetchNeteaseLyricTranslationFallback({ providerId: 'qq', name: 'Song' }, { usableLyric: true }), false);
});

test('Chrome queue lyric prefetch also uses the central resolver, never the desktop cache or API', async () => {
  const resolvedIds = [];
  const h = harness(async track => { resolvedIds.push(track.id); return { kind: 'fallback', lyric: '' }; });
  h.context.audio = { paused: false };
  h.context.playQueue = [{ providerId: 'local', id: 'local:a' }, { providerId: 'netease', id: 'netease:42' }];
  h.context.currentIdx = 0;
  await h.context.runQueueLyricPrefetch(0, 0);
  assert.deepEqual(resolvedIds, ['netease:42']);
  assert.deepEqual(h.calls, []);
});

test('a stale resolved lyric cannot replace the new song display', async () => {
  let finish;
  const h = harness(() => new Promise(resolve => { finish = resolve; }));
  const pending = h.context.fetchLyric({ providerId: 'netease', id: 'netease:42', name: 'Old song' }, 7);
  h.context.trackSwitchToken = 8;
  finish({ kind: 'plain', lyric: 'Old text' });
  await pending;
  assert.equal(h.context.rendered, undefined);
  assert.deepEqual(h.calls, []);
});

test('an authorized timed lyric cannot be overwritten by unverified inline karaoke metadata', async () => {
  const h = harness(async () => ({ kind: 'timed', lyric: '[00:01.000]Authorized line' }));
  await h.context.fetchLyric({
    providerId: 'netease', id: 'netease:42', name: 'User title',
    yrc: '[1000,2000](1000,2000,0)Unverified karaoke',
  }, 7);
  assert.equal(h.context.rendered.lines[0].text, 'Authorized line');
  assert.equal(h.context.rendered.karaoke, false);
  assert.deepEqual(h.calls, []);
});
