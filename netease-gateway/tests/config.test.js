import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { loadConfig } from '../src/config.js';

const ORIGIN = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';
const SECRET = 'unit-test-session-secret-32-bytes-minimum';

function credentials(overrides = {}) {
  return {
    NETEASE_APP_ID: 'unit-test-app-id',
    NETEASE_PRIVATE_KEY: 'unit-test-server-key-material',
    ALLOWED_EXTENSION_ORIGINS: ORIGIN,
    SESSION_SECRET: SECRET,
    NETEASE_CLI_RUNTIME: 'persistent',
    NETEASE_CLI_STATE_DIR: path.join(os.tmpdir(), 'daily-music-config-test-state'),
    ...overrides,
  };
}

test('missing production credentials disable every NetEase capability without throwing', () => {
  const config = loadConfig({}, { mode: 'production', officialCapabilities: { authentication: true, search: true } });

  assert.equal(config.providerEnabled, false);
  assert.equal(config.authEnabled, false);
  assert.equal(config.playbackEnabled, false);
  assert.equal(config.capabilities.authentication, false);
  assert.equal(config.capabilities.search, false);
  assert.deepEqual(config.allowedOrigins, []);
});

test('complete credentials enable only explicitly verified official capabilities', () => {
  const config = loadConfig(credentials(), {
    mode: 'production',
    officialCapabilities: { authentication: true, search: true, playback: false, unknown: true },
  });

  assert.equal(config.providerEnabled, true);
  assert.equal(config.authEnabled, true);
  assert.equal(config.playbackEnabled, false);
  assert.equal(config.capabilities.search, true);
  assert.equal(config.capabilities.playback, false);
  assert.equal(Object.hasOwn(config.capabilities, 'unknown'), false);
  assert.deepEqual(config.allowedOrigins, [ORIGIN]);
});

test('private credentials are non-enumerable and never serialize with public configuration', () => {
  const config = loadConfig(credentials(), { mode: 'production', officialCapabilities: {} });
  const serialized = JSON.stringify(config);

  assert.doesNotMatch(serialized, /unit-test-app-id/);
  assert.doesNotMatch(serialized, /unit-test-server-key-material/);
  assert.doesNotMatch(serialized, /unit-test-session-secret/);
  assert.doesNotMatch(serialized, /daily-music-config-test-state/);
  assert.deepEqual(config.readServerSecrets(), {
    appId: 'unit-test-app-id',
    privateKey: 'unit-test-server-key-material',
    sessionSecret: SECRET,
  });
  assert.equal(Object.keys(config).includes('readServerSecrets'), false);
  assert.equal(Object.keys(config).includes('readRuntimeConfig'), false);
});

test('official authentication stays disabled unless persistent CLI mode is explicit', () => {
  const config = loadConfig(credentials({ NETEASE_CLI_RUNTIME: '', NETEASE_CLI_STATE_DIR: '' }), {
    mode: 'production', officialCapabilities: { authentication: true },
  });

  assert.equal(config.providerEnabled, true);
  assert.equal(config.cliEnabled, false);
  assert.equal(config.capabilities.authentication, false);
});

test('persistent CLI mode requires a non-root absolute state directory', () => {
  assert.throws(() => loadConfig(credentials({ NETEASE_CLI_STATE_DIR: '' }), {
    mode: 'production', officialCapabilities: { authentication: true },
  }), /CONFIG_INVALID/);
  assert.throws(() => loadConfig(credentials({ NETEASE_CLI_STATE_DIR: 'relative/state' }), {
    mode: 'production', officialCapabilities: { authentication: true },
  }), /CONFIG_INVALID/);
  assert.throws(() => loadConfig(credentials({ NETEASE_CLI_STATE_DIR: path.parse(os.tmpdir()).root }), {
    mode: 'production', officialCapabilities: { authentication: true },
  }), /CONFIG_INVALID/);
});

