'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const schema = require('../chrome-extension-src/google-sync/sync-schema.js');

test('sync export holds only the listed fields: song details, never file names, paths, artwork or lyrics', () => {
  const marker = 'MUST-NOT-SYNC-MARKER';
  const document = schema.exportSyncDocument({
    settings: { language: { value: 'en-US', updatedAt: 10 } },
    visual: { value: { preset: 8, glow: 0.4 }, updatedAt: 11 },
    userFx: [{ id: 'fx-1', name: '用户 Custom', snapshot: { preset: 3 }, updatedAt: 12, secret: marker }],
    playlists: [{ id: 'p-1', name: '我的 Mix', trackFingerprints: [`fp1:${'a'.repeat(64)}`], createdAt: 1, updatedAt: 13, lyric: marker }],
    library: [{ fingerprint: `fp1:${'a'.repeat(64)}`, name: marker, title: '歌名', filename: marker, artist: '歌手', album: 'Album', mimeType: 'audio/mpeg', ext: 'mp3', driveFileId: 'drive-file-0001', token: marker, duration: 12, size: 99, lastModified: 4, updatedAt: 14, blob: marker, handle: marker, localUrl: marker, cover: marker, lyric: marker, caption: marker, relativePath: marker }],
    tombstones: [],
    playback: { fingerprint: `fp1:${'a'.repeat(64)}`, currentTime: 5.5, updatedAt: 15, localUrl: marker },
    lyricOffsets: [{ id: `fp1:${'a'.repeat(64)}`, offset: 0.2, updatedAt: 16, lyric: marker }],
    listenRollups: [{ id: `fp1:${'a'.repeat(64)}`, playCount: 2, seconds: 20, updatedAt: 17, artwork: marker }],
    audio: marker,
    accessToken: marker,
  }, { replicaId: 'replica-a', exportedAt: 20 });

  const serialized = JSON.stringify(document);
  assert.equal(serialized.includes(marker), false);
  assert.equal(document.schemaVersion, 1);
  assert.equal(document.userFx[0].name, '用户 Custom');
  assert.equal(document.playlists[0].name, '我的 Mix');
  assert.deepEqual(document.library[0], {
    fingerprint: `fp1:${'a'.repeat(64)}`,
    duration: 12, size: 99, lastModified: 4,
    updatedAt: 14, replicaId: 'replica-a',
    title: '歌名', artist: '歌手', album: 'Album', mimeType: 'audio/mpeg', ext: 'mp3', driveFileId: 'drive-file-0001',
  });
});

test('sync validation rejects unknown schemas, malformed fingerprints, and oversized documents', () => {
  assert.throws(() => schema.validateSyncDocument({ schemaVersion: 2 }), /GOOGLE_SYNC_SCHEMA_UNSUPPORTED/);
  assert.throws(() => schema.exportSyncDocument({ library: [{ fingerprint: 'path/song.mp3' }] }, { replicaId: 'r', exportedAt: 1 }), /GOOGLE_SYNC_FINGERPRINT_INVALID/);
  assert.throws(() => schema.validateSyncDocument({
    schemaVersion: 1,
    appVersion: '1.5.2',
    replicaId: 'r',
    exportedAt: 1,
    settings: {}, visual: null, userFx: [], playlists: [], library: [], tombstones: [], playback: null, lyricOffsets: [], listenRollups: [],
    padding: 'x'.repeat(schema.MAX_DOCUMENT_BYTES),
  }), /GOOGLE_SYNC_DOCUMENT_TOO_LARGE/);
});
