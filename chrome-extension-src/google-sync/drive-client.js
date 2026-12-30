(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.MineRadioGoogleDriveClient = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var FILE_NAME = 'mineradio-local-state-v1.json';
  var MAX_DOCUMENT_BYTES = 4 * 1024 * 1024;
  var DEFAULT_API_ORIGIN = 'https://www.googleapis.com';

  function driveError(code, message, status) {
    var error = new Error(message || code);
    error.code = code;
    error.status = Number(status) || 0;
    return error;
  }

  function encodedBytes(text) {
    return new TextEncoder().encode(String(text || '')).byteLength;
  }

  function authorizedHeaders(token, extra) {
    if (!token) throw driveError('GOOGLE_AUTH_REQUIRED');
    return Object.assign({ authorization: 'Bearer ' + token, accept: 'application/json' }, extra || {});
  }

  async function checkedResponse(response) {
    if (response.status === 401) throw driveError('GOOGLE_AUTH_INVALID', 'Google authorization expired', 401);
    if (!response.ok) throw driveError('GOOGLE_DRIVE_REQUEST_FAILED', 'Google Drive request failed', response.status);
    return response;
  }

  function create(options) {
    options = options || {};
    var request = options.fetch || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    if (!request) throw driveError('GOOGLE_FETCH_UNAVAILABLE');
    var origin = String(options.apiOrigin || DEFAULT_API_ORIGIN).replace(/\/$/, '');
    if (origin !== DEFAULT_API_ORIGIN) throw driveError('GOOGLE_API_ORIGIN_FORBIDDEN');

    // Nothing is sent once the account has been signed out, also between two related requests.
    function send(url, init, more) {
      var signal = more && more.signal;
      if (signal && signal.aborted) return Promise.reject(driveError('GOOGLE_SYNC_CANCELLED', 'The Google account was signed out'));
      return request(url, signal ? Object.assign({ signal: signal }, init) : init);
    }

    async function listDocument(token, more) {
      var params = new URLSearchParams({
        spaces: 'appDataFolder',
        q: "name = '" + FILE_NAME + "' and trashed = false",
        fields: 'files(id,name,modifiedTime)',
        pageSize: '2'
      });
      var response = await checkedResponse(await send(origin + '/drive/v3/files?' + params.toString(), {
        method: 'GET',
        headers: authorizedHeaders(token)
      }, more));
      var body = await response.json();
      var files = Array.isArray(body && body.files) ? body.files.filter(function (file) { return file && file.name === FILE_NAME; }) : [];
      files.sort(function (a, b) { return String(b.modifiedTime || '').localeCompare(String(a.modifiedTime || '')); });
      return files[0] || null;
    }

    async function readDocument(token, more) {
      var file = await listDocument(token, more);
      if (!file) return { ok: true, fileId: '', modifiedTime: '', document: null };
      var response = await checkedResponse(await send(origin + '/drive/v3/files/' + encodeURIComponent(file.id) + '?alt=media', {
        method: 'GET',
        headers: authorizedHeaders(token)
      }, more));
      var declared = Number(response.headers.get('content-length')) || 0;
      if (declared > MAX_DOCUMENT_BYTES) throw driveError('GOOGLE_SYNC_DOCUMENT_TOO_LARGE');
      var text = await response.text();
      if (encodedBytes(text) > MAX_DOCUMENT_BYTES) throw driveError('GOOGLE_SYNC_DOCUMENT_TOO_LARGE');
      var document;
      try { document = JSON.parse(text); }
      catch (_) { throw driveError('GOOGLE_SYNC_DOCUMENT_INVALID'); }
      return { ok: true, fileId: String(file.id), modifiedTime: String(file.modifiedTime || ''), document: document };
    }

    async function createFile(token, more) {
      var response = await checkedResponse(await send(origin + '/drive/v3/files?fields=id,modifiedTime', {
        method: 'POST',
        headers: authorizedHeaders(token, { 'content-type': 'application/json' }),
        body: JSON.stringify({ name: FILE_NAME, parents: ['appDataFolder'] })
      }, more));
      var body = await response.json();
      if (!body || !body.id) throw driveError('GOOGLE_DRIVE_RESPONSE_INVALID');
      return String(body.id);
    }

    async function writeDocument(token, document, existingFileId, more) {
      var text;
      try { text = JSON.stringify(document); }
      catch (_) { throw driveError('GOOGLE_SYNC_DOCUMENT_INVALID'); }
      if (!text || encodedBytes(text) > MAX_DOCUMENT_BYTES) throw driveError('GOOGLE_SYNC_DOCUMENT_TOO_LARGE');
      var fileId = String(existingFileId || '') || await createFile(token, more);
      if (!/^[A-Za-z0-9_-]{1,256}$/.test(fileId)) throw driveError('GOOGLE_DRIVE_FILE_ID_INVALID');
      var response = await checkedResponse(await send(origin + '/upload/drive/v3/files/' + encodeURIComponent(fileId) + '?uploadType=media&fields=id,modifiedTime', {
        method: 'PATCH',
        headers: authorizedHeaders(token, { 'content-type': 'application/json' }),
        body: text
      }, more));
      var body = await response.json();
      return { ok: true, fileId: String(body && body.id || fileId), modifiedTime: String(body && body.modifiedTime || '') };
    }

    return Object.freeze({ readDocument: readDocument, writeDocument: writeDocument });
  }

  return Object.freeze({ FILE_NAME: FILE_NAME, MAX_DOCUMENT_BYTES: MAX_DOCUMENT_BYTES, create: create });
});
