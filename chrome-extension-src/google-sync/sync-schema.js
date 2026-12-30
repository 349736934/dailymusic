(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.MineRadioGoogleSyncSchema = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var MAX_DOCUMENT_BYTES = 4 * 1024 * 1024;
  var FINGERPRINT = /^fp1:[a-f0-9]{64}$/;
  var REPLICA = /^[A-Za-z0-9._-]{1,128}$/;
  var MIME = /^[\w.+-]{1,40}\/[\w.+-]{1,60}$/;
  var EXT = /^[a-z0-9]{1,8}$/;
  var DRIVE_FILE_ID = /^[A-Za-z0-9_-]{1,256}$/;
  var SETTING_KEYS = new Set([
    'language', 'volume', 'diyMode', 'controlsAutoHide', 'playlistPanelPinned',
    'playlistPanelTab', 'userCapsuleAutoHide', 'fxFabAutoHide', 'freeCamera',
    'hotkeys', 'startupAutoplay', 'startupFastSkip', 'startupResumeMode',
    'audioFade', 'cuefieldAutoMix', 'localBeatPrefs', 'listenRollup',
    'customLyricPrefs', 'lyricLayout', 'playbackQuality', 'mainSearchProvider', 'accountProviderOrder', 'visualGuideSeen', 'uploadTipSeen'
  ]);
  var FORBIDDEN_OBJECT_KEYS = new Set([
    'audio', 'blob', 'handle', 'fileHandle', 'localUrl', 'cover', 'artwork', 'lyric', 'lyrics',
    'caption', 'captions', 'token', 'accessToken', 'refreshToken', 'secret',
    'filename', 'fileName', 'relativePath', 'path', 'backgroundImage', 'backgroundVideo',
    'customBackground', 'backgroundMedia', 'customFont', 'fontData', 'credential'
  ]);

  function fail(code) {
    var error = new Error(code);
    error.code = code;
    throw error;
  }

  function number(value, fallback) {
    var parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : (fallback || 0);
  }

  function text(value, max) {
    return String(value == null ? '' : value).replace(/\0/g, '').slice(0, max || 1000);
  }

  function replicaId(value) {
    var id = text(value, 128);
    if (!REPLICA.test(id)) fail('GOOGLE_SYNC_REPLICA_INVALID');
    return id;
  }

  function fingerprint(value) {
    var id = text(value, 80);
    if (!FINGERPRINT.test(id)) fail('GOOGLE_SYNC_FINGERPRINT_INVALID');
    return id;
  }

  function safeValue(value, depth) {
    depth = depth || 0;
    if (depth > 5) return null;
    if (value == null || typeof value === 'boolean') return value;
    if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
    if (typeof value === 'string') return text(value, 4096);
    if (Array.isArray(value)) return value.slice(0, 1000).map(function (item) { return safeValue(item, depth + 1); });
    if (typeof value !== 'object') return null;
    var output = {};
    Object.keys(value).slice(0, 1000).forEach(function (key) {
      if (FORBIDDEN_OBJECT_KEYS.has(key)) return;
      output[text(key, 100)] = safeValue(value[key], depth + 1);
    });
    return output;
  }

  function stamped(raw, replica) {
    return { updatedAt: number(raw && raw.updatedAt), replicaId: text(raw && raw.replicaId || replica, 128) || replica };
  }

  function settings(raw, replica) {
    var output = {};
    raw = raw && typeof raw === 'object' ? raw : {};
    Object.keys(raw).forEach(function (key) {
      if (!SETTING_KEYS.has(key)) return;
      var item = raw[key] && typeof raw[key] === 'object' && Object.hasOwn(raw[key], 'value') ? raw[key] : { value: raw[key] };
      output[key] = Object.assign({ value: safeValue(item.value) }, stamped(item, replica));
    });
    return output;
  }

  function visual(raw, replica) {
    if (!raw) return null;
    return Object.assign({ value: safeValue(Object.hasOwn(raw, 'value') ? raw.value : raw) }, stamped(raw, replica));
  }

  function userFx(raw, replica) {
    return (Array.isArray(raw) ? raw : []).slice(0, 500).map(function (item) {
      return Object.assign({
        id: text(item && item.id, 128),
        name: text(item && item.name, 200),
        snapshot: safeValue(item && item.snapshot || {}),
        deletedAt: number(item && item.deletedAt)
      }, stamped(item, replica));
    }).filter(function (item) { return !!item.id; });
  }

  function playlists(raw, replica) {
    return (Array.isArray(raw) ? raw : []).slice(0, 1000).map(function (item) {
      return Object.assign({
        id: text(item && item.id, 128),
        name: text(item && item.name, 500),
        trackFingerprints: (Array.isArray(item && item.trackFingerprints) ? item.trackFingerprints : []).slice(0, 50000).map(fingerprint),
        createdAt: number(item && item.createdAt),
        deletedAt: number(item && item.deletedAt)
      }, stamped(item, replica));
    }).filter(function (item) { return !!item.id; });
  }

  function library(raw, replica) {
    return (Array.isArray(raw) ? raw : []).slice(0, 50000).map(function (item) {
      var entry = Object.assign({
        fingerprint: fingerprint(item && item.fingerprint),
        duration: number(item && item.duration),
        size: number(item && item.size),
        lastModified: number(item && item.lastModified)
      }, stamped(item, replica));
      // Song details shown in the app (including names the person edited) and
      // the private Drive copy of the audio. File names and paths stay local.
      if (item && item.title != null) entry.title = text(item.title, 500);
      if (item && item.artist != null) entry.artist = text(item.artist, 500);
      if (item && item.album != null) entry.album = text(item.album, 500);
      if (item && item.sourceLabel != null) entry.sourceLabel = text(item.sourceLabel, 80);
      if (item && MIME.test(String(item.mimeType || ''))) entry.mimeType = text(item.mimeType, 100);
      if (item && EXT.test(String(item.ext || ''))) entry.ext = String(item.ext);
      if (item && DRIVE_FILE_ID.test(String(item.driveFileId || ''))) entry.driveFileId = String(item.driveFileId);
      return entry;
    });
  }

  function tombstones(raw, replica) {
    return (Array.isArray(raw) ? raw : []).slice(0, 50000).map(function (item) {
      var deletedAt = number(item && item.deletedAt);
      return {
        schemaVersion: 1,
        fingerprint: fingerprint(item && item.fingerprint),
        localFileId: text(item && item.localFileId, 256),
        deletedAt: deletedAt,
        updatedAt: Math.max(deletedAt, number(item && item.updatedAt)),
        replicaId: text(item && item.replicaId || replica, 128) || replica,
        reason: text(item && item.reason || 'user-delete', 40)
      };
    });
  }

  function playback(raw, replica) {
    if (!raw || !raw.fingerprint) return null;
    return Object.assign({ fingerprint: fingerprint(raw.fingerprint), currentTime: number(raw.currentTime) }, stamped(raw, replica));
  }

  function lyricOffsets(raw, replica) {
    return (Array.isArray(raw) ? raw : []).slice(0, 50000).map(function (item) {
      return Object.assign({ id: fingerprint(item && (item.id || item.fingerprint)), offset: Math.max(-30, Math.min(30, Number(item && item.offset) || 0)) }, stamped(item, replica));
    });
  }

  function listenRollups(raw, replica) {
    return (Array.isArray(raw) ? raw : []).slice(0, 50000).map(function (item) {
      return Object.assign({
        id: fingerprint(item && (item.id || item.fingerprint)),
        playCount: Math.floor(number(item && item.playCount)),
        seconds: number(item && item.seconds)
      }, stamped(item, replica));
    });
  }

  function byteLength(value) {
    return new TextEncoder().encode(JSON.stringify(value)).byteLength;
  }

  function exportSyncDocument(state, meta) {
    state = state && typeof state === 'object' ? state : {};
    meta = meta && typeof meta === 'object' ? meta : {};
    var replica = replicaId(meta.replicaId || state.replicaId);
    var document = {
      schemaVersion: 1,
      appVersion: '1.6.2',
      replicaId: replica,
      exportedAt: number(meta.exportedAt || state.exportedAt || Date.now()),
      settings: settings(state.settings, replica),
      visual: visual(state.visual, replica),
      userFx: userFx(state.userFx, replica),
      playlists: playlists(state.playlists, replica),
      library: library(state.library, replica),
      tombstones: tombstones(state.tombstones, replica),
      playback: playback(state.playback, replica),
      lyricOffsets: lyricOffsets(state.lyricOffsets, replica),
      listenRollups: listenRollups(state.listenRollups, replica)
    };
    if (byteLength(document) > MAX_DOCUMENT_BYTES) fail('GOOGLE_SYNC_DOCUMENT_TOO_LARGE');
    return document;
  }

  function validateSyncDocument(value) {
    if (!value || typeof value !== 'object') fail('GOOGLE_SYNC_DOCUMENT_INVALID');
    if (byteLength(value) > MAX_DOCUMENT_BYTES) fail('GOOGLE_SYNC_DOCUMENT_TOO_LARGE');
    if (value.schemaVersion !== 1) fail('GOOGLE_SYNC_SCHEMA_UNSUPPORTED');
    return exportSyncDocument(value, { replicaId: value.replicaId, exportedAt: value.exportedAt });
  }

  return Object.freeze({
    MAX_DOCUMENT_BYTES: MAX_DOCUMENT_BYTES,
    exportSyncDocument: exportSyncDocument,
    validateSyncDocument: validateSyncDocument
  });
});
