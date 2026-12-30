'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const core = require('../chrome-extension-src/local-library-core.js');

test('stable local fingerprints preserve reconnect identity without exposing raw paths', async () => {
  const first = { name: 'B.mp3', size: 321, lastModified: 456 };
  const again = { name: 'B.mp3', size: 321, lastModified: 456 };
  const changed = { name: 'B.mp3', size: 322, lastModified: 456 };

  const fingerprint = await core.stableFingerprint(first, 'Album/B.mp3');
  assert.equal(fingerprint, await core.stableFingerprint(again, 'Album/B.mp3'));
  assert.notEqual(fingerprint, await core.stableFingerprint(changed, 'Album/B.mp3'));
  assert.match(fingerprint, /^fp1:[a-f0-9]{64}$/);
  assert.equal(fingerprint.includes('Album'), false);
});

test('tombstone matching is fingerprint based and normalization is bounded', () => {
  const tombstone = core.normalizeTombstone({
    fingerprint: `fp1:${'a'.repeat(64)}`,
    localFileId: 'track-b',
    deletedAt: 100,
    updatedAt: 101,
    reason: 'user-delete',
  });

  assert.deepEqual(tombstone, {
    schemaVersion: 1,
    fingerprint: `fp1:${'a'.repeat(64)}`,
    localFileId: 'track-b',
    deletedAt: 100,
    updatedAt: 101,
    reason: 'user-delete',
  });
  assert.equal(core.isTombstoned({ fingerprint: tombstone.fingerprint, title: 'renamed' }, tombstone), true);
  assert.equal(core.isTombstoned({ fingerprint: `fp1:${'b'.repeat(64)}` }, tombstone), false);
  assert.equal(core.normalizeTombstone({ fingerprint: 'raw-path', deletedAt: 1 }), null);
});

test('legacy fingerprint inputs normalize separators and case deterministically', () => {
  assert.equal(
    core.fingerprintSeed({ name: 'Song.MP3', size: 7, lastModified: 9 }, 'Music\\Album\\Song.MP3'),
    'music/album/song.mp3|7|9',
  );
});
