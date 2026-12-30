'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const coordinatorModule = require('../chrome-extension-src/google-sync/sync-coordinator.js');
const schema = require('../chrome-extension-src/google-sync/sync-schema.js');
const merge = require('../chrome-extension-src/google-sync/sync-merge.js');

const empty = (replicaId) => schema.exportSyncDocument({}, { replicaId, exportedAt: 1 });

test('sync backs up before apply and uploads only after local commit', async () => {
  const events = [];
  const coordinator = coordinatorModule.create({
    schema, merge,
    getLocalDocument: async () => { events.push('local'); return empty('local'); },
    readRemote: async () => { events.push('remote'); return { fileId: 'file', document: empty('remote') }; },
    createBackup: async () => { events.push('backup'); return 'backup-1'; },
    applyDocument: async () => { events.push('apply'); },
    restoreBackup: async () => { events.push('restore'); },
    writeRemote: async (_document, fileId) => { events.push(`write:${fileId}`); return { fileId }; },
  });

  const result = await coordinator.syncNow();
  assert.deepEqual(events, ['local', 'remote', 'backup', 'apply', 'write:file']);
  assert.equal(result.ok, true);
});

test('apply failure restores the pre-merge backup and never uploads', async () => {
  const events = [];
  const coordinator = coordinatorModule.create({
    schema, merge,
    getLocalDocument: async () => empty('local'),
    readRemote: async () => ({ fileId: '', document: empty('remote') }),
    createBackup: async () => 'backup-2',
    applyDocument: async () => { events.push('apply'); throw new Error('disk failure'); },
    restoreBackup: async (id) => { events.push(`restore:${id}`); },
    writeRemote: async () => { events.push('write'); },
  });

  await assert.rejects(() => coordinator.syncNow(), /disk failure/);
  assert.deepEqual(events, ['apply', 'restore:backup-2']);
});

test('upload failure reports local application without rolling it back or autoplaying', async () => {
  const events = [];
  const coordinator = coordinatorModule.create({
    schema, merge,
    getLocalDocument: async () => empty('local'),
    readRemote: async () => ({ fileId: '', document: null }),
    createBackup: async () => 'backup-3',
    applyDocument: async (_document, options) => { events.push(['apply', options]); },
    restoreBackup: async () => events.push('restore'),
    writeRemote: async () => { throw new Error('offline'); },
  });

  await assert.rejects(() => coordinator.syncNow(), (error) => error.localApplied === true && /offline/.test(error.message));
  assert.deepEqual(events, [['apply', { autoplay: false, reason: 'google-sync' }]]);
});
