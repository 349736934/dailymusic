'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const merge = require('../chrome-extension-src/google-sync/sync-merge.js');
const schema = require('../chrome-extension-src/google-sync/sync-schema.js');

function doc(replicaId, values = {}) {
  return schema.exportSyncDocument(values, { replicaId, exportedAt: values.exportedAt || 100 });
}

test('merge is deterministic for settings, playlists, User FX, and playback', () => {
  const fp = `fp1:${'a'.repeat(64)}`;
  const local = doc('replica-a', {
    settings: { language: { value: 'en-US', updatedAt: 10 } },
    userFx: [{ id: 'fx', name: 'Local', snapshot: { preset: 1 }, updatedAt: 20 }],
    playlists: [{ id: 'p', name: 'Local list', trackFingerprints: [fp], updatedAt: 30 }],
    playback: { fingerprint: fp, currentTime: 4, updatedAt: 40 },
  });
  const remote = doc('replica-b', {
    settings: { language: { value: 'zh-CN', updatedAt: 11 } },
    userFx: [{ id: 'fx', name: 'Remote', snapshot: { preset: 2 }, updatedAt: 19 }],
    playlists: [{ id: 'p', name: 'Remote list', trackFingerprints: [], updatedAt: 30 }],
    playback: { fingerprint: fp, currentTime: 9, updatedAt: 41 },
  });

  const result = merge.mergeSyncDocuments(local, remote);
  assert.equal(result.document.settings.language.value, 'zh-CN');
  assert.equal(result.document.userFx[0].name, 'Local');
  assert.equal(result.document.playlists[0].name, 'Remote list');
  assert.equal(result.document.playback.currentTime, 9);
  assert.equal(local.settings.language.value, 'en-US');
});

test('a newer or equal tombstone suppresses library metadata', () => {
  const fp = `fp1:${'b'.repeat(64)}`;
  const local = doc('local', { library: [{ fingerprint: fp, duration: 12, updatedAt: 50 }] });
  const remote = doc('remote', { tombstones: [{ fingerprint: fp, localFileId: 'b', deletedAt: 50, updatedAt: 50, reason: 'user-delete' }] });

  const result = merge.mergeSyncDocuments(local, remote);
  assert.deepEqual(result.document.library, []);
  assert.equal(result.document.tombstones[0].fingerprint, fp);
});
