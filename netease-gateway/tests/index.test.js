import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import * as gatewayIndex from '../src/index.js';

const { createProductionGateway, deriveNcmCliDeviceId, startNodeServer } = gatewayIndex;

const ORIGIN = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';

function productionEnv(stateDir, overrides = {}) {
  return {
    NODE_ENV: 'production',
    NETEASE_APP_ID: 'unit-test-app-id',
    NETEASE_PRIVATE_KEY: 'unit-test-server-key-material',
    ALLOWED_EXTENSION_ORIGINS: ORIGIN,
    SESSION_SECRET: 'unit-test-session-secret-32-bytes-minimum',
    NETEASE_CLI_RUNTIME: 'persistent',
    NETEASE_CLI_STATE_DIR: stateDir,
    ...overrides,
  };
}

async function capabilities(gateway) {
  const response = await gateway.handle(new Request('https://gateway.test/api/netease/capabilities', {
    headers: { origin: ORIGIN },
  }));
  assert.equal(response.status, 200);
  return (await response.json()).data;
}

test('the default CLI executable is a real package entry that serverless bundlers can include', () => {
  assert.equal(typeof gatewayIndex.resolveDefaultNcmCliExecutable, 'function');
  const executable = gatewayIndex.resolveDefaultNcmCliExecutable();
  assert.equal(fs.statSync(executable).isFile(), true);
  assert.equal(fs.lstatSync(executable).isSymbolicLink(), false);
  assert.match(executable, /node_modules\/@music163\/ncm-cli\/dist\/index\.js$/);
});

test('the default executable identity proves the package-to-binary relationship without exposing a filesystem path', () => {
  assert.equal(typeof gatewayIndex.resolveDefaultNcmCliIdentity, 'function');
  const identity = gatewayIndex.resolveDefaultNcmCliIdentity({ pathValue: '' });

  assert.deepEqual(identity, {
    packageName: '@music163/ncm-cli',
    packageVersion: '0.1.7',
    packageBinMatch: true,
    invocation: 'absolute-package-bin',
    nodeVersion: process.version,
    pathLookupFound: false,
    pathLookupMatchesPackageBin: false,
  });
  assert.doesNotMatch(JSON.stringify(identity), /\/Users\/|\/tmp\/|private|secret/i);
});

test('installation tokens derive stable unlinkable NetEase device identifiers without being exposed', () => {
  const secret = 'unit-test-session-secret-32-bytes-minimum';
  const first = deriveNcmCliDeviceId(secret, 'A'.repeat(43));
  const repeated = deriveNcmCliDeviceId(secret, 'A'.repeat(43));
  const second = deriveNcmCliDeviceId(secret, 'B'.repeat(43));

  assert.match(first, /^ncmcli_[0-9a-f]{24}$/);
  assert.equal(repeated, first);
  assert.notEqual(second, first);
  assert.doesNotMatch(first, /A{4}|unit-test/);
  assert.throws(() => deriveNcmCliDeviceId(secret, 'short'), /installation token/i);
});

test('the Node adapter serves the portable Fetch handler without exposing internals', async (context) => {
  const server = await startNodeServer({
    host: '127.0.0.1',
    port: 0,
    handle: async (request) => new Response(JSON.stringify({ method: request.method, path: new URL(request.url).pathname }), {
      status: 200,
      headers: { 'content-type': 'application/json', 'x-gateway-test': 'ok' },
    }),
  });
  context.after(() => server.close());

  const address = server.address();
  const response = await fetch(`http://127.0.0.1:${address.port}/health`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-gateway-test'), 'ok');
  assert.deepEqual(await response.json(), { method: 'GET', path: '/health' });
});

test('production enables only authentication when the pinned CLI and persistent state are available', async (t) => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'daily-music-production-gateway-'));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const gateway = createProductionGateway(productionEnv(path.join(parent, 'state')), {
    executable: process.execPath,
  });

  const result = await capabilities(gateway);

  assert.equal(result.authentication, true);
  for (const [name, enabled] of Object.entries(result)) {
    if (name !== 'authentication') assert.equal(enabled, false, `${name} must remain disabled`);
  }
});

test('production fails closed when CLI mode, executable, or persistent hosting is unavailable', async (t) => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'daily-music-disabled-gateway-'));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const stateDir = path.join(parent, 'state');
  const cases = [
    [productionEnv(stateDir, { NETEASE_CLI_RUNTIME: '', NETEASE_CLI_STATE_DIR: '' }), { executable: process.execPath }],
    [productionEnv(stateDir), { executable: path.join(parent, 'missing-ncm-cli') }],
    [productionEnv(stateDir, { VERCEL: '1' }), { executable: process.execPath }],
  ];

  for (const [env, options] of cases) {
    const result = await capabilities(createProductionGateway(env, options));
    assert.equal(result.authentication, false);
  }
});

test('production enables Vercel QR authentication only with the official executable and private Blob connection', async (t) => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'daily-music-vercel-gateway-'));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const blob = {
    async get() { return { statusCode: 404 }; },
    async head() { return { etag: 'unit-etag' }; },
    async put() { return { etag: 'unit-etag' }; },
    async del() {},
    async list() { return { blobs: [] }; },
  };
  const env = productionEnv('', {
    NETEASE_CLI_RUNTIME: 'vercel-blob',
    NETEASE_CLI_STATE_DIR: '',
    VERCEL: '1',
    BLOB_STORE_ID: 'store_unit_test_private_blob',
  });

  const enabled = createProductionGateway(env, {
    executable: process.execPath,
    blob,
    stateRoot: path.join(parent, 'state'),
  });
  const result = await capabilities(enabled);
  assert.equal(result.authentication, true);
  for (const [name, value] of Object.entries(result)) {
    if (name !== 'authentication') assert.equal(value, false, `${name} must remain disabled`);
  }

  for (const [overrides, options] of [
    [{ BLOB_STORE_ID: '' }, { executable: process.execPath, blob, stateRoot: path.join(parent, 'missing-store') }],
    [{}, { executable: process.execPath, blob, blobAvailable: false, stateRoot: path.join(parent, 'missing-adapter') }],
    [{}, { executable: path.join(parent, 'missing-cli'), blob, stateRoot: path.join(parent, 'missing-cli-state') }],
  ]) {
    const disabled = createProductionGateway({ ...env, ...overrides }, options);
    assert.equal((await capabilities(disabled)).authentication, false);
  }
});
