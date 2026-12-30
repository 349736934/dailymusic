(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./sync-schema.js'));
  else if (root) root.MineRadioGoogleSyncMerge = factory(root.MineRadioGoogleSyncSchema);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (schema) {
  'use strict';

  if (!schema) throw new Error('GOOGLE_SYNC_SCHEMA_REQUIRED');

  function winner(left, right) {
    if (!left) return right || null;
    if (!right) return left;
    var leftTime = Number(left.updatedAt) || 0;
    var rightTime = Number(right.updatedAt) || 0;
    if (leftTime !== rightTime) return leftTime > rightTime ? left : right;
    // Unknown age on both sides: keep what the account (remote) already has.
    if (!leftTime) return right;
    return String(left.replicaId || '').localeCompare(String(right.replicaId || '')) >= 0 ? left : right;
  }

  function collection(left, right, keyFor) {
    var map = new Map();
    (left || []).forEach(function (item) { map.set(keyFor(item), item); });
    (right || []).forEach(function (item) {
      var key = keyFor(item);
      map.set(key, winner(map.get(key), item));
    });
    return Array.from(map.values()).sort(function (a, b) { return keyFor(a).localeCompare(keyFor(b)); });
  }

  function mergeSyncDocuments(localInput, remoteInput) {
    var local = schema.validateSyncDocument(localInput);
    var remote = schema.validateSyncDocument(remoteInput);
    var settings = {};
    new Set(Object.keys(local.settings).concat(Object.keys(remote.settings))).forEach(function (key) {
      settings[key] = winner(local.settings[key], remote.settings[key]);
    });
    var tombstones = collection(local.tombstones, remote.tombstones, function (item) { return item.fingerprint; });
    var tombstoneMap = new Map(tombstones.map(function (item) { return [item.fingerprint, item]; }));
    var driveIds = new Map();
    local.library.concat(remote.library).forEach(function (item) { if (item.driveFileId) driveIds.set(item.fingerprint, item.driveFileId); });
    var library = collection(local.library, remote.library, function (item) { return item.fingerprint; }).map(function (item) {
      // The newest details win, but a known Drive copy is never forgotten.
      if (item.driveFileId || !driveIds.has(item.fingerprint)) return item;
      return Object.assign({}, item, { driveFileId: driveIds.get(item.fingerprint) });
    }).filter(function (item) {
      var deleted = tombstoneMap.get(item.fingerprint);
      return !deleted || Number(deleted.deletedAt || deleted.updatedAt) < Number(item.updatedAt || 0);
    });
    var merged = {
      schemaVersion: 1,
      appVersion: '1.6.4',
      replicaId: local.replicaId,
      exportedAt: Math.max(Date.now(), local.exportedAt, remote.exportedAt),
      settings: settings,
      visual: winner(local.visual, remote.visual),
      userFx: collection(local.userFx, remote.userFx, function (item) { return item.id; }),
      playlists: collection(local.playlists, remote.playlists, function (item) { return item.id; }),
      library: library,
      tombstones: tombstones,
      playback: winner(local.playback, remote.playback),
      lyricOffsets: collection(local.lyricOffsets, remote.lyricOffsets, function (item) { return item.id; }),
      listenRollups: collection(local.listenRollups, remote.listenRollups, function (item) { return item.id; })
    };
    return {
      document: schema.validateSyncDocument(merged),
      summary: {
        settings: Object.keys(settings).length,
        library: library.length,
        tombstones: tombstones.length,
        playlists: merged.playlists.length,
        userFx: merged.userFx.length
      }
    };
  }

  return Object.freeze({ mergeSyncDocuments: mergeSyncDocuments });
});
