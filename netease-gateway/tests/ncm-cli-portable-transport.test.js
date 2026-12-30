import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';

import { createNcmCliBlobState } from '../src/ncm-cli-blob-state.js';
import { createNcmCliTransport } from '../src/ncm-cli-transport.js';

const RUNTIME_ID = '123e4567-e89b-42d3-a456-426614174000';
const SECRET = 'portable-transport-secret-that-is-at-least-thirty-two-bytes';
const CLOCK = 1_800_000_000_000;

function temporaryDirectory(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'daily-music-portable-transport-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}

function blobDouble() {
  const records = new Map();
  let revision = 0;
  return {
    records,
    async put(pathname, body, options) {
      const current = records.get(pathname);
      if (options.ifMatch && options.ifMatch !== current?.etag) {
        const error = new Error('conflict');
        error.status = 412;
        throw error;
      }
      revision += 1;
      const record = { body: Buffer.from(body), etag: `etag-${revision}`, pathname, uploadedAt: new Date(CLOCK) };
      records.set(pathname, record);
      return { etag: record.etag, pathname, url: `https://private.blob.invalid/${pathname}` };
    },
    async get(pathname) {
      const record = records.get(pathname);
      if (!record) return { statusCode: 404 };
      return {
        statusCode: 200,
        stream: Readable.from([record.body]),
        blob: { etag: record.etag, pathname, uploadedAt: record.uploadedAt },
      };
    },
    async head(pathname) {
      const record = records.get(pathname);
      if (!record) throw new Error('not found');
      return { etag: record.etag, pathname, uploadedAt: record.uploadedAt };
    },
    async del(pathname) { records.delete(pathname); },
    async list() { return { blobs: [] }; },
  };
}

function cliRunner(root, loginCheck, loginResume) {
  return {
    async run(runtimeId, operation) {
      const runtimePath = path.join(root, runtimeId);
      const config = path.join(runtimePath, '.config/ncm-cli');
      fs.mkdirSync(config, { recursive: true, mode: 0o700 });
      const stateFile = path.join(config, 'credentials.enc.json');
      if (operation === 'configureAppId') {
        fs.writeFileSync(stateFile, '{"phase":"configured"}', { mode: 0o600 });
        return { success: true };
      }
      if (operation === 'configurePrivateKey') return { success: true };
      if (operation === 'loginStart') {
        fs.writeFileSync(stateFile, '{"phase":"pending"}', { mode: 0o600 });
        fs.writeFileSync(path.join(runtimePath, '.netease_mcp_device.json'), '{"device":"server-only"}', { mode: 0o600 });
        return { success: true, data: { loginUrl: 'https://music.163.com/official-login?code=portable' } };
      }
      if (operation === 'loginCheck') {
        const restored = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
        const result = loginCheck(restored.phase);
        if (result.success === true) fs.writeFileSync(stateFile, '{"phase":"authorized"}', { mode: 0o600 });
        return result;
      }
      if (operation === 'loginResume') {
        if (loginResume) return loginResume({ runtimePath, stateFile });
        return { success: false, message: '二维码已扫码，请在 App 中确认' };
      }
      if (operation === 'logout') {
        assert.equal(JSON.parse(fs.readFileSync(stateFile, 'utf8')).phase, 'authorized');
        return { success: true };
      }
      throw new Error('unexpected operation');
    },
  };
}

function transportFor(t, blob, options = {}) {
  const root = temporaryDirectory(t);
  const state = createNcmCliBlobState({
    root,
    secret: SECRET,
    blob,
    clock: () => CLOCK,
    ...(options.allocate ? { randomUUID: () => RUNTIME_ID } : {}),
  });
  const runner = cliRunner(
    root,
    options.loginCheck || (() => ({ success: false, message: 'pending' })),
    options.loginResume,
  );
  const transport = createNcmCliTransport({
    runner,
    state,
    appId: 'official-app-id',
    privateKey: 'official-private-key-kept-server-side',
    clock: () => CLOCK,
    qrEncoder: async () => 'data:image/png;base64,cG9ydGFibGU=',
  });
  return { state, transport };
}

test('portable QR state survives independent gateway instances through authorization, refresh, and logout', async (t) => {
  const blob = blobDouble();
  const first = transportFor(t, blob, { allocate: true });

  const started = await first.transport.startAuth({ locale: 'en-US' });
  assert.equal(started.authorizationId, RUNTIME_ID);
  assert.equal(blob.records.size, 1, 'login start must checkpoint before the first function exits');

  const second = transportFor(t, blob, {
    loginCheck(phase) {
      assert.equal(phase, 'pending', 'the second function must restore the first function state');
      return {
        success: true,
        data: { profile: { userId: 42, nickname: 'Portable Account', avatarUrl: 'https://p1.music.126.net/avatar.jpg' } },
      };
    },
  });
  const authorized = await second.transport.checkAuth({ authorizationId: RUNTIME_ID });
  assert.equal(authorized.status, 'authorized');
  assert.equal(authorized.account.displayName, 'Portable Account');

  const third = transportFor(t, blob, {
    loginCheck(phase) {
      assert.equal(phase, 'authorized', 'authorized state must be checkpointed for a fresh function');
      return {
        success: true,
        data: { profile: { userId: 42, nickname: 'Portable Account', avatarUrl: 'https://p1.music.126.net/avatar.jpg' } },
      };
    },
  });
  const session = await third.transport.getSession({ authorization: authorized.authorization });
  assert.deepEqual(session, { authenticated: true, account: authorized.account });

  assert.deepEqual(await third.transport.logout({ authorization: authorized.authorization }), { authenticated: false });
  assert.equal(blob.records.size, 0, 'logout must delete only the server-side authorization snapshot');
});

test('pending checks checkpoint renewed state while expired checks remove it', async (t) => {
  const blob = blobDouble();
  const first = transportFor(t, blob, { allocate: true });
  await first.transport.startAuth({ locale: 'zh-CN' });

  const pending = transportFor(t, blob, {
    loginCheck(phase) {
      assert.equal(phase, 'pending');
      return { success: false, message: '二维码已扫码，请在 App 中确认' };
    },
  });
  const before = Array.from(blob.records.values())[0].etag;
  assert.deepEqual(await pending.transport.checkAuth({ authorizationId: RUNTIME_ID }), { status: 'scanned' });
  const after = Array.from(blob.records.values())[0].etag;
  assert.notEqual(after, before);

  const expired = transportFor(t, blob, {
    loginCheck() { return { success: false, message: '二维码已过期' }; },
  });
  assert.deepEqual(await expired.transport.checkAuth({ authorizationId: RUNTIME_ID }), { status: 'expired' });
  assert.equal(blob.records.size, 0);
});

test('a timed-out foreground resume checkpoints its official state for the next serverless request', async (t) => {
  const blob = blobDouble();
  const first = transportFor(t, blob, { allocate: true });
  await first.transport.startAuth({ locale: 'en-US' });

  const timeout = Object.assign(new Error('official worker is still waiting'), {
    code: 'CLI_TIMEOUT',
    retryable: true,
  });
  const resuming = transportFor(t, blob, {
    loginCheck(phase) {
      assert.equal(phase, 'pending');
      return { success: false, message: 'pending' };
    },
    loginResume({ stateFile }) {
      fs.writeFileSync(stateFile, '{"phase":"pending-resumed"}', { mode: 0o600 });
      throw timeout;
    },
  });
  assert.deepEqual(await resuming.transport.checkAuth({ authorizationId: RUNTIME_ID }), { status: 'pending' });

  const nextRequest = transportFor(t, blob, {
    loginCheck(phase) {
      assert.equal(phase, 'pending-resumed', 'the next function must restore the timed-out worker state');
      return {
        success: true,
        data: { profile: { userId: 42, nickname: 'Portable Account' } },
      };
    },
  });
  const authorized = await nextRequest.transport.checkAuth({ authorizationId: RUNTIME_ID });
  assert.equal(authorized.status, 'authorized');
});