test('Vercel forces the filesystem-backed CLI runtime off without exposing its state path', () => {
  const config = loadConfig(credentials({ VERCEL: '1' }), {
    mode: 'production', officialCapabilities: { authentication: true },
  });

  assert.equal(config.serverlessRuntime, true);
  assert.equal(config.cliEnabled, false);
  assert.equal(config.capabilities.authentication, false);
  assert.equal(JSON.stringify(config).includes(config.readRuntimeConfig().stateDir), false);
});

test('Vercel Blob mode enables only verified capabilities when the private runtime is available', () => {
  const config = loadConfig(credentials({
    NETEASE_CLI_RUNTIME: 'vercel-blob',
    NETEASE_CLI_STATE_DIR: '',
    VERCEL: '1',
  }), {
    mode: 'production',
    runtimeAvailable: true,
    officialCapabilities: { authentication: true, search: false },
  });

  assert.equal(config.serverlessRuntime, true);
  assert.equal(config.cliEnabled, true);
  assert.equal(config.authEnabled, true);
  assert.equal(config.capabilities.authentication, true);
  assert.equal(config.capabilities.search, false);
  assert.deepEqual(config.readRuntimeConfig(), { runtime: 'vercel-blob', stateDir: '' });
  assert.doesNotMatch(JSON.stringify(config), /vercel-blob|BLOB|unit-test-server-key/);
});

test('Vercel Blob mode fails closed outside Vercel, without Blob availability, or with filesystem state', () => {
  const base = {
    NETEASE_CLI_RUNTIME: 'vercel-blob',
    NETEASE_CLI_STATE_DIR: '',
  };
  const outside = loadConfig(credentials(base), {
    mode: 'production', runtimeAvailable: true, officialCapabilities: { authentication: true },
  });
  const missingBlob = loadConfig(credentials({ ...base, VERCEL: '1' }), {
    mode: 'production', runtimeAvailable: false, officialCapabilities: { authentication: true },
  });
  assert.equal(outside.authEnabled, false);
  assert.equal(missingBlob.authEnabled, false);
  assert.throws(() => loadConfig(credentials({ ...base, VERCEL: '1', NETEASE_CLI_STATE_DIR: '/tmp/not-used' }), {
    mode: 'production', runtimeAvailable: true, officialCapabilities: { authentication: true },
  }), /CONFIG_INVALID/);
  assert.throws(() => loadConfig(credentials({ NETEASE_CLI_RUNTIME: 'unknown-runtime' }), {
    mode: 'production', runtimeAvailable: true, officialCapabilities: { authentication: true },
  }), /CONFIG_INVALID/);
});

test('partial credentials, short session secrets, wildcard origins, and non-extension production origins fail closed', () => {
  assert.throws(() => loadConfig(credentials({ NETEASE_PRIVATE_KEY: '' }), { mode: 'production' }), /CONFIG_INVALID/);
  assert.throws(() => loadConfig(credentials({ SESSION_SECRET: 'too-short' }), { mode: 'production' }), /CONFIG_INVALID/);
  assert.throws(() => loadConfig(credentials({ ALLOWED_EXTENSION_ORIGINS: '*' }), { mode: 'production' }), /CONFIG_INVALID/);
  assert.throws(() => loadConfig(credentials({ ALLOWED_EXTENSION_ORIGINS: 'https://example.com' }), { mode: 'production' }), /CONFIG_INVALID/);
});

test('loopback origins are accepted only in explicit development configuration', () => {
  const dev = loadConfig(credentials({ ALLOWED_EXTENSION_ORIGINS: 'http://127.0.0.1:4174' }), {
    mode: 'development', officialCapabilities: { search: true },
  });

  assert.deepEqual(dev.allowedOrigins, ['http://127.0.0.1:4174']);
  assert.equal(dev.capabilities.search, true);
  assert.throws(() => loadConfig(credentials({ ALLOWED_EXTENSION_ORIGINS: 'http://127.0.0.1:4174' }), {
    mode: 'production', officialCapabilities: { search: true },
  }), /CONFIG_INVALID/);
});
