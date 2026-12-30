(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.MineRadioLocalLibraryCore = api;
  if (root && root.window && root.window !== root) root.window.MineRadioLocalLibraryCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var FINGERPRINT_PATTERN = /^fp1:[a-f0-9]{64}$/;

  function finiteInteger(value) {
    var number = Number(value);
    return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0;
  }

  function normalizeRelativePath(value) {
    return String(value == null ? '' : value)
      .replace(/\\/g, '/')
      .replace(/\/{2,}/g, '/')
      .replace(/^\.\//, '')
      .trim()
      .toLocaleLowerCase();
  }

  function fingerprintSeed(file, relativePath) {
    file = file || {};
    var path = normalizeRelativePath(relativePath || file.webkitRelativePath || file.name);
    return [path, finiteInteger(file.size), finiteInteger(file.lastModified)].join('|');
  }

  async function stableFingerprint(file, relativePath) {
    var subtle = typeof crypto !== 'undefined' && crypto.subtle;
    if (!subtle) throw new Error('LOCAL_FINGERPRINT_UNAVAILABLE');
    var bytes = new TextEncoder().encode(fingerprintSeed(file, relativePath));
    var digest = await subtle.digest('SHA-256', bytes);
    var hex = Array.from(new Uint8Array(digest)).map(function (value) {
      return value.toString(16).padStart(2, '0');
    }).join('');
    return 'fp1:' + hex;
  }

  function normalizeTombstone(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    var fingerprint = String(raw.fingerprint || '');
    if (!FINGERPRINT_PATTERN.test(fingerprint)) return null;
    var deletedAt = finiteInteger(raw.deletedAt);
    if (!deletedAt) return null;
    return {
      schemaVersion: 1,
      fingerprint: fingerprint,
      localFileId: String(raw.localFileId || '').replace(/^local:/, '').slice(0, 256),
      deletedAt: deletedAt,
      updatedAt: Math.max(deletedAt, finiteInteger(raw.updatedAt)),
      reason: String(raw.reason || 'user-delete').slice(0, 40),
    };
  }

  function isTombstoned(track, tombstone) {
    var normalized = normalizeTombstone(tombstone);
    return !!normalized && String(track && track.fingerprint || '') === normalized.fingerprint;
  }

  return Object.freeze({
    DB_VERSION: 5,
    FINGERPRINT_VERSION: 1,
    fingerprintSeed: fingerprintSeed,
    stableFingerprint: stableFingerprint,
    normalizeTombstone: normalizeTombstone,
    isTombstoned: isTombstoned,
  });
});
