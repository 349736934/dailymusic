'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const aligner = require('../chrome-extension-src/lyrics/lyrics-aligner.js');
const resolverModule = require('../chrome-extension-src/lyrics/lyrics-resolver.js');

function provider(id, priority, result, calls) {
  return {
    id,
    priority,
    canResolve() { return true; },
    async resolve() { calls.push(id); return result; },
  };
}

test('resolver stops at the highest-priority valid timed result', async () => {
  const calls = [];
  const resolver = resolverModule.create({ providers: [
    provider('sidecar', 20, { source: 'sidecar', kind: 'timed', lyric: '[00:00.000]Sidecar', confidence: 1 }, calls),
    provider('online', 40, { source: 'netease', kind: 'timed', lyric: '[00:00.000]Online', confidence: 0.99 }, calls),
  ], aligner });
  const result = await resolver.resolve({ name: 'Song' }, {});
  assert.equal(result.source, 'sidecar');
  assert.deepEqual(calls, ['sidecar']);
});

test('authorized plain lyrics align only when caption evidence passes confidence', async () => {
  const calls = [];
  const resolver = resolverModule.create({ providers: [
    provider('online', 40, { source: 'netease-official', kind: 'plain', lyric: 'First line\nSecond line\nLast line', confidence: 0.95, cachePolicy: 'local-only' }, calls),
    provider('caption', 60, { source: 'on-device-caption', kind: 'caption', lyric: '[00:01.000]First line', segments: [
      { start: 1, end: 2, text: 'first line' },
      { start: 3, end: 4, text: 'second line' },
      { start: 5, end: 6, text: 'last line' },
    ], confidence: 0.8 }, calls),
  ], aligner });
  const result = await resolver.resolve({ name: 'Song' }, {});
  assert.equal(result.kind, 'timed');
  assert.equal(result.source, 'aligned:netease-official');
  assert.match(result.lyric, /\[00:05\.000\]Last line/);
  assert.deepEqual(calls, ['online', 'caption']);
});

test('failed alignment retains on-device captions and never fabricates timestamps', async () => {
  const calls = [];
  const resolver = resolverModule.create({ providers: [
    provider('embedded', 10, { source: 'embedded', kind: 'plain', lyric: 'Unrelated lyric text', confidence: 1 }, calls),
    provider('caption', 60, { source: 'on-device-caption', kind: 'caption', lyric: '[00:02.000]spoken words', segments: [{ start: 2, end: 3, text: 'spoken words' }], confidence: 0.8 }, calls),
  ], aligner });
  const result = await resolver.resolve({ name: 'Song' }, {});
  assert.equal(result.source, 'on-device-caption');
  assert.equal(result.lyric, '[00:02.000]spoken words');
});

test('Qishui providers are rejected from the 1.5 lyrics registry', () => {
  assert.throws(() => resolverModule.create({ providers: [{ id: 'qishui', priority: 40, canResolve() {}, resolve() {} }], aligner }), /QISHUI_ZERO_NETWORK/);
});
