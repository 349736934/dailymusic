'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const schema = require('../chrome-extension-src/google-sync/sync-schema.js');
const merge = require('../chrome-extension-src/google-sync/sync-merge.js');
const runtimeModule = require('../chrome-extension-src/google-sync/runtime.js');

function document(replicaId) {
  return schema.exportSyncDocument({}, { replicaId, exportedAt: 10 });
}

function harness(options = {}) {
  const messages = [];
  const local = options.local || document('local-device');
  const api = {
    async exportSyncState() { messages.push(['export']); return local; },
    async createSyncBackup(value) { messages.push(['backup', value.replicaId]); return 'backup-1'; },
    async applySyncState(value, applyOptions) { messages.push(['apply', value.replicaId, applyOptions]); },
    async restoreSyncBackup(id) { messages.push(['restore', id]); },
  };
  const chrome = { runtime: { async sendMessage(message) {
    messages.push(['message', message.type]);
    if (message.type === 'google:get-config') return { ok: true, data: options.config || { enabled: true, clientConfigured: true } };
    if (message.type === 'google:get-status') return { ok: true, data: { signedIn: options.signedIn === true, email: options.email || '' } };
    if (message.type === 'google:sign-in') return { ok: true, data: { signedIn: true, email: 'listener@example.test' } };
    if (message.type === 'google:read-sync') return { ok: true, data: options.remote || { fileId: '', document: null } };
    if (message.type === 'google:write-sync') return { ok: true, data: { fileId: 'drive-file-1' } };
    if (message.type === 'google:sign-out') return { ok: true, data: { signedIn: false } };
    throw new Error(`unexpected ${message.type}`);
  } } };
  return { api, chrome, messages };
}

test('unconfigured Google Sync reports a polished closed state without touching local music', async () => {
  const h = harness({ config: { enabled: false, clientConfigured: false } });
  const runtime = runtimeModule.create({ chrome: h.chrome, local: h.api, schema, merge });
  const state = await runtime.initialize();
  assert.equal(state.status, 'not_configured');
  await assert.rejects(runtime.syncNow(), /GOOGLE_SYNC_NOT_CONFIGURED/);
  assert.deepEqual(h.messages, [['message', 'google:get-config']]);
});

test('Google sign-in is explicit and sync applies the merge without autoplay', async () => {
  const h = harness();
  const states = [];
  const runtime = runtimeModule.create({ chrome: h.chrome, local: h.api, schema, merge });
  runtime.subscribe((state) => states.push(state.status));
  await runtime.initialize();
  await runtime.signIn();
  const result = await runtime.syncNow();
  assert.equal(result.fileId, 'drive-file-1');
  assert.deepEqual(h.messages.find((entry) => entry[0] === 'apply').at(2), { autoplay: false, reason: 'google-sync' });
  assert.ok(states.includes('signing_in'));
  assert.ok(states.includes('reading'));
  assert.ok(states.includes('writing'));
  assert.equal(runtime.getState().status, 'success');
  assert.equal(runtime.getState().email, 'listener@example.test');
});

test('runtime sign-out clears only Google display state', async () => {
  const h = harness({ signedIn: true, email: 'listener@example.test' });
  const runtime = runtimeModule.create({ chrome: h.chrome, local: h.api, schema, merge });
  await runtime.initialize();
  assert.equal(runtime.getState().signedIn, true);
  await runtime.signOut();
  assert.equal(runtime.getState().signedIn, false);
  assert.equal(runtime.getState().email, '');
  assert.equal(h.messages.some((entry) => entry[0] === 'export'), false);
});
