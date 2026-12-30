'use strict';
// Which LRCLIB entry is used, and how each kind of song asks for it.
const assert = require('node:assert/strict');
const test = require('node:test');
const lrclib = require('../chrome-extension-src/lyrics/lrclib-client.js');
const simplified = require('../chrome-extension-src/lyrics/simplified.js');
const aligner = require('../chrome-extension-src/lyrics/lyrics-aligner.js');
const resolverModule = require('../chrome-extension-src/lyrics/lyrics-resolver.js');
const runtimeModule = require('../chrome-extension-src/lyrics/runtime.js');

const entry = (trackName, artistName, duration, start, words = 'la la la') => ({ trackName, artistName, albumName: '', duration, instrumental: false, plainLyrics: words, syncedLyrics: start === null ? null : `[00:${String(start).padStart(2, '0')}.00]${words}` });
function client(rows) {
  const asked = [];
  const found = lrclib.create({
    store: null, simplified, sleep: () => Promise.resolve(),
    fetch: async (address) => {
      const url = new URL(address), title = url.searchParams.get('track_name') || url.searchParams.get('q') || '';
      asked.push(url);
      const hits = rows.filter((row) => title.toLowerCase().includes(row.trackName.toLowerCase()) || row.trackName.toLowerCase().includes(title.toLowerCase()));
      if (url.pathname === '/api/get') return { status: 404, ok: false, json: async () => ({}) };
      return { status: 200, ok: true, json: async () => hits };
    },
  });
  return { found, asked };
}

test('the studio version is chosen over a live one of nearly the same length', async () => {
  const { found } = client([entry('Hello (Live)', 'Adele', 295, 30, 'live words'), entry('Hello', 'Adele', 296, 6, 'studio words')]);
  assert.match((await found.lookup({ title: 'Hello', artist: 'Adele', album: '25', duration: 295 })).synced, /studio words/);
});

test('an entry whose timing disagrees with the others is passed over', async () => {
  const { found } = client([entry('Yellow', 'Coldplay', 267, 1, 'badly timed'), entry('Yellow', 'Coldplay', 267, 34, 'good one'), entry('Yellow', 'Coldplay', 267, 34, 'good two'), entry('Yellow', 'Coldplay', 268, 34, 'good three')]);
  assert.match((await found.lookup({ title: 'Yellow', artist: 'Coldplay', album: '', duration: 267 })).synced, /good/);
});

test('lyrics timed for another length are never used as they are', async () => {
  const { found } = client([entry('Yellow', 'Coldplay', 320, 34, 'long version')]);
  const answer = await found.lookup({ title: 'Yellow', artist: 'Coldplay', album: '', duration: 267 });
  assert.equal(answer && answer.synced || '', '');
});

test('words with no times are lined up with speech that is cut in other places', () => {
  const text = '[Verse 1]\nI walked along the river\nand the lights were burning low\n[Chorus]\ncarry me home tonight\nwherever you may go';
  const result = aligner.alignPlainLyrics(text, [
    { start: 10, end: 14, text: 'I walked along the river and the' }, { start: 14, end: 17, text: 'lights were burning low carry' }, { start: 17, end: 22, text: 'me home tonight wherever you may go' },
  ]);
  assert.equal(result.accepted, true);
  assert.deepEqual(result.lines.map((line) => line.text), ['I walked along the river', 'and the lights were burning low', 'carry me home tonight', 'wherever you may go']);
  const starts = result.lines.map((line) => line.start);
  [10, 12.9, 16.3, 19.5].forEach((expected, index) => assert.ok(Math.abs(starts[index] - expected) < 1.2, `${index}: ${starts[index]}`));
  assert.ok(starts.every((value, index) => !index || value > starts[index - 1]));
});

test('Apple Music songs are only looked up by name: no captions, no cache, and nothing while online lyrics are off', async () => {
  const touched = [];
  const local = { async readLyricCache() { touched.push('cache'); return { ok: false }; }, async writeLyricCache() { touched.push('write'); }, async requestLocalMusicCaptions() { touched.push('captions'); throw new Error('no'); }, async readLocalMusicLyric() { touched.push('file'); } };
  const registry = { get: () => null, supports: () => false };
  let on = false;
  const { found, asked } = client([entry('Hello', 'Adele', 296, 6)]);
  const runtime = runtimeModule.create({ local, registry, resolverModule, aligner, lrclibClient: found, lrclibEnabled: () => Promise.resolve(on) });
  const song = { type: 'apple-music', provider: 'apple-music', appleMusicId: '9', name: 'Hello', artist: 'Adele', album: '25', duration: 295 };
  assert.equal((await runtime.resolveLocalTrack(song, {})).kind, 'fallback');
  assert.equal(asked.length, 0);
  on = true;
  const result = await runtime.resolveLocalTrack(song, {});
  assert.equal(result.kind, 'timed');
  assert.ok(asked.length > 0);
  assert.ok(asked.every((url) => url.hostname === 'lrclib.net' && !/appleMusic|9$/.test(url.search.replace(/duration=\d+/, ''))), 'no Apple identifier is sent');
  const before = asked.length;
  assert.equal((await runtime.resolveLocalTrack({ ...song, appleStation: true }, {})).kind, 'fallback', 'radio has no position to follow');
  assert.equal(asked.length, before);
  assert.deepEqual(touched, []);
});
