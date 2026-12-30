(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.MineRadioGoogleDriveMediaClient = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Audio copies of the person's local songs live in the private Drive
  // appDataFolder of their own Google account (scope drive.appdata). Only this
  // extension can see that folder; it is not shown in the person's Drive files.
  var API_ORIGIN = 'https://www.googleapis.com';
  var AUDIO_KIND = 'mineradio-audio-v1';
  // Resumable-upload chunks must be multiples of 256 KiB.
  var CHUNK_BYTES = 32 * 256 * 1024; // 8 MiB
  var MAX_AUDIO_BYTES = 2 * 1024 * 1024 * 1024;
  var FINGERPRINT = /^fp1:[a-f0-9]{64}$/;
  var FILE_ID = /^[A-Za-z0-9_-]{1,256}$/;
  var MAX_ATTEMPTS = 4;

  function mediaError(code, message, status, retryable) {
    var error = new Error(message || code);
    error.code = code;
    error.status = Number(status) || 0;
    error.retryable = retryable === true;
    return error;
  }

  async function errorFor(response) {
    var reason = '';
    try {
      var body = await response.clone().json();
      var errors = body && body.error && body.error.errors;
      reason = String(errors && errors[0] && errors[0].reason || body && body.error && body.error.status || '');
    } catch (_) {}
    if (response.status === 401) return mediaError('GOOGLE_AUTH_INVALID', 'Google authorization expired', 401, true);
    if (response.status === 403 && /storageQuotaExceeded|quotaExceeded/i.test(reason)) {
      return mediaError('GOOGLE_DRIVE_QUOTA', 'Your Google storage is full', 403, false);
    }
    if (response.status === 403 && /rateLimit|userRateLimit/i.test(reason)) return mediaError('GOOGLE_DRIVE_RATE_LIMIT', 'Google Drive is busy', 403, true);
    if (response.status === 429 || response.status >= 500) return mediaError('GOOGLE_DRIVE_UNAVAILABLE', 'Google Drive is temporarily unavailable', response.status, true);
    return mediaError('GOOGLE_DRIVE_REQUEST_FAILED', 'Google Drive request failed', response.status, false);
  }

  function create(options) {
    options = options || {};
    var request = options.fetch || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    var getToken = options.getToken;
    var wait = options.wait || function (ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); };
    var chunkBytes = Number(options.chunkBytes) || CHUNK_BYTES;
    // Aborted when the account is signed out: no request, retry or token renewal starts after that.
    var signal = options.signal || null;
    if (!request) throw mediaError('GOOGLE_FETCH_UNAVAILABLE');
    if (typeof getToken !== 'function') throw mediaError('GOOGLE_TOKEN_SOURCE_REQUIRED');
    if (chunkBytes % (256 * 1024) !== 0) throw mediaError('GOOGLE_CHUNK_SIZE_INVALID');

    var token = '';

    function guard() {
      if (signal && signal.aborted) throw mediaError('GOOGLE_SYNC_CANCELLED', 'The Google account was signed out', 0, false);
    }

    function pause(ms) {
      if (!signal) return wait(ms);
      return new Promise(function (resolve) {
        function done() { signal.removeEventListener('abort', done); resolve(); }
        signal.addEventListener('abort', done);
        Promise.resolve(wait(ms)).then(done, done);
      });
    }

    async function currentToken(refresh) {
      guard();
      if (!token || refresh) {
        var next = String(await getToken(refresh === true, token) || '');
        guard();
        token = next;
      }
      if (!token) throw mediaError('GOOGLE_AUTH_REQUIRED', 'Google authorization is required');
      return token;
    }

    // Sends one request with the current token, refreshing it once on 401 and
    // retrying temporary Drive/network failures with backoff.
    async function send(url, init, accept) {
      var refreshed = false;
      for (var attempt = 1; ; attempt++) {
        var headers = Object.assign({}, init && init.headers || {}, { authorization: 'Bearer ' + await currentToken(false) });
        guard();
        var response;
        try {
          response = await request(url, Object.assign({}, init || {}, { headers: headers }, signal ? { signal: signal } : {}));
        } catch (networkError) {
          guard();
          if (attempt >= MAX_ATTEMPTS) throw mediaError('GOOGLE_SYNC_NETWORK_ERROR', 'Could not reach Google Drive', 0, true);
          await pause(500 * Math.pow(2, attempt - 1));
          continue;
        }
        guard();
        if (accept && accept(response)) return response;
        if (response.ok) return response;
        var error = await errorFor(response);
        if (error.code === 'GOOGLE_AUTH_INVALID' && !refreshed) {
          refreshed = true;
          await currentToken(true);
          attempt--;
          continue;
        }
        if (!error.retryable || attempt >= MAX_ATTEMPTS) throw error;
        await pause(500 * Math.pow(2, attempt - 1));
      }
    }

    async function listAudio() {
      var byFingerprint = new Map();
      var pageToken = '';
      do {
        var params = new URLSearchParams({
          spaces: 'appDataFolder',
          q: "appProperties has { key='kind' and value='" + AUDIO_KIND + "' } and trashed = false",
          fields: 'nextPageToken,files(id,size,appProperties)',
          pageSize: '1000'
        });
        if (pageToken) params.set('pageToken', pageToken);
        var response = await send(API_ORIGIN + '/drive/v3/files?' + params.toString(), { method: 'GET', headers: { accept: 'application/json' } });
        var body = await response.json();
        (Array.isArray(body && body.files) ? body.files : []).forEach(function (file) {
          var fingerprint = String(file && file.appProperties && file.appProperties.fingerprint || '');
          if (!FINGERPRINT.test(fingerprint) || !FILE_ID.test(String(file.id || ''))) return;
          if (!byFingerprint.has(fingerprint)) byFingerprint.set(fingerprint, { id: String(file.id), size: Number(file.size) || 0 });
        });
        pageToken = String(body && body.nextPageToken || '');
      } while (pageToken);
      return byFingerprint;
    }

    async function startUpload(blob, meta) {
      var response = await send(API_ORIGIN + '/upload/drive/v3/files?uploadType=resumable&fields=id,size', {
        method: 'POST',
        headers: {
          'content-type': 'application/json; charset=UTF-8',
          'x-upload-content-type': meta.mimeType,
          'x-upload-content-length': String(blob.size)
        },
        body: JSON.stringify({
          name: 'mineradio-audio-' + meta.fingerprint.slice(4, 28) + (meta.ext ? '.' + meta.ext : ''),
          parents: ['appDataFolder'],
          mimeType: meta.mimeType,
          appProperties: { kind: AUDIO_KIND, fingerprint: meta.fingerprint }
        })
      });
      var location = response.headers.get('location');
      if (!location || location.indexOf(API_ORIGIN + '/upload/drive/v3/files') !== 0) throw mediaError('GOOGLE_DRIVE_RESPONSE_INVALID', 'Google Drive did not start the upload');
      return location;
    }

    function acceptedThrough(response) {
      var range = String(response.headers.get('range') || '');
      var match = /bytes=0-(\d+)/.exec(range);
      return match ? Number(match[1]) + 1 : 0;
    }

    async function uploadedSoFar(session, total) {
      var response = await send(session, { method: 'PUT', headers: { 'content-range': 'bytes */' + total } }, function (res) { return res.status === 308; });
      if (response.status === 308) return { done: false, offset: acceptedThrough(response) };
      return { done: true, body: await response.json() };
    }

    async function uploadAudio(blob, meta, onProgress) {
      meta = meta || {};
      if (!(blob && typeof blob.size === 'number' && typeof blob.slice === 'function')) throw mediaError('GOOGLE_AUDIO_MISSING', 'The song file could not be read');
      if (!FINGERPRINT.test(String(meta.fingerprint || ''))) throw mediaError('GOOGLE_SYNC_FINGERPRINT_INVALID');
      if (blob.size <= 0) throw mediaError('GOOGLE_AUDIO_MISSING', 'The song file is empty');
      if (blob.size > MAX_AUDIO_BYTES) throw mediaError('GOOGLE_AUDIO_TOO_LARGE', 'The song file is too large to back up');
      meta = {
        fingerprint: meta.fingerprint,
        mimeType: /^[\w.+-]+\/[\w.+-]+$/.test(String(meta.mimeType || blob.type || '')) ? String(meta.mimeType || blob.type) : 'application/octet-stream',
        ext: /^[a-z0-9]{1,8}$/.test(String(meta.ext || '')) ? String(meta.ext) : ''
      };
      var total = blob.size;
      var session = await startUpload(blob, meta);
      var offset = 0;
      var stalls = 0;
      while (offset < total) {
        var end = Math.min(offset + chunkBytes, total);
        var response;
        try {
          response = await send(session, {
            method: 'PUT',
            headers: { 'content-range': 'bytes ' + offset + '-' + (end - 1) + '/' + total },
            body: blob.slice(offset, end)
          }, function (res) { return res.status === 308; });
        } catch (error) {
          if (!error.retryable) throw error;
          // Ask Drive how much it already has, then resume from there.
          var status = await uploadedSoFar(session, total);
          if (status.done) return finish(status.body);
          offset = status.offset;
          if (++stalls > MAX_ATTEMPTS) throw error;
          continue;
        }
        if (response.status === 308) {
          var next = acceptedThrough(response) || end;
          if (next <= offset && ++stalls > MAX_ATTEMPTS) throw mediaError('GOOGLE_DRIVE_UPLOAD_STALLED', 'The upload is not progressing');
          offset = next;
          if (typeof onProgress === 'function') onProgress(offset, total);
          continue;
        }
        if (typeof onProgress === 'function') onProgress(total, total);
        return finish(await response.json());
      }
      // Every byte was accepted but no final response arrived: ask once more.
      var final = await uploadedSoFar(session, total);
      if (final.done) return finish(final.body);
      throw mediaError('GOOGLE_DRIVE_UPLOAD_STALLED', 'Google Drive did not confirm the upload');

      function finish(body) {
        var id = String(body && body.id || '');
        if (!FILE_ID.test(id)) throw mediaError('GOOGLE_DRIVE_RESPONSE_INVALID', 'Google Drive returned no file id');
        return { id: id, size: Number(body && body.size) || total };
      }
    }

    async function downloadAudio(fileId) {
      if (!FILE_ID.test(String(fileId || ''))) throw mediaError('GOOGLE_DRIVE_FILE_ID_INVALID');
      var response = await send(API_ORIGIN + '/drive/v3/files/' + encodeURIComponent(fileId) + '?alt=media', { method: 'GET' });
      var declared = Number(response.headers.get('content-length')) || 0;
      if (declared > MAX_AUDIO_BYTES) throw mediaError('GOOGLE_AUDIO_TOO_LARGE');
      var blob;
      try { blob = await response.blob(); }
      catch (_) { guard(); throw mediaError('GOOGLE_SYNC_NETWORK_ERROR', 'The download was interrupted', 0, true); }
      guard();
      if (!blob.size) throw mediaError('GOOGLE_AUDIO_MISSING', 'The backed-up song is empty');
      return blob;
    }

    async function deleteAudio(fileId) {
      if (!FILE_ID.test(String(fileId || ''))) return false;
      await send(API_ORIGIN + '/drive/v3/files/' + encodeURIComponent(fileId), { method: 'DELETE' }, function (res) { return res.status === 404; });
      return true;
    }

    return Object.freeze({ listAudio: listAudio, uploadAudio: uploadAudio, downloadAudio: downloadAudio, deleteAudio: deleteAudio });
  }

  return Object.freeze({ AUDIO_KIND: AUDIO_KIND, CHUNK_BYTES: CHUNK_BYTES, MAX_AUDIO_BYTES: MAX_AUDIO_BYTES, create: create });
});
