import assert from 'node:assert/strict';
import test from 'node:test';
import { loadConfig } from '../src/config.js';

const EXTENSION_ID = 'abcdefghijklmnopabcdefghijklmnop';
const ORIGIN = `chrome-extension://${EXTENSION_ID}`;
const ENV = Object.freeze({
  SPOTIFY_CLIENT_ID: 'spotify-public-client-id-1234567890',
  SPOTIFY_GATEWAY_ORIGIN: 'https://daily-music-spotify.example',
  SPOTIFY_REDIRECT_URI: `https://${EXTENSION_ID}.chromiumapp.org/spotify`,
  ALLOWED_EXTENSION_ORIGINS: ORIGIN,
  SESSION_SECRET: 'unit-test-session-encryption-key-at-least-32-bytes',
  SPOTIFY_SESSION_RUNTIME: 'vercel-blob',
  BLOB_READ_WRITE_TOKEN: 'unit-test-presence-only',
  VERCEL: '1',
});

test('an unconfigured gateway is truthful and all capabilities are false', () => {
  const config = loadConfig({}, { mode: 'production' });
  assert.equal(config.providerConfigured, false);
  assert.deepEqual(config.allowedOrigins, []);
  assert.equal(Object.values(config.capabilities).every((value) => value === false), true);
});

test('complete production configuration enables only explicitly verified read-only capabilities', () => {
  const staged = loadConfig(ENV, { mode: 'production', storageAvailable: true });
  const verified = loadConfig({ ...ENV, SPOTIFY_VERIFIED_READ_ONLY: '1' }, { mode: 'production', storageAvailable: true });
  assert.equal(staged.providerConfigured, true);
  assert.equal(Object.values(staged.capabilities).every((value) => value === false), true);
  assert.equal(verified.capabilities.authentication, true);
  assert.equal(verified.capabilities.search, true);
  assert.equal(verified.capabilities.savedTracks, true);
  assert.equal(verified.capabilities.playback, false);
  assert.equal(verified.capabilities.lyrics, false);
});

test('configuration fails closed for unsafe origins, redirect mismatch, partial values, or secrets', () => {
  assert.throws(() => loadConfig({ ...ENV, SPOTIFY_CLIENT_ID: '' }, { mode: 'production', storageAvailable: true }), /CONFIG_INVALID/);
  assert.throws(() => loadConfig({ ...ENV, ALLOWED_EXTENSION_ORIGINS: '*' }, { mode: 'production', storageAvailable: true }), /CONFIG_INVALID/);
  assert.throws(() => loadConfig({ ...ENV, SPOTIFY_GATEWAY_ORIGIN: 'http://daily-music.example' }, { mode: 'production', storageAvailable: true }), /CONFIG_INVALID/);
  assert.throws(() => loadConfig({ ...ENV, SPOTIFY_REDIRECT_URI: 'https://wrong.chromiumapp.org/spotify' }, { mode: 'production', storageAvailable: true }), /CONFIG_INVALID/);
  assert.throws(() => loadConfig({ ...ENV, SPOTIFY_CLIENT_SECRET: 'must-never-exist' }, { mode: 'production', storageAvailable: true }), /CONFIG_INVALID/);
  assert.throws(() => loadConfig({ ...ENV, SPOTIFY_SCOPES: 'streaming' }, { mode: 'production', storageAvailable: true }), /CONFIG_INVALID/);
});

test('server values are non-enumerable and never serialize', () => {
  const config = loadConfig(ENV, { mode: 'production', storageAvailable: true });
  const serialized = JSON.stringify(config);
  assert.doesNotMatch(serialized, /unit-test-session-encryption|BLOB|presence-only/);
  assert.equal(Object.keys(config).includes('readServerConfig'), false);
  assert.equal(config.readServerConfig().clientId, ENV.SPOTIFY_CLIENT_ID);
});
