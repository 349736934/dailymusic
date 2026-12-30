'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const aligner = require('../chrome-extension-src/lyrics/lyrics-aligner.js');

test('plain lyrics align monotonically to speech while preserving the original words', () => {
  const text = 'Hello,   world!\nKeep 用户 text exact\nThis is the ending.';
  const result = aligner.alignPlainLyrics(text, [
    { start: 0.4, end: 1.8, text: 'hello world' },
    { start: 2.3, end: 4.0, text: 'keep 用户 text exact' },
    { start: 5.2, end: 7.0, text: 'this is the ending' },
  ]);
  assert.equal(result.accepted, true);
  assert.deepEqual(result.lines.map((line) => line.text), ['Hello,   world!', 'Keep 用户 text exact', 'This is the ending.']);
  assert.deepEqual(result.lines.map((line) => line.start), [0.4, 2.3, 5.2]);
  assert.match(result.lyric, /^\[00:00\.400\]Hello,   world!/);
});

test('valid timed lyrics are never aligned or overwritten', () => {
  const timed = '[00:01.000]Already timed';
  const result = aligner.alignPlainLyrics(timed, [{ start: 9, end: 10, text: 'Already timed' }]);
  assert.equal(result.accepted, false);
  assert.equal(result.reason, 'already-timed');
  assert.equal(result.lyric, timed);
});

test('low-confidence or sparse matches remain plain and unsynchronized', () => {
  const plain = 'red moon\nblue river\ngolden road\nquiet home';
  const result = aligner.alignPlainLyrics(plain, [{ start: 1, end: 2, text: 'completely unrelated speech' }]);
  assert.equal(result.accepted, false);
  assert.equal(result.lyric, plain);
  assert.ok(result.confidence < aligner.ACCEPT_THRESHOLD);
});
