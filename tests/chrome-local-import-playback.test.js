'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const core = require('../chrome-extension-src/local-import-core.js');

const key = (track) => track.id;

test('explicit import preserves unrelated queue entries and selects the first import', () => {
  const existing = [{ id: 'old-a' }, { id: 'old-b' }];
  const imported = [{ id: 'new-c' }, { id: 'new-d' }];
  const result = core.mergeExplicitImports(existing, imported, key);

  assert.deepEqual(result.queue.map(key), ['old-a', 'old-b', 'new-c', 'new-d']);
  assert.equal(result.selectedIndex, 2);
  assert.deepEqual(result.importedIndexes, [2, 3]);
  assert.deepEqual(existing.map(key), ['old-a', 'old-b']);
});

test('re-import replaces its matching queue record without duplication', () => {
  const result = core.mergeExplicitImports(
    [{ id: 'old-a', url: 'one' }, { id: 'track-b', url: 'stale' }, { id: 'old-c' }],
    [{ id: 'track-b', url: 'fresh' }],
    key,
  );

  assert.deepEqual(result.queue.map(key), ['old-a', 'track-b', 'old-c']);
  assert.equal(result.queue[1].url, 'fresh');
  assert.equal(result.selectedIndex, 1);
});

test('unplayable explicit items stay ordered while first playable is selected', () => {
  const result = core.mergeExplicitImports([], [
    { id: 'missing', localMissing: true, localUrl: '' },
    { id: 'ready', localMissing: false, localUrl: 'blob:ready' },
  ], key, (track) => !!track.localUrl && !track.localMissing);

  assert.deepEqual(result.queue.map(key), ['missing', 'ready']);
  assert.equal(result.selectedIndex, 1);
});
