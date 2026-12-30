'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const controllerModule = require('../chrome-extension-src/google-sync/background-controller.js');

function chromeHarness() {
  const calls = { auth: [], removed: [], profile: 0 };
  const chrome = {
    runtime: { id: 'extension-id' },
    identity: {
      async getAuthToken(options) {
        calls.auth.push(options);
        return { token: calls.auth.length === 1 ? 'token-1' : 'token-2', grantedScopes: ['https://www.googleapis.com/auth/drive.appdata'] };
      },
      async removeCachedAuthToken(details) { calls.removed.push(details); },
      async getProfileUserInfo() { calls.profile += 1; return { id: 'gaia-id', email: 'listener@example.test' }; },
    },
  };
  return { chrome, calls };
}

test('unconfigured Google sync fails closed without touching identity or Drive', async () => {
  const harness = chromeHarness();
  let driveCalls = 0;
  const controller = controllerModule.create({
    chrome: harness.chrome,
    config: { enabled: false, clientConfigured: false },
    driveClient: { readDocument: async () => { driveCalls += 1; } },
  });

  assert.deepEqual(await controller.handle({ type: 'google:get-config' }, { id: 'extension-id' }), {
    ok: true,
    data: { enabled: false, clientConfigured: false, scope: 'https://www.googleapis.com/auth/drive.appdata' },
  });
  const result = await controller.handle({ type: 'google:sign-in' }, { id: 'extension-id' });
  assert.equal(result.error.code, 'GOOGLE_SYNC_NOT_CONFIGURED');
  assert.equal(harness.calls.auth.length, 0);
  assert.equal(driveCalls, 0);
});

test('sign-in is the only interactive token request and never returns a token, name or email', async () => {
  const harness = chromeHarness();
  const controller = controllerModule.create({ chrome: harness.chrome, config: { enabled: true, clientConfigured: true }, driveClient: {} });

  const result = await controller.handle({ type: 'google:sign-in' }, { id: 'extension-id' });

  assert.equal(harness.calls.auth[0].interactive, true);
  assert.equal(result.data.signedIn, true);
  assert.equal(result.data.email, '');
  assert.equal(harness.calls.profile, 0, 'the Google profile is never read');
  assert.equal(JSON.stringify(result).includes('token-1'), false);
});

test('Drive read is non-interactive and retries once after evicting a 401 token', async () => {
  const harness = chromeHarness();
  let reads = 0;
  const controller = controllerModule.create({
    chrome: harness.chrome,
    config: { enabled: true, clientConfigured: true },
    driveClient: {
      async readDocument(token) {
        reads += 1;
        if (reads === 1) throw Object.assign(new Error('expired'), { code: 'GOOGLE_AUTH_INVALID' });
        assert.equal(token, 'token-2');
        return { fileId: 'file', document: { schemaVersion: 1 } };
      },
    },
  });

  const { data: { epoch } } = await controller.handle({ type: 'google:get-status' }, { id: 'extension-id' });
  harness.calls.auth.length = 0;
  const result = await controller.handle({ type: 'google:read-sync', epoch }, { id: 'extension-id' });

  assert.equal(result.ok, true);
  assert.deepEqual(harness.calls.auth.map((entry) => entry.interactive), [false, false]);
  assert.deepEqual(harness.calls.removed, [{ token: 'token-1' }]);
});

test('foreign senders and oversized write payloads are rejected before Drive', async () => {
  const harness = chromeHarness();
  let writes = 0;
  const controller = controllerModule.create({
    chrome: harness.chrome,
    config: { enabled: true, clientConfigured: true },
    maxDocumentBytes: 100,
    driveClient: { writeDocument: async () => { writes += 1; } },
  });

  assert.equal((await controller.handle({ type: 'google:get-config' }, { id: 'other' })).error.code, 'SENDER_FORBIDDEN');
  const result = await controller.handle({ type: 'google:write-sync', document: { value: 'x'.repeat(200) } }, { id: 'extension-id' });
  assert.equal(result.error.code, 'GOOGLE_SYNC_DOCUMENT_TOO_LARGE');
  assert.equal(writes, 0);
});
