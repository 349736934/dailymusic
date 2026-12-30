import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';

import { createNcmCliBlobState } from '../src/ncm-cli-blob-state.js';

const SECRET = 'blob-state-test-secret-that-is-at-least-thirty-two-bytes';
const FIRST_ID = '123e4567-e89b-42d3-a456-426614174000';
const SECOND_ID = 'f47ac10b-58cc-4372-a567-0e02b2c3d479';
const PREFIX = 'daily-music/netease-sessions/';

function temporaryDirectory(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'daily-music-blob-state-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}

function createBlobDouble(clock) {
  const records = new Map();
  const calls = [];
  let revision = 0;
  return {
    calls,
    records,
    async put(pathname, body, options) {
      calls.push({ operation: 'put', pathname, options: { ...options } });
      const current = records.get(pathname);
      if (options?.ifMatch && options.ifMatch !== current?.etag) {
        const error = new Error('precondition failed');
        error.status = 412;
        throw error;
      }
      revision += 1;
      const record = {
        body: Buffer.from(body),
        etag: `etag-${revision}`,
        pathname,
        uploadedAt: new Date(clock()),
        url: `https://private.blob.invalid/${pathname}`,
      };
      records.set(pathname, record);
      return { ...record, body: undefined };
    },
    async get(pathname, options) {
      calls.push({ operation: 'get', pathname, options: { ...options } });
      const record = records.get(pathname);
      if (!record) return { statusCode: 404 };
      return {
        statusCode: 200,
        stream: Readable.from([record.body]),
        blob: { etag: `W/\"${record.etag}\"`, pathname, uploadedAt: record.uploadedAt, url: record.url },
      };
    },
    async head(pathname) {
      calls.push({ operation: 'head', pathname });
      const record = records.get(pathname);
      if (!record) throw new Error('not found');
      return { etag: record.etag, pathname, uploadedAt: record.uploadedAt, url: record.url };
    },
    async del(pathname, options) {
      calls.push({ operation: 'del', pathname, options: { ...options } });
      records.delete(pathname);
    },
    async list(options) {
      calls.push({ operation: 'list', options: { ...options } });
      const blobs = Array.from(records.values())
        .filter((record) => record.pathname.startsWith(options.prefix))
        .slice(0, options.limit)
        .map(({ pathname, etag, uploadedAt, url }) => ({ pathname, etag, uploadedAt, url }));
      return { blobs, hasMore: false };
    },
  };
}

function writeCliFixture(runtimePath, marker) {
  fs.mkdirSync(path.join(runtimePath, '.config/ncm-cli/cache'), { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(runtimePath, '.config/ncm-cli/credentials.enc.json'), `encrypted-${marker}`, { mode: 0o600 });
  fs.writeFileSync(path.join(runtimePath, '.config/ncm-cli/cache/manifest.json'), `manifest-${marker}`, { mode: 0o600 });
  fs.writeFileSync(path.join(runtimePath, '.netease_mcp_device.json'), `device-${marker}`, { mode: 0o600 });
}

test('a second serverless state instance restores the same encrypted private Blob snapshot', async (t) => {
  let now = 1_777_777_777_000;
  const blob = createBlobDouble(() => now);
  const first = createNcmCliBlobState({
    root: temporaryDirectory(t),
    secret: SECRET,
    blob,
    clock: () => now,
    randomUUID: () => FIRST_ID,
  });
  const runtime = await first.create();
  writeCliFixture(runtime.path, 'first');
  await first.checkpoint(FIRST_ID, { expiresAt: now + 600_000 });

  const pathname = `${PREFIX}${FIRST_ID}.bin`;
  assert.equal(blob.records.has(pathname), true);
  assert.equal(blob.records.get(pathname).body.includes(Buffer.from('encrypted-first')), false);
  const put = blob.calls.find((call) => call.operation === 'put');
  assert.deepEqual(put, {
    operation: 'put',
    pathname,
    options: {
      access: 'private',
      addRandomSuffix: false,
      allowOverwrite: true,
      cacheControlMaxAge: 60,
      contentType: 'application/octet-stream',
    },
  });

  const second = createNcmCliBlobState({ root: temporaryDirectory(t), secret: SECRET, blob, clock: () => now });
  assert.equal(await second.prepare(FIRST_ID), true);
  assert.equal(await second.exists(FIRST_ID), true);
  assert.equal(fs.readFileSync(path.join(second.resolve(FIRST_ID), '.config/ncm-cli/credentials.enc.json'), 'utf8'), 'encrypted-first');
  assert.equal(fs.statSync(second.resolve(FIRST_ID)).mode & 0o777, 0o700);
  assert.equal(fs.statSync(path.join(second.resolve(FIRST_ID), '.netease_mcp_device.json')).mode & 0o777, 0o600);
  assert.deepEqual(blob.calls.filter((call) => call.operation === 'get').map((call) => call.options), [
    { access: 'private', useCache: false },
  ]);
  assert.equal(blob.calls.filter((call) => call.operation === 'head').length, 1);
});

test('conditional checkpoint rejects a stale restored session instead of overwriting newer state', async (t) => {
  const now = 1_777_777_777_000;
  const blob = createBlobDouble(() => now);
  const first = createNcmCliBlobState({ root: temporaryDirectory(t), secret: SECRET, blob, clock: () => now, randomUUID: () => FIRST_ID });
  const runtime = await first.create();
  writeCliFixture(runtime.path, 'initial');
  await first.checkpoint(FIRST_ID, { expiresAt: now + 600_000 });

  const stale = createNcmCliBlobState({ root: temporaryDirectory(t), secret: SECRET, blob, clock: () => now });
  await stale.prepare(FIRST_ID);
  const pathname = `${PREFIX}${FIRST_ID}.bin`;
  blob.records.get(pathname).etag = 'etag-from-another-invocation';
  fs.writeFileSync(path.join(stale.resolve(FIRST_ID), '.config/ncm-cli/credentials.enc.json'), 'stale-write');

  await assert.rejects(
    stale.checkpoint(FIRST_ID, { expiresAt: now + 600_000 }),
    (error) => error?.code === 'CLI_STATE_CONFLICT' && error?.retryable === true && error?.etagStyle === 'PLAIN',
  );
  assert.equal(blob.records.get(pathname).body.includes(Buffer.from('stale-write')), false);
});

test('the Blob SDK precondition error class maps to the same safe state conflict', async (t) => {
  const now = 1_777_777_777_000;
  const blob = createBlobDouble(() => now);
  const state = createNcmCliBlobState({ root: temporaryDirectory(t), secret: SECRET, blob, clock: () => now, randomUUID: () => FIRST_ID });
  const runtime = await state.create();
  writeCliFixture(runtime.path, 'initial');
  await state.checkpoint(FIRST_ID, { expiresAt: now + 600_000 });
  blob.put = async () => {
    const error = new Error('private upstream detail');
    error.name = 'BlobPreconditionFailedError';
    throw error;
  };

  await assert.rejects(
    state.checkpoint(FIRST_ID, { expiresAt: now + 600_000 }),
    (error) => error?.code === 'CLI_STATE_CONFLICT' && error?.retryable === true,
  );
});

test('expired or wrongly encrypted state fails closed and removes only the expired object', async (t) => {
  let now = 1_777_777_777_000;
  const blob = createBlobDouble(() => now);
  const writer = createNcmCliBlobState({ root: temporaryDirectory(t), secret: SECRET, blob, clock: () => now, randomUUID: () => FIRST_ID });
  const runtime = await writer.create();
  writeCliFixture(runtime.path, 'expiring');
  await writer.checkpoint(FIRST_ID, { expiresAt: now + 1_000 });

  const wrongSecret = createNcmCliBlobState({ root: temporaryDirectory(t), secret: `${SECRET}-wrong`, blob, clock: () => now });
  await assert.rejects(wrongSecret.prepare(FIRST_ID), (error) => error?.code === 'CLI_SNAPSHOT_INVALID');
  assert.equal(blob.records.has(`${PREFIX}${FIRST_ID}.bin`), true);

  now += 1_001;
  const expired = createNcmCliBlobState({ root: temporaryDirectory(t), secret: SECRET, blob, clock: () => now });
  assert.equal(await expired.prepare(FIRST_ID), false);
  assert.equal(blob.records.has(`${PREFIX}${FIRST_ID}.bin`), false);
});

test('remove and bounded prune target only validated runtime objects', async (t) => {
  let now = 1_777_777_777_000;
  const ids = [FIRST_ID, SECOND_ID];
  const blob = createBlobDouble(() => now);
  const state = createNcmCliBlobState({
    root: temporaryDirectory(t),
    secret: SECRET,
    blob,
    clock: () => now,
    randomUUID: () => ids.shift(),
  });

  const first = await state.create();
  writeCliFixture(first.path, 'one');
  await state.checkpoint(first.runtimeId, { expiresAt: now + 86_400_000 });
  now += 1_000;
  const second = await state.create();
  writeCliFixture(second.path, 'two');
  await state.checkpoint(second.runtimeId, { expiresAt: now + 86_400_000 });

  assert.equal(await state.remove(FIRST_ID), true);
  assert.deepEqual(blob.calls.filter((call) => call.operation === 'get').at(-1).options, {
    access: 'private',
    useCache: false,
  });
  assert.equal(blob.records.has(`${PREFIX}${FIRST_ID}.bin`), false);
  assert.equal(blob.records.has(`${PREFIX}${SECOND_ID}.bin`), true);
  assert.equal(await state.remove(FIRST_ID), false);

  now += 86_400_001;
  const removed = await state.pruneExpired(86_400_000, now);
  assert.deepEqual(removed, [SECOND_ID]);
  assert.equal(blob.records.size, 0);
  const listCall = blob.calls.find((call) => call.operation === 'list');
  assert.deepEqual(listCall.options, { prefix: PREFIX, limit: 100 });
});

test('invalid roots, runtime IDs, lifetimes, and Blob responses fail with safe errors', async (t) => {
  const now = 1_777_777_777_000;
  const blob = createBlobDouble(() => now);
  assert.throws(
    () => createNcmCliBlobState({ root: 'relative', secret: SECRET, blob }),
    (error) => error?.code === 'CLI_CONFIG_INVALID',
  );
  const state = createNcmCliBlobState({ root: temporaryDirectory(t), secret: SECRET, blob, clock: () => now, randomUUID: () => FIRST_ID });
  const runtime = await state.create();
  writeCliFixture(runtime.path, 'safe');
  await assert.rejects(state.checkpoint(FIRST_ID, { expiresAt: now }), (error) => error?.code === 'CLI_STATE_INVALID');
  await assert.rejects(state.prepare('../escape'), (error) => error?.code === 'CLI_RUNTIME_INVALID');

  const brokenBlob = createBlobDouble(() => now);
  brokenBlob.get = async () => ({ statusCode: 200, stream: Readable.from([Buffer.alloc(1024 * 1024 + 1)]), blob: { etag: 'too-large' } });
  const broken = createNcmCliBlobState({ root: temporaryDirectory(t), secret: SECRET, blob: brokenBlob, clock: () => now });
  await assert.rejects(broken.prepare(FIRST_ID), (error) => error?.code === 'CLI_STATE_INVALID');
});

test('Blob SDK failures expose only a fixed operation, class, and numeric status', async (t) => {
  const now = 1_777_777_777_000;
  const blob = createBlobDouble(() => now);
  blob.get = async () => {
    const error = new Error('secret blob URL and token must not survive');
    error.name = 'BlobAccessError';
    error.status = 403;
    throw error;
  };
  const state = createNcmCliBlobState({ root: temporaryDirectory(t), secret: SECRET, blob, clock: () => now });

  await assert.rejects(state.prepare(FIRST_ID), (error) => {
    assert.equal(error.code, 'CLI_STATE_UNAVAILABLE');
    assert.equal(error.operation, 'get');
    assert.equal(error.diagnostic, 'BlobAccessError');
    assert.equal(error.reason, 'TOKEN');
    assert.equal(error.upstreamStatus, 403);
    assert.doesNotMatch(JSON.stringify(error), /secret blob URL|token must not survive/);
    return true;
  });
});
