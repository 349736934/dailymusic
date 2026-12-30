import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  readNcmCliHome,
  sealNcmCliSnapshot,
  unsealNcmCliSnapshot,
  writeNcmCliHome,
} from '../src/ncm-cli-snapshot.js';

const RUNTIME_ID = '123e4567-e89b-42d3-a456-426614174000';
const SECRET = 'snapshot-test-secret-that-is-at-least-thirty-two-bytes';

function temporaryDirectory(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'daily-music-snapshot-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}

function literalFiles() {
  return [
    { path: '.config/ncm-cli/credentials.enc.json', data: Buffer.from('{"encrypted":"provider-secret-marker"}') },
    { path: '.config/ncm-cli/cache/manifest.json', data: Buffer.from('{"commands":[]}') },
    { path: '.netease_mcp_device.json', data: Buffer.from('{"device":"opaque-device"}') },
  ];
}

test('an encrypted snapshot round trip preserves only bounded CLI state bytes', () => {
  const files = literalFiles();
  const snapshot = sealNcmCliSnapshot({
    files,
    runtimeId: RUNTIME_ID,
    secret: SECRET,
    clock: () => 1_777_777_777_000,
    expiresAt: 1_777_778_377_000,
    randomBytes: (length) => Buffer.alloc(length, 7),
  });

  assert.ok(Buffer.isBuffer(snapshot));
  assert.equal(snapshot.includes(Buffer.from('provider-secret-marker')), false);
  assert.equal(snapshot.includes(Buffer.from('opaque-device')), false);

  const opened = unsealNcmCliSnapshot({ snapshot, runtimeId: RUNTIME_ID, secret: SECRET });
  assert.equal(opened.createdAt, 1_777_777_777_000);
  assert.equal(opened.expiresAt, 1_777_778_377_000);
  assert.deepEqual(opened.files.map((file) => file.path), [
    '.config/ncm-cli/cache/manifest.json',
    '.config/ncm-cli/credentials.enc.json',
    '.netease_mcp_device.json',
  ]);
  assert.deepEqual(opened.files.map((file) => file.data.toString('utf8')), [
    '{"commands":[]}',
    '{"encrypted":"provider-secret-marker"}',
    '{"device":"opaque-device"}',
  ]);
});

test('snapshot authentication rejects the wrong runtime, wrong secret, and modified ciphertext', () => {
  const snapshot = sealNcmCliSnapshot({ files: literalFiles(), runtimeId: RUNTIME_ID, secret: SECRET });
  const changed = Buffer.from(snapshot);
  changed[changed.length - 1] ^= 0xff;

  assert.throws(
    () => unsealNcmCliSnapshot({ snapshot, runtimeId: 'f47ac10b-58cc-4372-a567-0e02b2c3d479', secret: SECRET }),
    (error) => error?.code === 'CLI_SNAPSHOT_INVALID',
  );
  assert.throws(
    () => unsealNcmCliSnapshot({ snapshot, runtimeId: RUNTIME_ID, secret: `${SECRET}-wrong` }),
    (error) => error?.code === 'CLI_SNAPSHOT_INVALID',
  );
  assert.throws(
    () => unsealNcmCliSnapshot({ snapshot: changed, runtimeId: RUNTIME_ID, secret: SECRET }),
    (error) => error?.code === 'CLI_SNAPSHOT_INVALID',
  );
});

test('logical snapshot validation rejects traversal, absolute, duplicate, excessive, and oversized files', () => {
  const cases = [
    [{ path: '../escape', data: Buffer.from('x') }],
    [{ path: '/absolute', data: Buffer.from('x') }],
    [{ path: '.config/ncm-cli/credentials.enc.json', data: Buffer.from('a') }, { path: '.config/ncm-cli/credentials.enc.json', data: Buffer.from('b') }],
    Array.from({ length: 65 }, (_, index) => ({ path: `.config/ncm-cli/cache/${index}.json`, data: Buffer.from('x') })),
    [{ path: '.config/ncm-cli/large.bin', data: Buffer.alloc(256 * 1024 + 1) }],
    [{ path: '.config/ncm-cli/credentials.enc.json', data: Buffer.alloc(256 * 1024) }, { path: '.config/ncm-cli/cache/manifest.json', data: Buffer.alloc(256 * 1024) }, { path: '.netease_mcp_device.json', data: Buffer.from('x') }],
    [{ path: '.config/another-app/credentials.json', data: Buffer.from('x') }],
    [{ path: '.config/ncm-cli/app.log', data: Buffer.from('secret log') }],
  ];

  for (const files of cases) {
    assert.throws(
      () => sealNcmCliSnapshot({ files, runtimeId: RUNTIME_ID, secret: SECRET }),
      (error) => error?.code === 'CLI_SNAPSHOT_INVALID',
    );
  }
});

test('filesystem collection rejects symlinks and excludes logs while restore applies private modes', (t) => {
  const source = temporaryDirectory(t);
  fs.mkdirSync(path.join(source, '.config/ncm-cli/cache'), { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(source, '.config/ncm-cli/credentials.enc.json'), 'encrypted-credential', { mode: 0o600 });
  fs.writeFileSync(path.join(source, '.config/ncm-cli/cache/manifest.json'), 'manifest', { mode: 0o600 });
  fs.writeFileSync(path.join(source, '.config/ncm-cli/app.log'), 'must-not-ship', { mode: 0o600 });
  fs.writeFileSync(path.join(source, '.netease_mcp_device.json'), 'device', { mode: 0o600 });

  const files = readNcmCliHome(source);
  assert.deepEqual(files.map((file) => file.path), [
    '.config/ncm-cli/cache/manifest.json',
    '.config/ncm-cli/credentials.enc.json',
    '.netease_mcp_device.json',
  ]);

  const destination = temporaryDirectory(t);
  writeNcmCliHome(destination, files);
  assert.equal(fs.readFileSync(path.join(destination, '.config/ncm-cli/credentials.enc.json'), 'utf8'), 'encrypted-credential');
  assert.equal(fs.statSync(destination).mode & 0o777, 0o700);
  assert.equal(fs.statSync(path.join(destination, '.config/ncm-cli')).mode & 0o777, 0o700);
  assert.equal(fs.statSync(path.join(destination, '.config/ncm-cli/credentials.enc.json')).mode & 0o777, 0o600);
  assert.equal(fs.existsSync(path.join(destination, '.config/ncm-cli/app.log')), false);

  const target = path.join(source, '.config/ncm-cli/cache/manifest.json');
  const link = path.join(source, '.config/ncm-cli/cache/linked.json');
  fs.symlinkSync(target, link);
  assert.throws(() => readNcmCliHome(source), (error) => error?.code === 'CLI_SNAPSHOT_INVALID');
});

test('unsupported envelopes and malformed runtime identifiers fail without filesystem writes', (t) => {
  const destination = temporaryDirectory(t);
  assert.throws(
    () => sealNcmCliSnapshot({ files: literalFiles(), runtimeId: 'not-a-runtime', secret: SECRET }),
    (error) => error?.code === 'CLI_SNAPSHOT_INVALID',
  );
  assert.throws(
    () => unsealNcmCliSnapshot({ snapshot: Buffer.from('not-a-snapshot'), runtimeId: RUNTIME_ID, secret: SECRET }),
    (error) => error?.code === 'CLI_SNAPSHOT_INVALID',
  );
  assert.throws(
    () => writeNcmCliHome(destination, [{ path: '../../escape', data: Buffer.from('x') }]),
    (error) => error?.code === 'CLI_SNAPSHOT_INVALID',
  );
  assert.deepEqual(fs.readdirSync(destination), []);
});
