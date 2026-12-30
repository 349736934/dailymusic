'use strict';

(function initializeMineRadioBrowserPlatform() {
  document.documentElement.dataset.mineradioEdition = 'local';
  window.__MINERADIO_LOCAL_EDITION__ = true;
  // The Chrome extension offers Google (backup of songs and settings) as its only account;
  // services it can't connect to aren't listed. The Mac app sets its own list.
  if (!Array.isArray(window.MineRadioAccountHiddenProviderIds)) {
    window.MineRadioAccountHiddenProviderIds = ['netease', 'qishui', 'qq', 'kugou', 'spotify', 'apple-music'];
  }

  function mineRadioT(key, fallback, params) {
    var api = window.MineRadioI18n;
    if (api && typeof api.t === 'function') {
      var translated = api.t(key, params);
      if (translated !== key) return translated;
    }
    var values = params || {};
    return String(fallback == null ? key : fallback).replace(/\{([^{}]+)\}/g, function (match, name) {
      return Object.prototype.hasOwnProperty.call(values, name) ? String(values[name]) : match;
    });
  }

  var DB_NAME = 'mineradio-local-library';
  var localLibraryCore = window.MineRadioLocalLibraryCore;
  if (!localLibraryCore) throw new Error('MineRadio local library core did not initialize');
  var DB_VERSION = localLibraryCore.DB_VERSION;
  var TRACK_STORE = 'tracks';
  var PLAYLIST_STORE = 'playlists';
  var CAPTION_STORE = 'captions';
  var LYRIC_STORE = 'lyrics';
  var TOMBSTONE_STORE = 'tombstones';
  var SYNC_META_STORE = 'syncMeta';
  var SYNC_BACKUP_STORE = 'syncBackups';
  var CAPTION_MODEL_VERSION = 'onnx-community/whisper-tiny@ff4177021cc41f7db950912b73ea4fdf7d01d8e7';
  var LOCAL_DATA_CONSENT_KEY = 'mineradio-local-data-consent-v1';
  var NO_VOCALS_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  var AUDIO_EXT = /\.(mp3|flac|wav|ogg|m4a|aac|opus|webm|mp4)$/i;
  var LRC_EXT = /\.lrc$/i;
  var objectUrls = new Map();
  var fileHandles = new WeakMap();
  var pendingSidecars = new Map();
  var usedSidecars = new Set();
  var cachedTrackRows = new Map();
  var captionListeners = new Set();
  var activeCaptionGenerations = new Map();
  var captionEngine = null;
  var localDataConsentPromise = null;
  var originalFetch = window.fetch.bind(window);

  function hasLocalDataConsent() {
    try { return localStorage.getItem(LOCAL_DATA_CONSENT_KEY) === 'accepted-1.2'; } catch (_) { return false; }
  }

  function ensureLocalDataConsent() {
    if (hasLocalDataConsent()) return Promise.resolve(true);
    if (localDataConsentPromise) return localDataConsentPromise;
    localDataConsentPromise = new Promise(function (resolve) {
      function renderConsent() {
        var overlay = document.createElement('div');
        overlay.className = 'mineradio-local-consent';
        overlay.setAttribute('data-mineradio-consent', 'dialog');
        overlay.setAttribute('role', 'presentation');

        var dialog = document.createElement('section');
        dialog.className = 'mineradio-local-consent-card';
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-modal', 'true');
        dialog.setAttribute('aria-labelledby', 'mineradio-local-consent-title');

        var eyebrow = document.createElement('p');
        eyebrow.className = 'mineradio-local-consent-eyebrow';
        eyebrow.setAttribute('data-i18n', 'privacy.eyebrow'); eyebrow.textContent = mineRadioT('privacy.eyebrow', '本地数据');
        var title = document.createElement('h2');
        title.id = 'mineradio-local-consent-title';
        title.setAttribute('data-i18n', 'privacy.title'); title.textContent = mineRadioT('privacy.title', '音乐默认只留在本机');
        var disclosure = document.createElement('p');
        disclosure.setAttribute('data-i18n', 'privacy.disclosure'); disclosure.textContent = mineRadioT('privacy.disclosure', 'Daily Music 只处理您主动选择的音乐。音频、元数据、封面、歌词和生成的字幕保存在此 Chrome 个人资料中。除非您开启可选功能，否则不会上传任何内容：Google 备份会把歌曲复制到您自己的 Google 云端硬盘，在线歌词会把歌名、歌手、专辑和时长发送到 lrclib.net，Apple Music 会把您的搜索和播放发送给 Apple。自动字幕可能不准确。');

        var actions = document.createElement('div');
        actions.className = 'mineradio-local-consent-actions';
        var privacy = document.createElement('a');
        privacy.href = '../privacy.html';
        privacy.target = '_blank';
        privacy.rel = 'noopener';
        privacy.setAttribute('data-i18n', 'privacy.policy'); privacy.textContent = mineRadioT('privacy.policy', '隐私政策');
        var cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.setAttribute('data-mineradio-consent', 'cancel');
        cancel.setAttribute('data-i18n', 'dialogs.cancel'); cancel.textContent = mineRadioT('dialogs.cancel', '取消');
        var accept = document.createElement('button');
        accept.type = 'button';
        accept.className = 'primary';
        accept.setAttribute('data-mineradio-consent', 'accept');
        accept.setAttribute('data-i18n', 'dialogs.continue'); accept.textContent = mineRadioT('dialogs.continue', '继续');

        function finish(accepted) {
          if (accepted) {
            try { localStorage.setItem(LOCAL_DATA_CONSENT_KEY, 'accepted-1.2'); } catch (_) {}
          }
          overlay.remove();
          localDataConsentPromise = null;
          resolve(accepted);
        }
        cancel.addEventListener('click', function () { finish(false); });
        accept.addEventListener('click', function () { finish(true); });
        actions.append(privacy, cancel, accept);
        dialog.append(eyebrow, title, disclosure, actions);
        overlay.appendChild(dialog);
        document.body.appendChild(overlay);
        accept.focus();
      }
      if (document.body) renderConsent();
      else document.addEventListener('DOMContentLoaded', renderConsent, { once: true });
    });
    return localDataConsentPromise;
  }

  function openDatabase() {
    return new Promise(function (resolve, reject) {
      var request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = function () {
        var db = request.result;
        if (!db.objectStoreNames.contains(TRACK_STORE)) {
          var tracks = db.createObjectStore(TRACK_STORE, { keyPath: 'id' });
          tracks.createIndex('importedAt', 'importedAt');
        }
        if (!db.objectStoreNames.contains(PLAYLIST_STORE)) {
          var playlists = db.createObjectStore(PLAYLIST_STORE, { keyPath: 'id' });
          playlists.createIndex('updatedAt', 'updatedAt');
        }
        if (!db.objectStoreNames.contains(CAPTION_STORE)) {
          var captions = db.createObjectStore(CAPTION_STORE, { keyPath: 'localFileId' });
          captions.createIndex('createdAt', 'createdAt');
        }
        if (!db.objectStoreNames.contains(LYRIC_STORE)) {
          var lyrics = db.createObjectStore(LYRIC_STORE, { keyPath: 'localFileId' });
          lyrics.createIndex('createdAt', 'createdAt');
        }
        if (!db.objectStoreNames.contains(TOMBSTONE_STORE)) {
          var tombstones = db.createObjectStore(TOMBSTONE_STORE, { keyPath: 'fingerprint' });
          tombstones.createIndex('deletedAt', 'deletedAt');
        }
        if (!db.objectStoreNames.contains(SYNC_META_STORE)) {
          db.createObjectStore(SYNC_META_STORE, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(SYNC_BACKUP_STORE)) {
          var backups = db.createObjectStore(SYNC_BACKUP_STORE, { keyPath: 'backupId' });
          backups.createIndex('createdAt', 'createdAt');
        }
      };
      request.onsuccess = function () { resolve(request.result); };
      request.onerror = function () { reject(request.error || new Error('LOCAL_DATABASE_OPEN_FAILED')); };
    });
  }

  async function withStore(storeName, mode, operation) {
    var db = await openDatabase();
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(storeName, mode);
      var store = tx.objectStore(storeName);
      var value;
      try { value = operation(store, tx); } catch (error) { reject(error); return; }
      tx.oncomplete = function () { resolve(value); };
      tx.onerror = function () { reject(tx.error || new Error('LOCAL_DATABASE_WRITE_FAILED')); };
      tx.onabort = function () { reject(tx.error || new Error('LOCAL_DATABASE_WRITE_ABORTED')); };
    });
  }

  async function getAll(storeName) {
    var db = await openDatabase();
    return new Promise(function (resolve, reject) {
      var request = db.transaction(storeName, 'readonly').objectStore(storeName).getAll();
      request.onsuccess = function () { resolve(request.result || []); };
      request.onerror = function () { reject(request.error || new Error('LOCAL_DATABASE_READ_FAILED')); };
    });
  }

  async function getOne(storeName, id) {
    var db = await openDatabase();
    return new Promise(function (resolve, reject) {
      var request = db.transaction(storeName, 'readonly').objectStore(storeName).get(id);
      request.onsuccess = function () { resolve(request.result || null); };
      request.onerror = function () { reject(request.error || new Error('LOCAL_DATABASE_READ_FAILED')); };
    });
  }

  function putOne(storeName, value) {
    return withStore(storeName, 'readwrite', function (store) { store.put(value); });
  }

  function deleteOne(storeName, id) {
    return withStore(storeName, 'readwrite', function (store) { store.delete(id); });
  }

  function cleanText(value, fallback, max) {
    var text = String(value == null ? '' : value).replace(/\0/g, '').trim();
    return (text || String(fallback || '')).slice(0, max || 1000);
  }

  // Tags whose encoding was mislabelled (lyrics/text-decode.js).
  function readableTag(value) {
    return window.MineRadioTextDecode ? window.MineRadioTextDecode.repair(value) : String(value == null ? '' : value);
  }

  function stripExtension(name) {
    return String(name || '').replace(/\.[^.]+$/, '');
  }

  function filenameFallback(file) {
    var base = stripExtension(file && file.name || mineRadioT('library.localTrack', '本地歌曲')).trim();
    // "01. Artist - Title" and "01 - Artist - Title" start with a track number.
    base = base.replace(/^\d{1,3}\s*(?:[.)、_]\s*|-\s+)(?=\S.*\s-\s)/, '');
    var match = /^(.+?)\s+-\s+(.+)$/.exec(base);
    return match ? { artist: match[1].trim(), title: match[2].trim() } : { artist: mineRadioT('library.localFile', '本地文件'), title: base || mineRadioT('library.localTrack', '本地歌曲') };
  }

  async function digestId(file, relativePath) {
    var seed = [relativePath || file.name, file.size || 0, file.lastModified || 0].join('|');
    var bytes = new TextEncoder().encode(seed);
    var hash = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hash)).slice(0, 12).map(function (v) { return v.toString(16).padStart(2, '0'); }).join('');
  }

  async function ensureTrackFingerprint(record) {
    if (!record) return '';
    if (/^fp1:[a-f0-9]{64}$/.test(String(record.fingerprint || ''))) return record.fingerprint;
    record.fingerprint = await localLibraryCore.stableFingerprint(record, record.relativePath || record.name);
    record.fingerprintVersion = localLibraryCore.FINGERPRINT_VERSION;
    return record.fingerprint;
  }

  function makeObjectUrl(key, blob) {
    var previous = objectUrls.get(key);
    // Library, queue, and playlist hydration may request the same record at
    // once. Keep a stable URL for the lifetime of this tab so a later read
    // cannot invalidate an Audio element that already uses it.
    if (previous) return previous;
    var url = URL.createObjectURL(blob);
    objectUrls.set(key, url);
    return url;
  }

  function decodeLyrics(common) {
    var items = Array.isArray(common && common.lyrics) ? common.lyrics : [];
    var plain = '';
    for (var i = 0; i < items.length; i++) {
      var item = typeof items[i] === 'string' ? { text: items[i] } : items[i] || {};
      // Times counted in MPEG frames (format 1) would be wrong by a factor, so they are not used.
      if (Array.isArray(item.syncText) && item.syncText.length && item.timeStampFormat !== 1) {
        var synchronized = item.syncText.map(function (line) {
          var totalMs = Math.max(0, Math.round(Number(line && line.timestamp) || 0));
          var min = Math.floor(totalMs / 60000);
          var sec = Math.floor((totalMs % 60000) / 1000);
          var ms = totalMs % 1000;
          return '[' + String(min).padStart(2, '0') + ':' + String(sec).padStart(2, '0') + '.' + String(ms).padStart(3, '0') + ']' + cleanText(readableTag(line && line.text), '', 4000).replace(/\s*[\r\n]+\s*/g, ' ');
        }).join('\n');
        if (/\][^\[\s]/.test(synchronized)) return synchronized.slice(0, 524288);
      }
      // A file can hold plain and timed lyrics side by side: the timed ones win.
      var text = cleanText(readableTag(item.text), '', 524288);
      if (/\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/.test(text)) return text;
      if (!plain) plain = text;
    }
    return plain;
  }

  async function parseTrack(file, relativePath, handle) {
    var fallback = filenameFallback(file);
    var id = await digestId(file, relativePath);
    var previous = await getOne(TRACK_STORE, id);
    var common = {};
    var format = {};
    var metadataWarning = '';
    try {
      if (window.MineradioMetadata && typeof window.MineradioMetadata.parseBlob === 'function') {
        var metadata = await window.MineradioMetadata.parseBlob(file, { duration: true, skipCovers: false });
        common = Object.assign({}, metadata && metadata.common);
        ['title', 'artist', 'album', 'albumartist'].forEach(function (name) { if (typeof common[name] === 'string') common[name] = readableTag(common[name]); });
        if (Array.isArray(common.artists)) common.artists = common.artists.map(readableTag);
        format = metadata && metadata.format || {};
      }
    } catch (error) {
      metadataWarning = cleanText(error && error.message, 'Metadata unavailable', 300);
    }
    var pictures = Array.isArray(common.picture) ? common.picture : [];
    var firstPicture = pictures[0];
    var coverBlob = previous && previous.coverBlob || null;
    if (firstPicture && firstPicture.data && firstPicture.data.byteLength <= 6 * 1024 * 1024) {
      coverBlob = new Blob([firstPicture.data], { type: cleanText(firstPicture.format, 'image/jpeg', 100) });
    }
    var sidecar = takeSidecar(relativePath || file.webkitRelativePath || file.name);
    var lyric = '';
    var lyricSource = '';
    if (sidecar) {
      try {
        lyric = await readLyricFile(sidecar);
        if (lyric) lyricSource = 'sidecar';
      } catch (_) {}
    }
    if (!lyric) {
      lyric = decodeLyrics(common);
      if (lyric) lyricSource = 'embedded';
    }
    if (!lyric && previous) {
      lyric = previous.lyric || '';
      lyricSource = previous.lyricSource || '';
    }
    var artists = Array.isArray(common.artists) ? common.artists.filter(Boolean).join(' / ') : '';
    var relativeDirectory = String(relativePath || '').split(/[\\/]/).slice(0, -1).join(' / ');
    var fingerprint = await localLibraryCore.stableFingerprint(file, relativePath || file.webkitRelativePath || file.name);
    var userEdits = previous && previous.userEdits && typeof previous.userEdits === 'object' ? previous.userEdits : null;
    return applyUserEdits({
      id: id,
      name: cleanText(common.title, fallback.title),
      title: cleanText(common.title, fallback.title),
      artist: cleanText(common.artist || artists, fallback.artist),
      album: cleanText(common.album, relativeDirectory),
      albumArtist: cleanText(common.albumartist, ''),
      trackNumber: Number(common.track && common.track.no) || 0,
      discNumber: Number(common.disk && common.disk.no) || 0,
      year: Number(common.year) || 0,
      genre: Array.isArray(common.genre) ? common.genre.slice(0, 12).map(String) : [],
      duration: Math.max(0, Number(format.duration) || Number(previous && previous.duration) || 0),
      size: Math.max(0, Number(file.size) || 0),
      lastModified: Math.max(0, Number(file.lastModified) || 0),
      fingerprint: fingerprint,
      fingerprintVersion: localLibraryCore.FINGERPRINT_VERSION,
      relativePath: cleanText(relativePath || file.webkitRelativePath || file.name, file.name, 2000),
      handle: handle || previous && previous.handle || null,
      blob: handle ? null : file,
      coverBlob: coverBlob,
      lyric: lyric,
      lyricSource: lyricSource,
      importedAt: previous && previous.importedAt || Date.now(),
      updatedAt: Date.now(),
      metadataWarning: metadataWarning
    }, userEdits);
  }

  // Names the user typed in the song-info editor win over file tags, including
  // when the same file is imported again.
  var USER_EDIT_FIELDS = ['name', 'artist', 'album', 'sourceLabel'];
  function applyUserEdits(record, edits) {
    if (!record || !edits) return record;
    record.userEdits = {};
    USER_EDIT_FIELDS.forEach(function (field) {
      if (!Object.prototype.hasOwnProperty.call(edits, field)) return;
      var value = cleanText(edits[field], '', field === 'sourceLabel' ? 80 : 500);
      record.userEdits[field] = value;
      if (field === 'name') {
        if (value) { record.name = value; record.title = value; }
      } else {
        record[field] = value;
      }
    });
    return record;
  }

  async function updateTrackMetadata(id, changes) {
    var key = String(id && (id.localFileId || id.localKey || id.id) || id || '').replace(/^local:/, '');
    if (!key) throw new Error('LOCAL_TRACK_ID_REQUIRED');
    var record = await getOne(TRACK_STORE, key);
    if (!record) throw new Error('LOCAL_TRACK_MISSING');
    var edits = Object.assign({}, record.userEdits || {});
    USER_EDIT_FIELDS.forEach(function (field) {
      if (changes && Object.prototype.hasOwnProperty.call(changes, field)) edits[field] = changes[field];
    });
    if (Object.prototype.hasOwnProperty.call(edits, 'name') && !cleanText(edits.name, '', 500)) throw new Error('LOCAL_TRACK_NAME_REQUIRED');
    applyUserEdits(record, edits);
    record.updatedAt = Date.now();
    await putOne(TRACK_STORE, record);
    notifyLibraryChanged('edit');
    return serializeTrack(record, false);
  }

  // Lets Google sync back up promptly after the library changes.
  function notifyLibraryChanged(reason) {
    try { window.dispatchEvent(new CustomEvent('mineradio:local-library-changed', { detail: { reason: reason } })); } catch (_) {}
  }

  async function resolveTrackFile(record, requestPermission) {
    if (record && record.handle && typeof record.handle.getFile === 'function') {
      try {
        if (typeof record.handle.queryPermission === 'function') {
          var state = await record.handle.queryPermission({ mode: 'read' });
          if (state !== 'granted' && requestPermission && typeof record.handle.requestPermission === 'function') {
            state = await record.handle.requestPermission({ mode: 'read' });
          }
          if (state !== 'granted') return null;
        }
        return await record.handle.getFile();
      } catch (_) { return null; }
    }
    return record && record.blob instanceof Blob ? record.blob : null;
  }

  async function serializeTrack(record, requestPermission) {
    var file = await resolveTrackFile(record, requestPermission);
    var localUrl = file ? makeObjectUrl('audio:' + record.id, file) : '';
    var cover = record.coverBlob instanceof Blob ? makeObjectUrl('cover:' + record.id, record.coverBlob) : '';
    var song = {
      type: 'local', source: 'local', provider: 'local',
      id: 'local:' + record.id,
      localFileId: record.id,
      localKey: record.id,
      localUrl: localUrl,
      localPath: record.relativePath || record.name,
      fingerprint: record.fingerprint || '',
      localMissing: !localUrl,
      name: record.name,
      title: record.name,
      artist: record.artist || mineRadioT('library.localFile', '本地文件'),
      album: record.album || '',
      sourceLabel: record.sourceLabel || '',
      albumArtist: record.albumArtist || '',
      trackNumber: record.trackNumber || 0,
      discNumber: record.discNumber || 0,
      year: record.year || 0,
      genre: record.genre || [],
      duration: Math.max(0, Number(record.duration) || 0),
      cover: cover,
      hasLyric: !!record.lyric,
      lyricSource: record.lyricSource || '',
      dateAdded: record.importedAt || 0
    };
    cachedTrackRows.set(record.id, song);
    return song;
  }

  async function listTracks(requestPermission) {
    var records = await getAll(TRACK_STORE);
    var tombstoneRows = await getAll(TOMBSTONE_STORE);
    var deletedFingerprints = new Set(tombstoneRows.map(function (row) { return String(row && row.fingerprint || ''); }));
    records.sort(function (a, b) { return Number(a.importedAt || 0) - Number(b.importedAt || 0); });
    var tracks = [];
    for (var i = 0; i < records.length; i++) {
      var hadFingerprint = !!records[i].fingerprint;
      var fingerprint = await ensureTrackFingerprint(records[i]);
      if (!hadFingerprint) await putOne(TRACK_STORE, records[i]);
      if (deletedFingerprints.has(fingerprint)) continue;
      tracks.push(await serializeTrack(records[i], requestPermission));
    }
    return { ok: true, version: 2, count: tracks.length, tracks: tracks, missingCount: tracks.filter(function (track) { return track.localMissing; }).length };
  }

  async function getTrack(id, requestPermission) {
    var key = String(id && (id.localFileId || id.localKey || id.id) || id || '').replace(/^local:/, '');
    var record = await getOne(TRACK_STORE, key);
    return record ? serializeTrack(record, !!requestPermission) : null;
  }

  async function importFiles(files) {
    if (!await ensureLocalDataConsent()) return { ok: false, count: 0, tracks: [], error: 'LOCAL_DATA_CONSENT_REQUIRED' };
    var selected = Array.from(files || []).filter(function (file) { return file && AUDIO_EXT.test(file.name || ''); });
    if (!selected.length) return { ok: false, count: 0, tracks: [], error: 'NO_SUPPORTED_LOCAL_AUDIO' };
    var failures = [];
    var warnings = [];
    var importedRows = [];
    for (var i = 0; i < selected.length; i++) {
      var file = selected[i];
      try {
        var row = await parseTrack(file, file.webkitRelativePath || file.name, fileHandles.get(file));
        await deleteOne(TOMBSTONE_STORE, row.fingerprint);
        var existingRows = await getAll(TRACK_STORE);
        for (var existingIndex = 0; existingIndex < existingRows.length; existingIndex++) {
          var existingRow = existingRows[existingIndex];
          if (existingRow.id !== row.id && await ensureTrackFingerprint(existingRow) === row.fingerprint) {
            await deleteOne(TRACK_STORE, existingRow.id);
          }
        }
        await putOne(TRACK_STORE, row);
        importedRows.push(row);
        if (row.metadataWarning) warnings.push({ name: file.name, error: row.metadataWarning });
      } catch (error) {
        failures.push({ name: file.name, error: cleanText(error && error.message, 'LOCAL_IMPORT_FAILED', 300) });
      }
    }
    var attachedLyrics = await attachWaitingLyrics();
    var snapshot = await listTracks(false);
    var importedTracks = [];
    for (var importedIndex = 0; importedIndex < importedRows.length; importedIndex++) {
      importedTracks.push(await serializeTrack(importedRows[importedIndex], false));
    }
    if (importedRows.length) notifyLibraryChanged('import');
    return Object.assign({}, snapshot, {
      attachedLyrics: attachedLyrics,
      importedTrackIds: importedRows.map(function (row) { return row.id; }),
      importedFingerprints: importedRows.map(function (row) { return row.fingerprint; }),
      importedTracks: importedTracks,
      failures: failures,
      metadataWarnings: warnings
    });
  }

  async function walkDirectory(directoryHandle, prefix, output) {
    for await (var entry of directoryHandle.values()) {
      var relative = prefix ? prefix + '/' + entry.name : entry.name;
      if (entry.kind === 'directory') await walkDirectory(entry, relative, output);
      else if (entry.kind === 'file' && (AUDIO_EXT.test(entry.name) || LRC_EXT.test(entry.name))) {
        var file = await entry.getFile();
        try { Object.defineProperty(file, 'webkitRelativePath', { value: relative, configurable: true }); } catch (_) {}
        fileHandles.set(file, entry);
        output.push(file);
      }
    }
  }

  // Lyrics files wait here, by path, until their songs are read.
  function registerSidecars(files) {
    Array.from(files || []).forEach(function (file) {
      if (file && LRC_EXT.test(file.name || '')) pendingSidecars.set(stem(file.webkitRelativePath || file.name), file);
    });
  }
  function stem(path) { return stripExtension(path).toLowerCase().replace(/\\/g, '/').normalize('NFC'); }
  function baseStem(path) { return stem(path).split('/').pop(); }
  function takeSidecar(path) {
    var key = stem(path);
    if (!pendingSidecars.has(key)) {
      // Not in the same folder (a separate Lyrics folder, say): the same file name will do.
      key = Array.from(pendingSidecars.keys()).find(function (other) { return baseStem(other) === baseStem(path); });
    }
    var file = key === undefined ? null : pendingSidecars.get(key) || null;
    if (file) usedSidecars.add(file);
    return file;
  }
  async function readLyricFile(file) {
    var data = await file.arrayBuffer();
    var text = window.MineRadioTextDecode ? window.MineRadioTextDecode.decodeBytes(data) : new TextDecoder().decode(data);
    return cleanText(text, '', 524288);
  }
  // Lyrics files chosen without their songs belong to songs already in the library.
  async function attachWaitingLyrics() {
    var waiting = Array.from(pendingSidecars.entries()).filter(function (entry) { return !usedSidecars.has(entry[1]); });
    pendingSidecars.clear(); usedSidecars.clear();
    if (!waiting.length) return [];
    var rows = await getAll(TRACK_STORE), attached = [];
    function squash(text) { return String(text || '').toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ''); }
    for (var i = 0; i < waiting.length; i++) {
      var path = waiting[i][0], name = squash(baseStem(path)), lyric = '';
      var matches = rows.filter(function (row) { return stem(row.relativePath) === path; });
      if (!matches.length) matches = rows.filter(function (row) { return baseStem(row.relativePath || '') === baseStem(path); });
      if (!matches.length && name) matches = rows.filter(function (row) { return [squash(row.artist + row.name), squash(row.name + row.artist)].indexOf(name) >= 0; });
      if (!matches.length && name) { matches = rows.filter(function (row) { return squash(row.name) === name; }); if (matches.length > 1) matches = []; }
      if (!matches.length) continue;
      try { lyric = await readLyricFile(waiting[i][1]); } catch (_) {}
      if (!lyric) continue;
      for (var m = 0; m < matches.length; m++) {
        var record = await getOne(TRACK_STORE, matches[m].id);
        if (!record) continue;
        record.lyric = lyric; record.lyricSource = 'sidecar'; record.updatedAt = Date.now();
        await putOne(TRACK_STORE, record);
        attached.push({ localFileId: record.id, lyric: lyric, lyricSource: 'sidecar' });
      }
    }
    if (attached.length) notifyLibraryChanged('lyrics');
    return attached;
  }

  async function chooseLocalMusic(kind) {
    if (!await ensureLocalDataConsent()) return null;
    var allFiles = [];
    if (kind === 'folder' && typeof window.showDirectoryPicker === 'function') {
      var directory = await window.showDirectoryPicker({ mode: 'read', id: 'mineradio-music-folder' });
      await walkDirectory(directory, '', allFiles);
    } else if (typeof window.showOpenFilePicker === 'function') {
      var handles = await window.showOpenFilePicker({
        multiple: true,
        id: 'mineradio-music-files',
        types: [{
          description: 'Music and LRC lyrics',
          accept: {
            'audio/*': ['.mp3', '.flac', '.wav', '.ogg', '.m4a', '.aac', '.opus', '.webm', '.mp4'],
            'text/plain': ['.lrc']
          }
        }]
      });
      for (var i = 0; i < handles.length; i++) {
        var file = await handles[i].getFile();
        fileHandles.set(file, handles[i]);
        allFiles.push(file);
      }
    } else {
      return null;
    }
    return allFiles.filter(function (file) { return AUDIO_EXT.test(file.name || '') || LRC_EXT.test(file.name || ''); });
  }

  async function reconnectLibrary() {
    var rows = await getAll(TRACK_STORE);
    var granted = 0;
    for (var i = 0; i < rows.length; i++) {
      if (await resolveTrackFile(rows[i], true)) granted += 1;
    }
    return Object.assign(await listTracks(false), { granted: granted });
  }

  async function deleteTrack(id) {
    var key = String(id && (id.localFileId || id.localKey || id.id) || id || '').replace(/^local:/, '');
    var record = await getOne(TRACK_STORE, key);
    if (!record) return { ok: false, error: 'LOCAL_TRACK_MISSING' };
    var fingerprint = await ensureTrackFingerprint(record);
    var deletedAt = Date.now();
    var tombstone = localLibraryCore.normalizeTombstone({
      fingerprint: fingerprint,
      localFileId: key,
      deletedAt: deletedAt,
      updatedAt: deletedAt,
      reason: 'user-delete'
    });
    var db = await openDatabase();
    await new Promise(function (resolve, reject) {
      var tx = db.transaction([TRACK_STORE, PLAYLIST_STORE, CAPTION_STORE, LYRIC_STORE, TOMBSTONE_STORE], 'readwrite');
      var tracks = tx.objectStore(TRACK_STORE);
      var playlists = tx.objectStore(PLAYLIST_STORE);
      tracks.delete(key);
      tx.objectStore(CAPTION_STORE).delete(key);
      tx.objectStore(LYRIC_STORE).delete(key);
      tx.objectStore(TOMBSTONE_STORE).put(tombstone);
      var playlistRequest = playlists.getAll();
      playlistRequest.onsuccess = function () {
        (playlistRequest.result || []).forEach(function (playlist) {
          var before = Array.isArray(playlist.trackIds) ? playlist.trackIds : [];
          var after = before.filter(function (trackId) { return String(trackId).replace(/^local:/, '') !== key; });
          if (after.length === before.length) return;
          playlist.trackIds = after;
          playlist.updatedAt = deletedAt;
          playlists.put(playlist);
        });
      };
      tx.oncomplete = resolve;
      tx.onerror = function () { reject(tx.error || new Error('LOCAL_TRACK_DELETE_FAILED')); };
      tx.onabort = function () { reject(tx.error || new Error('LOCAL_TRACK_DELETE_ABORTED')); };
    });
    ['audio:' + key, 'cover:' + key].forEach(function (urlKey) {
      var url = objectUrls.get(urlKey);
      if (url) URL.revokeObjectURL(url);
      objectUrls.delete(urlKey);
    });
    cachedTrackRows.delete(key);
    notifyLibraryChanged('delete');
    return { ok: true, deletedId: key, fingerprint: fingerprint, deletedAt: deletedAt };
  }

  var SYNC_SETTING_STORAGE_KEYS = Object.freeze({
    language: 'mineradio-language-v1',
    volume: 'apex-player-volume',
    diyMode: 'mineradio-diy-player-mode-v1',
    controlsAutoHide: 'mineradio-controls-auto-hide-v1',
    playlistPanelPinned: 'mineradio-playlist-panel-pinned-v1',
    playlistPanelTab: 'mineradio-playlist-panel-tab-v1',
    userCapsuleAutoHide: 'mineradio-user-capsule-auto-hide-v1',
    fxFabAutoHide: 'mineradio-fx-fab-auto-hide-v1',
    freeCamera: 'mineradio-free-camera-v1',
    hotkeys: 'mineradio-hotkey-settings-v1',
    startupAutoplay: 'mineradio-startup-autoplay-v1',
    startupFastSkip: 'mineradio-startup-fast-skip-v1',
    startupResumeMode: 'mineradio-startup-resume-mode-v1',
    audioFade: 'mineradio-audio-fade-v1',
    cuefieldAutoMix: 'mineradio-cuefield-automix-v1',
    localBeatPrefs: 'mineradio-local-beatmap-prefs-v1',
    listenRollup: 'mineradio-listen-rollup-v2',
    customLyricPrefs: 'mineradio-custom-lyric-prefs-v1',
    lyricLayout: 'mineradio-lyric-layout-v1',
    playbackQuality: 'mineradio-playback-quality-v1',
    mainSearchProvider: 'mineradio-main-search-provider-v1',
    accountProviderOrder: 'mineradio-account-order-v1',
    visualGuideSeen: 'mineradio-visual-guide-seen-v2',
    uploadTipSeen: 'mineradio-upload-tip-seen'
  });

  // Cheap check used every few seconds to notice any synced setting changing.
  function syncSettingsSignature() {
    var keys = Object.keys(SYNC_SETTING_STORAGE_KEYS).map(function (name) { return SYNC_SETTING_STORAGE_KEYS[name]; })
      .concat(['mineradio-current-fx-autosave-v1', 'mineradio-user-fx-archives-v1']);
    try { return JSON.stringify(keys.map(function (key) { return localStorage.getItem(key); })); } catch (_) { return ''; }
  }

  function parseStoredValue(key) {
    var value;
    try { value = localStorage.getItem(key); } catch (_) { return null; }
    if (value == null) return null;
    try { return JSON.parse(value); } catch (_) { return value; }
  }

  function writeStoredValue(key, value) {
    if (value == null) localStorage.removeItem(key);
    else if (typeof value === 'string') localStorage.setItem(key, value);
    else localStorage.setItem(key, JSON.stringify(value));
  }

  async function getSyncReplicaId() {
    var row = await getOne(SYNC_META_STORE, 'replicaId');
    if (row && /^[A-Za-z0-9._-]{1,128}$/.test(String(row.value || ''))) return row.value;
    var value = crypto.randomUUID ? crypto.randomUUID() : 'replica-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
    await putOne(SYNC_META_STORE, { key: 'replicaId', value: value, updatedAt: Date.now() });
    return value;
  }

  async function settingHash(value) {
    var digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)));
    return Array.from(new Uint8Array(digest)).map(function (byte) { return byte.toString(16).padStart(2, '0'); }).join('');
  }

  // After taking a setting from the account, remember it with the account's
  // timestamp so it isn't mistaken for a new change made on this computer.
  async function recordAppliedSetting(logicalKey, storageKey, updatedAt) {
    var hash = await settingHash(parseStoredValue(storageKey));
    await putOne(SYNC_META_STORE, { key: 'setting:' + logicalKey, hash: hash, updatedAt: Number(updatedAt) || 0 });
  }

  async function stampedSyncSetting(logicalKey, storageKey, replicaId) {
    var value = parseStoredValue(storageKey);
    var hash = await settingHash(value);
    var metaKey = 'setting:' + logicalKey;
    var meta = await getOne(SYNC_META_STORE, metaKey);
    if (!meta || meta.hash !== hash) {
      // The first time a setting is seen on this computer we can't tell when it
      // was set, so it counts as oldest: joining an account takes the account's
      // settings instead of overwriting them with this computer's defaults.
      meta = { key: metaKey, hash: hash, updatedAt: meta ? Date.now() : 0 };
      await putOne(SYNC_META_STORE, meta);
    }
    return { value: value, updatedAt: meta.updatedAt, replicaId: replicaId };
  }

  // Playlists and saved visuals the person deleted. Without this record the account's copy would
  // bring them back on the next sync.
  async function readDeletions(key) {
    var row = await getOne(SYNC_META_STORE, key);
    return row && row.value && typeof row.value === 'object' ? Object.assign({}, row.value) : {};
  }

  function writeDeletions(key, value) {
    return putOne(SYNC_META_STORE, { key: key, value: value, updatedAt: Date.now() });
  }

  async function deletePlaylist(id) {
    var key = String(id || '').replace(/^local:/, '');
    var row = await getOne(PLAYLIST_STORE, key);
    if (row) {
      var deleted = await readDeletions('deletedPlaylists');
      deleted[key] = Math.max(Date.now(), Number(row.updatedAt || 0) + 1);
      await writeDeletions('deletedPlaylists', deleted);
    }
    return deleteOne(PLAYLIST_STORE, key);
  }

  // Saved visuals live in localStorage, so a deletion shows as one we synced that is now missing.
  async function deletedUserFx(present) {
    var deleted = await readDeletions('deletedUserFx');
    var ids = new Set(present.map(function (item) { return item.id; }));
    var known = await getOne(SYNC_META_STORE, 'syncedUserFx');
    var changed = false;
    (known && Array.isArray(known.value) ? known.value : []).forEach(function (id) {
      if (!ids.has(id) && !deleted[id]) { deleted[id] = Date.now(); changed = true; }
    });
    Object.keys(deleted).forEach(function (id) { if (ids.has(id)) { delete deleted[id]; changed = true; } });
    if (changed) await writeDeletions('deletedUserFx', deleted);
    return deleted;
  }

  // The playlist's songs in order: those on this computer, and those it knows only from the account
  // because their audio has not been downloaded yet.
  function playlistFingerprints(playlist, trackById) {
    var local = (playlist.trackIds || []).map(function (id) { return trackById.get(String(id).replace(/^local:/, '')); }).filter(Boolean).map(function (track) { return track.fingerprint; });
    var saved = Array.isArray(playlist.syncFingerprints) ? playlist.syncFingerprints : null;
    if (!saved) return local;
    var here = new Set(Array.from(trackById.values()).map(function (track) { return track.fingerprint; }));
    var waiting = saved.filter(function (fingerprint) { return !here.has(fingerprint); });
    if (!waiting.length) return local;
    // Not changed here since the last sync: exactly what the account has, minus songs removed here.
    if (Number(playlist.syncUpdatedAt) === Number(playlist.updatedAt)) {
      var kept = new Set(local);
      return saved.filter(function (fingerprint) { return kept.has(fingerprint) || !here.has(fingerprint); });
    }
    return local.concat(waiting.filter(function (fingerprint) { return local.indexOf(fingerprint) < 0; }));
  }

  // A restored song takes its place in the playlists that were waiting for it.
  async function placeRestoredTrack(fingerprint) {
    var rows = (await getAll(PLAYLIST_STORE)).filter(function (row) { return Array.isArray(row.syncFingerprints) && row.syncFingerprints.indexOf(fingerprint) >= 0; });
    if (!rows.length) return;
    var records = await getAll(TRACK_STORE);
    var idByFingerprint = new Map(records.map(function (record) { return [record.fingerprint, record.id]; }));
    var trackById = new Map(records.map(function (record) { return [record.id, record]; }));
    for (var index = 0; index < rows.length; index++) {
      var row = rows[index];
      var restored = idByFingerprint.get(fingerprint);
      if (!restored || row.trackIds.indexOf(restored) >= 0) continue;
      if (Number(row.syncUpdatedAt) === Number(row.updatedAt)) {
        var had = new Set(row.trackIds.map(function (id) { return (trackById.get(id) || {}).fingerprint; }).concat([fingerprint]));
        row.trackIds = row.syncFingerprints.filter(function (item) { return had.has(item); }).map(function (item) { return idByFingerprint.get(item); }).filter(Boolean);
      } else row.trackIds.push(restored);
      await putOne(PLAYLIST_STORE, row);
    }
  }

  async function exportSyncState() {
    var schema = window.MineRadioGoogleSyncSchema;
    if (!schema) throw new Error('GOOGLE_SYNC_SCHEMA_UNAVAILABLE');
    var replicaId = await getSyncReplicaId();
    var records = await getAll(TRACK_STORE);
    var trackById = new Map();
    for (var index = 0; index < records.length; index++) {
      await ensureTrackFingerprint(records[index]);
      trackById.set(records[index].id, records[index]);
    }
    var settings = {};
    var settingNames = Object.keys(SYNC_SETTING_STORAGE_KEYS);
    for (var settingIndex = 0; settingIndex < settingNames.length; settingIndex++) {
      var logicalKey = settingNames[settingIndex];
      settings[logicalKey] = await stampedSyncSetting(logicalKey, SYNC_SETTING_STORAGE_KEYS[logicalKey], replicaId);
    }
    var visual = await stampedSyncSetting('visual', 'mineradio-current-fx-autosave-v1', replicaId);
    var userFxRaw = parseStoredValue('mineradio-user-fx-archives-v1');
    var userFx = (Array.isArray(userFxRaw) ? userFxRaw : []).map(function (slot, slotIndex) {
      var createdAt = Number(slot && slot.createdAt || slot && slot.savedAt) || Date.now();
      return {
        id: String(slot && slot.id || ('ufa-' + createdAt.toString(36) + '-' + slotIndex)),
        name: String(slot && slot.name || ''),
        snapshot: slot && slot.snapshot || {},
        updatedAt: Number(slot && slot.savedAt || slot && slot.updatedAt || createdAt),
        replicaId: replicaId
      };
    });
    var removedFx = await deletedUserFx(userFx);
    if (Array.isArray(userFxRaw)) Object.keys(removedFx).forEach(function (id) {
      userFx.push({ id: id, name: '', snapshot: {}, deletedAt: removedFx[id], updatedAt: removedFx[id], replicaId: replicaId });
    });
    var playlistRows = await getAll(PLAYLIST_STORE);
    var playlists = playlistRows.map(function (playlist) {
      return {
        id: playlist.id,
        name: playlist.name,
        trackFingerprints: playlistFingerprints(playlist, trackById),
        createdAt: playlist.createdAt,
        updatedAt: playlist.updatedAt,
        replicaId: replicaId
      };
    });
    var removedPlaylists = await readDeletions('deletedPlaylists');
    var playlistIds = new Set(playlists.map(function (playlist) { return playlist.id; }));
    Object.keys(removedPlaylists).forEach(function (id) {
      if (!playlistIds.has(id)) playlists.push({ id: id, name: '', trackFingerprints: [], deletedAt: removedPlaylists[id], updatedAt: removedPlaylists[id], replicaId: replicaId });
    });
    var cloudLibraryRow = await getOne(SYNC_META_STORE, 'cloudLibrary');
    var driveAudio = await getDriveAudioMap();
    var localLibrary = records.map(function (record) {
      var ext = audioExtension(record);
      return {
        fingerprint: record.fingerprint,
        duration: record.duration,
        size: record.size,
        lastModified: record.lastModified,
        updatedAt: record.updatedAt || record.importedAt,
        replicaId: replicaId,
        title: record.name || record.title || '',
        artist: record.artist || '',
        album: record.album || '',
        sourceLabel: record.sourceLabel || '',
        mimeType: audioMimeType(record, ext),
        ext: ext,
        driveFileId: driveAudio[record.fingerprint] || ''
      };
    });
    var known = new Set(localLibrary.map(function (track) { return track.fingerprint; }));
    (cloudLibraryRow && Array.isArray(cloudLibraryRow.value) ? cloudLibraryRow.value : []).forEach(function (track) {
      if (track && !known.has(track.fingerprint)) localLibrary.push(track);
    });
    var playbackRaw = parseStoredValue('mineradio-last-playback-v1');
    var playbackId = String(playbackRaw && playbackRaw.current && (playbackRaw.current.localFileId || playbackRaw.current.localKey || '') || '').replace(/^local:/, '');
    var playbackTrack = trackById.get(playbackId);
    var tombstoneRows = await getAll(TOMBSTONE_STORE);
    var songsHere = new Set(records.map(function (record) { return record.fingerprint; }));
    var deletedSongs = new Set(tombstoneRows.map(function (row) { return row.fingerprint; }).filter(function (fingerprint) { return !songsHere.has(fingerprint); }));
    playlists.forEach(function (playlist) { playlist.trackFingerprints = playlist.trackFingerprints.filter(function (fingerprint) { return !deletedSongs.has(fingerprint); }); });
    return schema.exportSyncDocument({
      settings: settings,
      visual: { value: visual.value, updatedAt: visual.updatedAt, replicaId: replicaId },
      userFx: userFx,
      playlists: playlists,
      library: localLibrary,
      tombstones: tombstoneRows,
      playback: playbackTrack ? { fingerprint: playbackTrack.fingerprint, currentTime: Number(playbackRaw.currentTime) || 0, updatedAt: Number(playbackRaw.savedAt) || 0, replicaId: replicaId } : null,
      lyricOffsets: [],
      listenRollups: []
    }, { replicaId: replicaId, exportedAt: Date.now() });
  }

  var AUDIO_MIME_BY_EXT = Object.freeze({
    mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', wav: 'audio/wav',
    ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', webm: 'audio/webm', aiff: 'audio/aiff', aif: 'audio/aiff'
  });

  function audioExtension(record) {
    var match = /\.([A-Za-z0-9]{1,8})$/.exec(String(record && (record.relativePath || record.blob && record.blob.name) || ''));
    return match ? match[1].toLowerCase() : '';
  }

  function audioMimeType(record, ext) {
    var type = String(record && record.blob && record.blob.type || '');
    if (/^audio\/[\w.+-]+$/.test(type)) return type;
    return AUDIO_MIME_BY_EXT[ext] || 'application/octet-stream';
  }

  async function getDriveAudioMap() {
    var row = await getOne(SYNC_META_STORE, 'driveAudio');
    return row && row.value && typeof row.value === 'object' ? Object.assign({}, row.value) : {};
  }

  async function setDriveAudioIds(changes) {
    var map = await getDriveAudioMap();
    Object.keys(changes || {}).forEach(function (fingerprint) {
      if (changes[fingerprint]) map[fingerprint] = String(changes[fingerprint]);
      else delete map[fingerprint];
    });
    await putOne(SYNC_META_STORE, { key: 'driveAudio', value: map, updatedAt: Date.now() });
    return map;
  }

  // A newer edit from another computer replaces the shown song details.
  function applyRemoteSongDetails(record, entry) {
    if (!record || !entry || entry.title == null) return false;
    if (Number(entry.updatedAt || 0) <= Number(record.updatedAt || record.importedAt || 0)) return false;
    var next = { name: entry.title || record.name, artist: entry.artist || '', album: entry.album || '', sourceLabel: entry.sourceLabel || '' };
    var current = { name: record.name || '', artist: record.artist || '', album: record.album || '', sourceLabel: record.sourceLabel || '' };
    if (JSON.stringify(next) === JSON.stringify(current)) return false;
    applyUserEdits(record, next);
    record.updatedAt = Number(entry.updatedAt);
    return true;
  }

  // Local songs whose audio this computer holds, for backing up to Drive.
  async function listSyncAudio() {
    var records = await getAll(TRACK_STORE);
    var output = [];
    for (var index = 0; index < records.length; index++) {
      var record = records[index];
      await ensureTrackFingerprint(record);
      var ext = audioExtension(record);
      output.push({ id: record.id, fingerprint: record.fingerprint, size: Number(record.size) || 0, ext: ext, mimeType: audioMimeType(record, ext), name: record.name || '' });
    }
    return output;
  }

  async function readTrackAudio(id) {
    var record = await getOne(TRACK_STORE, String(id || '').replace(/^local:/, ''));
    return record ? resolveTrackFile(record, false) : null;
  }

  // Restores a song downloaded from the person's Drive backup. It keeps the
  // fingerprint from the backup so every computer agrees it is the same song.
  // options.guard throws once the account has been signed out; nothing is saved after that.
  async function importSyncedTrack(blob, entry, options) {
    entry = entry || {};
    var guard = options && typeof options.guard === 'function' ? options.guard : function () {};
    if (!(blob instanceof Blob) || !blob.size) throw new Error('GOOGLE_AUDIO_MISSING');
    if (!/^fp1:[a-f0-9]{64}$/.test(String(entry.fingerprint || ''))) throw new Error('GOOGLE_SYNC_FINGERPRINT_INVALID');
    var tombstone = await getOne(TOMBSTONE_STORE, entry.fingerprint);
    if (tombstone && Number(tombstone.deletedAt || 0) >= Number(entry.updatedAt || 0)) return { ok: false, skipped: 'deleted' };
    var existing = (await getAll(TRACK_STORE)).find(function (record) { return record.fingerprint === entry.fingerprint; });
    if (existing) return { ok: true, id: existing.id, existing: true };
    var ext = /^[a-z0-9]{1,8}$/.test(String(entry.ext || '')) ? entry.ext : '';
    var base = cleanText(entry.title, 'track', 120).replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'track';
    var fileName = base + (ext ? '.' + ext : '');
    var type = String(entry.mimeType || blob.type || AUDIO_MIME_BY_EXT[ext] || '');
    var file = new File([blob], fileName, { type: type, lastModified: Number(entry.lastModified) || Date.now() });
    var record = await parseTrack(file, entry.fingerprint.slice(4, 16) + '/' + fileName, null);
    record.fingerprint = entry.fingerprint;
    record.relativePath = fileName;
    record.album = record.album === entry.fingerprint.slice(4, 16) ? '' : record.album;
    applyUserEdits(record, {
      name: entry.title || record.name,
      artist: entry.artist != null ? entry.artist : record.artist,
      album: entry.album != null ? entry.album : record.album,
      sourceLabel: entry.sourceLabel || ''
    });
    record.updatedAt = Number(entry.updatedAt) || Date.now();
    guard();
    await putOne(TRACK_STORE, record);
    await placeRestoredTrack(record.fingerprint);
    if (entry.driveFileId) await setDriveAudioIds((function () { var change = {}; change[entry.fingerprint] = entry.driveFileId; return change; })());
    cachedTrackRows.delete(record.id);
    return { ok: true, id: record.id };
  }

  async function createSyncBackup(document) {
    var backupId = 'sync-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
    await putOne(SYNC_BACKUP_STORE, { backupId: backupId, createdAt: Date.now(), document: document });
    var rows = await getAll(SYNC_BACKUP_STORE);
    rows.sort(function (a, b) { return Number(b.createdAt || 0) - Number(a.createdAt || 0); });
    for (var index = 3; index < rows.length; index++) await deleteOne(SYNC_BACKUP_STORE, rows[index].backupId);
    return backupId;
  }

  async function applySyncState(document, options) {
    options = options || {};
    if (options.autoplay !== false) throw new Error('GOOGLE_SYNC_AUTOPLAY_FORBIDDEN');
    var schema = window.MineRadioGoogleSyncSchema;
    if (!schema) throw new Error('GOOGLE_SYNC_SCHEMA_UNAVAILABLE');
    var validated = schema.validateSyncDocument(document);
    var records = await getAll(TRACK_STORE);
    var idByFingerprint = new Map();
    records.forEach(function (record) { if (record.fingerprint) idByFingerprint.set(record.fingerprint, record.id); });
    var tombstoneMap = new Map(validated.tombstones.map(function (item) { return [item.fingerprint, item]; }));
    var remoteByFingerprint = new Map(validated.library.map(function (item) { return [item.fingerprint, item]; }));
    var driveAudio = await getDriveAudioMap();
    validated.library.forEach(function (item) { if (item.driveFileId) driveAudio[item.fingerprint] = item.driveFileId; });
    var changedRecordIds = [];
    var db = await openDatabase();
    await new Promise(function (resolve, reject) {
      var tx = db.transaction([TRACK_STORE, PLAYLIST_STORE, CAPTION_STORE, LYRIC_STORE, TOMBSTONE_STORE, SYNC_META_STORE], 'readwrite');
      var trackStore = tx.objectStore(TRACK_STORE);
      var playlistStore = tx.objectStore(PLAYLIST_STORE);
      var captionStore = tx.objectStore(CAPTION_STORE);
      var lyricStore = tx.objectStore(LYRIC_STORE);
      var tombstoneStore = tx.objectStore(TOMBSTONE_STORE);
      validated.tombstones.forEach(function (item) { tombstoneStore.put(item); });
      records.forEach(function (record) {
        var deleted = tombstoneMap.get(record.fingerprint);
        if (!deleted || Number(deleted.deletedAt) < Number(record.updatedAt || record.importedAt || 0)) {
          if (applyRemoteSongDetails(record, remoteByFingerprint.get(record.fingerprint))) {
            trackStore.put(record);
            changedRecordIds.push(record.id);
          }
          return;
        }
        trackStore.delete(record.id);
        captionStore.delete(record.id);
        lyricStore.delete(record.id);
        idByFingerprint.delete(record.fingerprint);
      });
      validated.playlists.forEach(function (playlist) {
        if (playlist.deletedAt && playlist.deletedAt >= playlist.updatedAt) {
          playlistStore.delete(playlist.id);
          return;
        }
        playlistStore.put({
          id: playlist.id,
          name: playlist.name,
          trackIds: playlist.trackFingerprints.map(function (fingerprint) { return idByFingerprint.get(fingerprint); }).filter(Boolean),
          createdAt: playlist.createdAt || playlist.updatedAt,
          updatedAt: playlist.updatedAt,
          syncFingerprints: playlist.trackFingerprints,
          syncUpdatedAt: playlist.updatedAt
        });
      });
      tx.objectStore(SYNC_META_STORE).put({ key: 'cloudLibrary', value: validated.library, updatedAt: Date.now() });
      tx.objectStore(SYNC_META_STORE).put({ key: 'driveAudio', value: driveAudio, updatedAt: Date.now() });
      tx.oncomplete = resolve;
      tx.onerror = function () { reject(tx.error || new Error('GOOGLE_SYNC_APPLY_FAILED')); };
      tx.onabort = function () { reject(tx.error || new Error('GOOGLE_SYNC_APPLY_ABORTED')); };
    });
    changedRecordIds.forEach(function (id) { cachedTrackRows.delete(id); });
    var settingNames = Object.keys(validated.settings);
    for (var settingIndex = 0; settingIndex < settingNames.length; settingIndex++) {
      var logicalKey = settingNames[settingIndex];
      if (!SYNC_SETTING_STORAGE_KEYS[logicalKey]) continue;
      writeStoredValue(SYNC_SETTING_STORAGE_KEYS[logicalKey], validated.settings[logicalKey].value);
      await recordAppliedSetting(logicalKey, SYNC_SETTING_STORAGE_KEYS[logicalKey], validated.settings[logicalKey].updatedAt);
    }
    if (validated.visual) {
      writeStoredValue('mineradio-current-fx-autosave-v1', validated.visual.value);
      await recordAppliedSetting('visual', 'mineradio-current-fx-autosave-v1', validated.visual.updatedAt);
    }
    var savedFx = validated.userFx.filter(function (item) { return !(item.deletedAt && item.deletedAt >= item.updatedAt); });
    writeStoredValue('mineradio-user-fx-archives-v1', savedFx.map(function (item) {
      return { id: item.id, name: item.name, snapshot: item.snapshot, createdAt: item.updatedAt, savedAt: item.updatedAt };
    }));
    await putOne(SYNC_META_STORE, { key: 'syncedUserFx', value: savedFx.map(function (item) { return item.id; }), updatedAt: Date.now() });
    var playback = validated.playback;
    var playbackLocalId = playback && idByFingerprint.get(playback.fingerprint);
    if (playbackLocalId) {
      writeStoredValue('mineradio-last-playback-v1', {
        version: 1,
        savedAt: playback.updatedAt,
        reason: 'google-sync',
        currentIdx: -1,
        currentTime: playback.currentTime,
        playing: false,
        current: { id: 'local:' + playbackLocalId, localFileId: playbackLocalId, localKey: playbackLocalId, type: 'local', source: 'local', localMissing: true },
        queue: []
      });
    }
    return { ok: true, autoplay: false };
  }

  async function restoreSyncBackup(backupId) {
    var row = await getOne(SYNC_BACKUP_STORE, String(backupId || ''));
    if (!row || !row.document) throw new Error('GOOGLE_SYNC_BACKUP_MISSING');
    return applySyncState(row.document, { autoplay: false, reason: 'google-sync-restore' });
  }

  async function listPlaylists() {
    var rows = await getAll(PLAYLIST_STORE);
    rows.sort(function (a, b) { return Number(a.createdAt || 0) - Number(b.createdAt || 0); });
    return rows.map(function (row) {
      var first = row.trackIds && cachedTrackRows.get(row.trackIds[0]);
      return Object.assign({}, row, {
        provider: 'local',
        trackCount: Array.isArray(row.trackIds) ? row.trackIds.length : 0,
        cover: row.cover || first && first.cover || '',
        creator: mineRadioT('playlists.localLibrary', '本地音乐库'),
        subscribed: false,
        virtual: false,
        shelfPane: 'mine'
      });
    });
  }

  async function createPlaylist(name) {
    var id = 'lp-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
    var row = { id: id, name: cleanText(name, mineRadioT('playlists.newDefault', '新歌单'), 80), trackIds: [], createdAt: Date.now(), updatedAt: Date.now() };
    await putOne(PLAYLIST_STORE, row);
    return row;
  }

  async function updatePlaylist(id, changes) {
    var row = await getOne(PLAYLIST_STORE, String(id || '').replace(/^local:/, ''));
    if (!row) throw new Error('LOCAL_PLAYLIST_NOT_FOUND');
    if (changes.name != null) row.name = cleanText(changes.name, row.name, 80);
    if (Array.isArray(changes.trackIds)) row.trackIds = changes.trackIds.slice(0, 50000).map(function (v) { return String(v).replace(/^local:/, ''); });
    row.updatedAt = Date.now();
    await putOne(PLAYLIST_STORE, row);
    return row;
  }

  async function addTrackToPlaylist(id, trackId) {
    var key = String(trackId || '').replace(/^local:/, '');
    var row = await getOne(PLAYLIST_STORE, String(id || '').replace(/^local:/, ''));
    if (!row) throw new Error('LOCAL_PLAYLIST_NOT_FOUND');
    row.trackIds = Array.isArray(row.trackIds) ? row.trackIds : [];
    if (row.trackIds.indexOf(key) < 0) row.trackIds.push(key);
    row.updatedAt = Date.now();
    await putOne(PLAYLIST_STORE, row);
    return row;
  }

  async function getPlaylist(id) {
    var row = await getOne(PLAYLIST_STORE, String(id || '').replace(/^local:/, ''));
    if (!row) return { ok: false, error: 'LOCAL_PLAYLIST_NOT_FOUND', playlist: null, tracks: [] };
    var tracks = [];
    for (var i = 0; i < row.trackIds.length; i++) {
      var record = await getOne(TRACK_STORE, row.trackIds[i]);
      if (record) tracks.push(await serializeTrack(record, false));
    }
    return { ok: true, playlist: Object.assign({}, row, { provider: 'local', trackCount: tracks.length }), tracks: tracks, total: tracks.length, hasMore: false };
  }

  async function removeTrackFromPlaylist(id, trackId) {
    var row = await getOne(PLAYLIST_STORE, String(id || '').replace(/^local:/, ''));
    if (!row) throw new Error('LOCAL_PLAYLIST_NOT_FOUND');
    var key = String(trackId || '').replace(/^local:/, '');
    row.trackIds = (row.trackIds || []).filter(function (value) { return value !== key; });
    row.updatedAt = Date.now();
    await putOne(PLAYLIST_STORE, row);
    return row;
  }

  function getCaptionCore() {
    return window.MineRadioCaptionCore || null;
  }

  function emitCaptionProgress(payload) {
    if (!payload || !payload.localFileId) return;
    var result = Object.assign({}, payload);
    if (result.generation == null) result.generation = activeCaptionGenerations.get(result.localFileId);
    captionListeners.forEach(function (listener) {
      try { listener(result); } catch (_) {}
    });
  }

  function onLocalMusicCaptionProgress(listener) {
    if (typeof listener !== 'function') return function () {};
    captionListeners.add(listener);
    return function unsubscribeLocalMusicCaptionProgress() {
      captionListeners.delete(listener);
    };
  }

  function isFreshCaptionRecord(record) {
    if (!record || record.status !== 'no-vocals') return true;
    return Date.now() - Number(record.createdAt || 0) <= NO_VOCALS_TTL_MS;
  }

  function captionResultFromRecord(record) {
    return {
      ok: true,
      status: record.status || 'complete',
      localFileId: record.localFileId,
      lyric: record.lyric || '',
      lyricSource: 'transcribed',
      language: record.language || '',
      progress: 1,
      modelVersion: record.modelVersion,
      segments: Array.isArray(record.segments) ? record.segments : [],
      cached: true
    };
  }

  async function resolveLocalTrackAudio(localFileId) {
    var record = await getOne(TRACK_STORE, String(localFileId || '').replace(/^local:/, ''));
    return record ? resolveTrackFile(record, true) : null;
  }

  function createCaptionEngine() {
    if (captionEngine) return captionEngine;
    var factory = window.MineRadioCaptionEngine;
    var core = getCaptionCore();
    if (!factory || typeof factory.create !== 'function' || !core) return null;
    var workerUrl = typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.getURL === 'function'
      ? chrome.runtime.getURL('caption-worker.js')
      : 'caption-worker.js';
    captionEngine = factory.create({
      workerUrl: workerUrl,
      core: core,
      modelVersion: CAPTION_MODEL_VERSION,
      readRecord: function (localFileId) { return getOne(CAPTION_STORE, localFileId); },
      writeRecord: function (record) { return putOne(CAPTION_STORE, record); },
      resolveAudio: resolveLocalTrackAudio,
      emit: emitCaptionProgress
    });
    return captionEngine;
  }

  async function persistCaptionResult(track, result) {
    var core = getCaptionCore();
    if (!core || !result || result.ok !== true) return;
    if (result.status !== 'complete' && result.status !== 'no-vocals') return;
    await putOne(CAPTION_STORE, {
      localFileId: track.id,
      schemaVersion: 1,
      fingerprint: core.captionFingerprint(track),
      modelVersion: CAPTION_MODEL_VERSION,
      language: result.language || '',
      lyric: result.lyric || '',
      segments: Array.isArray(result.segments) ? result.segments : [],
      status: result.status,
      createdAt: Date.now()
    });
  }

  async function requestLocalMusicCaptions(id, options) {
    var localFileId = String(id || '').replace(/^local:/, '');
    var track = await getOne(TRACK_STORE, localFileId);
    if (!track) return { ok: false, status: 'error', localFileId: localFileId, error: 'LOCAL_TRACK_MISSING' };
    var core = getCaptionCore();
    if (!core) return { ok: false, status: 'error', localFileId: localFileId, error: 'CAPTION_CORE_UNAVAILABLE' };
    var cached = await getOne(CAPTION_STORE, localFileId);
    if (core.isCompatibleRecord(cached, track, CAPTION_MODEL_VERSION) && isFreshCaptionRecord(cached)) {
      return captionResultFromRecord(cached);
    }
    var engine = createCaptionEngine();
    if (!engine) return { ok: false, status: 'error', localFileId: localFileId, error: 'CAPTION_ENGINE_UNAVAILABLE' };
    var requestOptions = Object.assign({}, options || {}, { track: track });
    activeCaptionGenerations.set(localFileId, requestOptions.generation);
    try {
      var rawResult = await engine.request(localFileId, requestOptions);
      var result = Object.assign({
        ok: false,
        status: 'error',
        localFileId: localFileId,
        lyric: '',
        lyricSource: 'transcribed',
        language: '',
        progress: 0,
        modelVersion: CAPTION_MODEL_VERSION,
        cached: false
      }, rawResult || {});
      result.localFileId = localFileId;
      result.lyricSource = 'transcribed';
      result.modelVersion = CAPTION_MODEL_VERSION;
      result.cached = false;
      await persistCaptionResult(track, result);
      return result;
    } catch (error) {
      return {
        ok: false,
        status: 'error',
        localFileId: localFileId,
        lyric: '',
        lyricSource: 'transcribed',
        language: '',
        progress: 0,
        modelVersion: CAPTION_MODEL_VERSION,
        error: cleanText(error && error.message, 'CAPTION_TRANSCRIPTION_FAILED', 300)
      };
    } finally {
      if (activeCaptionGenerations.get(localFileId) === requestOptions.generation) {
        activeCaptionGenerations.delete(localFileId);
      }
    }
  }

  function normalizeLyricCachePayload(payload) {
    payload = payload && typeof payload === 'object' ? payload : null;
    if (!payload || payload.schemaVersion !== 1 || payload.kind !== 'timed') throw new Error('LYRIC_CACHE_INVALID');
    var lyric = String(payload.lyric || '');
    if (!lyric || !/\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/.test(lyric)) throw new Error('LYRIC_CACHE_INVALID');
    var normalized = {
      schemaVersion: 1,
      fingerprint: String(payload.fingerprint || '').slice(0, 80),
      source: String(payload.source || 'verified-cache').slice(0, 100),
      providerId: String(payload.providerId || '').slice(0, 64),
      kind: 'timed',
      lyric: lyric.slice(0, 500000),
      segments: Array.isArray(payload.segments) ? payload.segments.slice(0, 20000).map(function (segment) {
        return {
          start: Math.max(0, Number(segment && segment.start) || 0),
          end: Math.max(0, Number(segment && segment.end) || 0),
          text: String(segment && segment.text || '').slice(0, 1000)
        };
      }) : [],
      confidence: Math.max(0, Math.min(1, Number(payload.confidence) || 0)),
      cachePolicy: 'local-only',
      modelVersion: String(payload.modelVersion || '').slice(0, 200),
      createdAt: Math.max(0, Number(payload.createdAt) || Date.now())
    };
    if (new TextEncoder().encode(JSON.stringify(normalized)).byteLength > 1024 * 1024) throw new Error('LYRIC_CACHE_TOO_LARGE');
    return normalized;
  }

  async function readLyricCache(key) {
    var id = String(key || '').slice(0, 300);
    if (!id) return { ok: true, hit: false, payload: null };
    var record = await getOne(LYRIC_STORE, id);
    return record && record.payload
      ? { ok: true, hit: true, payload: record.payload }
      : { ok: true, hit: false, payload: null };
  }

  async function writeLyricCache(key, payload) {
    var id = String(key || '').slice(0, 300);
    if (!id) throw new Error('LYRIC_CACHE_INVALID');
    var normalized = normalizeLyricCachePayload(payload);
    await putOne(LYRIC_STORE, { localFileId: id, createdAt: normalized.createdAt, payload: normalized });
    return { ok: true };
  }

  function parseHandlerArgs(text, element, event) {
    var args = [];
    var token = '';
    var quote = '';
    var depth = 0;
    function push() {
      var value = token.trim();
      token = '';
      if (!value) return;
      if (value === 'event') args.push(event);
      else if (value === 'this') args.push(element);
      else if (value === 'this.value') args.push(element.value);
      else if (/^this\.getAttribute\((['\"])(.*?)\1\)$/.test(value)) args.push(element.getAttribute(/^this\.getAttribute\((['\"])(.*?)\1\)$/.exec(value)[2]));
      else if (/^['\"][\s\S]*['\"]$/.test(value)) args.push(value.slice(1, -1).replace(/\\(['\"])/g, '$1'));
      else if (/^-?\d+(?:\.\d+)?$/.test(value)) args.push(Number(value));
      else if (value === 'true' || value === 'false') args.push(value === 'true');
      else if (value === 'null') args.push(null);
      else if (/^\{[\s\S]*\}$/.test(value)) {
        var object = {};
        value.slice(1, -1).split(',').forEach(function (pair) {
          var parts = pair.split(':');
          if (parts.length >= 2) object[parts.shift().trim()] = parseHandlerArgs(parts.join(':'), element, event)[0];
        });
        args.push(object);
      } else args.push(value);
    }
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (quote) {
        token += ch;
        if (ch === quote && text[i - 1] !== '\\') quote = '';
      } else if (ch === '\'' || ch === '\"') { quote = ch; token += ch; }
      else if (ch === '(' || ch === '{' || ch === '[') { depth += 1; token += ch; }
      else if (ch === ')' || ch === '}' || ch === ']') { depth -= 1; token += ch; }
      else if (ch === ',' && depth === 0) push();
      else token += ch;
    }
    push();
    return args;
  }

  function runSafeHandler(code, element, event) {
    code = String(code || '').trim();
    if (!code) return;
    if (/^this\.style\.opacity\s*=/.test(code)) { element.style.opacity = code.split('=').pop().trim(); return; }
    if (/^event\.stopPropagation\(\);?/.test(code)) {
      event.stopPropagation();
      code = code.replace(/^event\.stopPropagation\(\);?/, '').trim();
    }
    if (/^event\.preventDefault\(\);?/.test(code)) {
      event.preventDefault();
      code = code.replace(/^event\.preventDefault\(\);?/, '').trim();
    }
    if (/^if\(window\.__mineradioSuppressReorderClick\)return;?/.test(code)) {
      if (window.__mineradioSuppressReorderClick) return;
      code = code.replace(/^if\(window\.__mineradioSuppressReorderClick\)return;?/, '').trim();
    }
    var match = /^([A-Za-z_$][\w$]*)\(([\s\S]*)\);?$/.exec(code);
    if (!match || typeof window[match[1]] !== 'function') return;
    return window[match[1]].apply(element, parseHandlerArgs(match[2], element, event));
  }

  function bindDataHandlers(root) {
    var nodes = [];
    if (root && root.nodeType === 1) nodes.push(root);
    if (root && root.querySelectorAll) nodes = nodes.concat(Array.from(root.querySelectorAll('[data-mr-onclick],[data-mr-oninput],[data-mr-onchange],[data-mr-onkeydown],[data-mr-onmousemove],[data-mr-onmouseleave],[data-mr-onerror]')));
    nodes.forEach(function (node) {
      ['click', 'input', 'change', 'keydown', 'mousemove', 'mouseleave', 'error'].forEach(function (type) {
        var attr = 'data-mr-on' + type;
        if (!node.hasAttribute(attr) || node.__mrBound && node.__mrBound[type]) return;
        node.__mrBound = node.__mrBound || {};
        node.__mrBound[type] = true;
        node.addEventListener(type, function (event) { runSafeHandler(node.getAttribute(attr), node, event); });
      });
    });
  }

  new MutationObserver(function (mutations) {
    mutations.forEach(function (mutation) { Array.from(mutation.addedNodes || []).forEach(bindDataHandlers); });
  }).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('DOMContentLoaded', function () { bindDataHandlers(document); });

  window.fetch = function (input, init) {
    var raw = typeof input === 'string' ? input : input && input.url || '';
    var url;
    try { url = new URL(raw, location.href); } catch (_) { return Promise.reject(new TypeError(mineRadioT('errors.invalidRequest', '已阻止无效请求'))); }
    if (url.pathname === '/api/beatmap/cache/status') {
      return Promise.resolve(new Response(JSON.stringify({
        enabled: false,
        mode: 'memory-only',
        reason: 'CHROME_LOCAL_EDITION'
      }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    }
    if (url.protocol === 'blob:' || url.protocol === 'data:' || url.origin === location.origin) return originalFetch(input, init);
    return Promise.reject(new TypeError(mineRadioT('errors.networkBlocked', 'MineRadio 本地版会阻止所有外部网络请求')));
  };

  // The one exception to the block above: Google sync's song backup may reach
  // the Drive API of the person's own account, and nothing else.
  var GOOGLE_DRIVE_API = /^https:\/\/www\.googleapis\.com\/(drive|upload\/drive)\/v3\/files(\/|\?|$)/;
  function googleDriveFetch(input, init) {
    var raw = typeof input === 'string' ? input : input && input.url || '';
    if (!GOOGLE_DRIVE_API.test(String(raw))) return Promise.reject(new TypeError(mineRadioT('errors.networkBlocked', 'MineRadio 本地版会阻止所有外部网络请求')));
    var googleConfig = window.MineRadioGoogleSyncConfig || {};
    if (googleConfig.enabled !== true) return Promise.reject(new TypeError('GOOGLE_SYNC_NOT_CONFIGURED'));
    return originalFetch(input, Object.assign({}, init || {}, { credentials: 'omit' }));
  }

  // The other exception: online lyrics, once the person has agreed to them. Only LRCLIB's two
  // lookups, without cookies or credentials.
  var LYRICS_API = /^https:\/\/lrclib\.net\/api\/(get|search)\?/;
  function lyricsFetch(input, init) {
    var raw = typeof input === 'string' ? input : input && input.url || '';
    if (!LYRICS_API.test(String(raw))) return Promise.reject(new TypeError(mineRadioT('errors.networkBlocked', 'MineRadio 本地版会阻止所有外部网络请求')));
    var lyrics = window.MineRadioLrclib;
    if (!lyrics || !lyrics.readPreference()) return Promise.reject(new TypeError('LYRICS_OFF'));
    return originalFetch(input, Object.assign({}, init || {}, { credentials: 'omit', referrerPolicy: 'no-referrer' }));
  }

  window.MineradioLocal = {
    lyricsFetch: lyricsFetch,
    chooseLocalMusic: chooseLocalMusic,
    registerLyricFiles: registerSidecars,
    attachWaitingLyrics: attachWaitingLyrics,
    reconnectLibrary: reconnectLibrary,
    listTracks: listTracks,
    getTrack: getTrack,
    deleteTrack: deleteTrack,
    updateTrackMetadata: updateTrackMetadata,
    googleDriveFetch: googleDriveFetch,
    listPlaylists: listPlaylists,
    createPlaylist: createPlaylist,
    updatePlaylist: updatePlaylist,
    deletePlaylist: deletePlaylist,
    addTrackToPlaylist: addTrackToPlaylist,
    removeTrackFromPlaylist: removeTrackFromPlaylist,
    getPlaylist: getPlaylist
    ,exportSyncState: exportSyncState
    ,syncSettingsSignature: syncSettingsSignature
    ,listSyncAudio: listSyncAudio
    ,readTrackAudio: readTrackAudio
    ,importSyncedTrack: importSyncedTrack
    ,getDriveAudioMap: getDriveAudioMap
    ,setDriveAudioIds: setDriveAudioIds
    ,createSyncBackup: createSyncBackup
    ,applySyncState: applySyncState
    ,restoreSyncBackup: restoreSyncBackup
  };

  window.MineradioLocalQA = Object.freeze({
    getReport: function () {
      return Object.freeze({
        objectUrlCount: objectUrls.size,
        captionListenerCount: captionListeners.size,
        activeCaptionGenerationCount: activeCaptionGenerations.size
      });
    }
  });

  window.desktopWindow = {
    isDesktop: false,
    importLocalMusicFiles: importFiles,
    listLocalMusicLibrary: function () { return listTracks(false); },
    readLocalMusicLyric: async function (id) {
      var row = await getOne(TRACK_STORE, String(id || '').replace(/^local:/, ''));
      return row ? { ok: true, localFileId: row.id, lyric: row.lyric || '', lyricSource: row.lyricSource || '' } : { ok: false, lyric: '', error: 'LOCAL_TRACK_MISSING' };
    },
    requestLocalMusicCaptions: requestLocalMusicCaptions,
    onLocalMusicCaptionProgress: onLocalMusicCaptionProgress,
    toggleFullscreen: function () {
      if (document.fullscreenElement) return document.exitFullscreen();
      return document.documentElement.requestFullscreen();
    },
    getState: function () { return Promise.resolve({ isFullScreen: !!document.fullscreenElement, isHtmlFullScreen: !!document.fullscreenElement }); },
    close: function () { window.close(); return Promise.resolve({ ok: true }); },
    getCloseBehavior: function () { return Promise.resolve('exit'); },
    setCloseBehavior: function () { return Promise.resolve({ ok: true }); },
    configureGlobalHotkeys: function () { return Promise.resolve({ ok: true, bindings: [] }); },
    copyText: function (text) { return navigator.clipboard.writeText(String(text || '')).then(function () { return { ok: true }; }); },
    readText: function () { return navigator.clipboard.readText().then(function (text) { return { ok: true, text: text }; }); },
    readCurrentFxAutosaveSync: function () { try { return JSON.parse(localStorage.getItem('mineradio-current-fx-autosave-v1') || 'null'); } catch (_) { return null; } },
    saveCurrentFxAutosaveSync: function (payload) { try { localStorage.setItem('mineradio-current-fx-autosave-v1', JSON.stringify(payload || {})); return { ok: true }; } catch (_) { return { ok: false }; } },
    saveCurrentFxAutosave: function (payload) { return Promise.resolve(this.saveCurrentFxAutosaveSync(payload)); },
    readLyricCache: readLyricCache,
    writeLyricCache: writeLyricCache,
    getCacheSettings: function () { return Promise.resolve({ ok: true, browserManaged: true }); },
    setCacheSettings: function () { return Promise.resolve({ ok: true }); },
    getMemorySnapshot: function () { return Promise.resolve(null); },
    configureMemoryReduct: function () { return Promise.resolve(null); },
    trimAppMemory: function () { return Promise.resolve(null); },
    purgeSystemMemory: function () { return Promise.resolve(null); },
    setDesktopLyricsEnabled: function () { return Promise.resolve({ ok: false, browserOnly: true }); },
    updateDesktopLyrics: function () { return Promise.resolve({ ok: false, browserOnly: true }); },
    setWallpaperMode: function () { return Promise.resolve({ ok: false, browserOnly: true }); },
    updateWallpaperMode: function () { return Promise.resolve({ ok: false, browserOnly: true }); },
    getWallpaperModeStatus: function () { return Promise.resolve({ enabled: false, browserOnly: true }); },
    listWallpaperEngineProjects: function () { return Promise.resolve({ ok: true, projects: [], browserOnly: true }); },
    onStateChange: function () { return function () {}; },
    onGlobalHotkey: function () { return function () {}; },
    onDesktopLyricsLockState: function () { return function () {}; },
    onDesktopLyricsEnabledState: function () { return function () {}; },
    onWallpaperModeState: function () { return function () {}; },
    onWallpaperEngineHostBoundsChanged: function () { return function () {}; }
  };

  window.addEventListener('beforeunload', function () {
    if (captionEngine && typeof captionEngine.dispose === 'function') captionEngine.dispose();
    captionListeners.clear();
    objectUrls.forEach(function (url) { URL.revokeObjectURL(url); });
    objectUrls.clear();
  });
})();

// Online lyrics switch (LRCLIB) in the Lyrics panel.
(function wireOnlineLyricsSwitch() {
  'use strict';
  if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
  function t(key, fallback) { return typeof window.mineRadioT === 'function' ? window.mineRadioT(key, fallback) : fallback; }
  function toast(message) { if (typeof window.showToast === 'function') window.showToast(message); }
  function paint(on) {
    document.querySelectorAll('#lyric-online-seg button[data-online]').forEach(function (button) {
      var active = (button.getAttribute('data-online') === 'on') === !!on;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }
  // Look again for the song that is playing, so its lyrics appear without restarting it.
  function refreshCurrentSong() {
    try {
      var queue = window.playQueue;
      var song = Array.isArray(queue) && typeof window.currentIdx === 'number' ? queue[window.currentIdx] : null;
      if (!song || !(song.localFileId || song.appleMusicId) || typeof window.applyLocalTrackLyricOnDemand !== 'function') return;
      var made = /caption|transcribed|estimated/i.test(String(song.lyricSource || ''));
      if (!made && typeof window.isUsableTimedLocalLyric === 'function' && window.isUsableTimedLocalLyric(song.lyric)) return;
      if (made) { song.lyric = ''; song.lyricSource = ''; }
      window.applyLocalTrackLyricOnDemand(song, window.trackSwitchToken);
    } catch (_) {}
  }
  window.addEventListener('daily-music-lyrics', function (event) {
    var on = !!(event.detail && event.detail.on);
    paint(on);
    if (on) refreshCurrentSong();
  });
  function init() {
    var seg = document.getElementById('lyric-online-seg');
    var lrclib = window.MineRadioLrclib;
    if (!seg || !lrclib) return;
    paint(lrclib.readPreference());
    seg.addEventListener('click', function (event) {
      var button = event.target && event.target.closest ? event.target.closest('button[data-online]') : null;
      if (!button) return;
      lrclib.setEnabled(button.getAttribute('data-online') === 'on').then(function (on) {
        toast(on ? t('lyrics.onlineEnabled', '在线歌词已开启') : t('lyrics.onlineDisabled', '在线歌词已关闭'));
      });
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
