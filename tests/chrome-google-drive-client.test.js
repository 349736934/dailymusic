'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const drive = require('../chrome-extension-src/google-sync/drive-client.js');

function jsonResponse(value, status = 200, headers = {}) {
  const text = JSON.stringify(value);
  return new Response(text, { status, headers: { 'content-type': 'application/json', ...headers } });
}

test('Drive client reads only the private MineRadio appDataFolder document', async () => {
  const calls = [];
  const client = drive.create({
    fetch: async (url, init) => {
      calls.push({ url, init });
      if (calls.length === 1) return jsonResponse({ files: [{ id: 'drive-file-1', name: drive.FILE_NAME, modifiedTime: '2026-01-01T00:00:00Z' }] });
      return jsonResponse({ schemaVersion: 1, settings: {} });
    },
  });

  const result = await client.readDocument('token-value');

  assert.equal(result.fileId, 'drive-file-1');
  assert.deepEqual(result.document, { schemaVersion: 1, settings: {} });
  assert.match(calls[0].url, /drive\/v3\/files\?/);
  assert.match(calls[0].url, /spaces=appDataFolder/);
  assert.match(new URL(calls[0].url).searchParams.get('q'), /name = 'mineradio-local-state-v1.json'/);
  assert.match(calls[1].url, /drive\/v3\/files\/drive-file-1\?alt=media/);
  assert.equal(calls[0].init.headers.authorization, 'Bearer token-value');
});

test('Drive client creates metadata in appDataFolder then uploads bounded JSON', async () => {
  const calls = [];
  const client = drive.create({
    fetch: async (url, init) => {
      calls.push({ url, init });
      return calls.length === 1 ? jsonResponse({ id: 'new-file' }) : jsonResponse({ id: 'new-file', modifiedTime: 'now' });
    },
  });

  const result = await client.writeDocument('token-value', { schemaVersion: 1, settings: {} }, '');

  assert.equal(result.fileId, 'new-file');
  assert.equal(calls[0].init.method, 'POST');
  assert.deepEqual(JSON.parse(calls[0].init.body), { name: drive.FILE_NAME, parents: ['appDataFolder'] });
  assert.match(calls[1].url, /upload\/drive\/v3\/files\/new-file\?uploadType=media/);
  assert.equal(calls[1].init.method, 'PATCH');
  assert.deepEqual(JSON.parse(calls[1].init.body), { schemaVersion: 1, settings: {} });
});

test('Drive client rejects oversized, malformed, and unauthorized responses', async () => {
  let calls = 0;
  const client = drive.create({ fetch: async () => {
    calls += 1;
    if (calls === 1) return jsonResponse({ files: [{ id: 'oversized', name: drive.FILE_NAME }] });
    return new Response('x'.repeat(drive.MAX_DOCUMENT_BYTES + 1), { status: 200 });
  } });
  await assert.rejects(() => client.readDocument('token'), /GOOGLE_SYNC_DOCUMENT_TOO_LARGE/);
  await assert.rejects(() => client.writeDocument('token', { huge: 'x'.repeat(drive.MAX_DOCUMENT_BYTES) }), /GOOGLE_SYNC_DOCUMENT_TOO_LARGE/);

  const unauthorized = drive.create({ fetch: async () => jsonResponse({ error: {} }, 401) });
  await assert.rejects(() => unauthorized.readDocument('bad-token'), (error) => error.code === 'GOOGLE_AUTH_INVALID');
});
