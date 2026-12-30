'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const {
  createManifestForBuild,
  createGoogleSyncConfigSource,
  resolveGatewayBuildConfig,
  resolveGoogleBuildConfig,
} = require('../scripts/build-chrome-extension');

const manifest = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../chrome-extension-src/manifest.json'), 'utf8'));
const fakeGoogleClientId = '123456789012-' + 'abcdefghijklmnopqrstuvwxyz' + '.apps.googleusercontent.com';

function extensionIdFromManifestKey(key) {
  const digest = crypto.createHash('sha256').update(Buffer.from(String(key || ''), 'base64')).digest();
  return Array.from(digest.subarray(0, 16), (byte) => String.fromCharCode(97 + (byte >> 4), 97 + (byte & 15))).join('');
}

test('development builds retain the published extension ID required by OAuth and the gateway allowlist', () => {
  assert.equal(extensionIdFromManifestKey(require('../chrome-extension-src/release-config.json').extensionPublicKey), 'ebedknclnfgfbfdbcefeaoebaaokffah');
});

test('unconfigured Google sync adds no identity, OAuth, or Google host access', () => {
  const google = resolveGoogleBuildConfig({});
  const output = createManifestForBuild(manifest, resolveGatewayBuildConfig({}), google);
  assert.equal(google.enabled, false);
  assert.equal(output.oauth2, undefined);
  assert.equal(output.permissions, undefined);
  assert.equal(output.host_permissions, undefined);
  assert.match(createGoogleSyncConfigSource(google), /"clientConfigured":false/);
});

test('configured Google sync uses only extension identity and Drive appData', () => {
  const clientId = fakeGoogleClientId;
  const google = resolveGoogleBuildConfig({ MINERADIO_GOOGLE_OAUTH_CLIENT_ID: clientId });
  const output = createManifestForBuild(manifest, resolveGatewayBuildConfig({}), google);
  assert.deepEqual(output.permissions, ['identity']);
  assert.equal(output.host_permissions, undefined);
  assert.equal(output.optional_host_permissions, undefined);
  assert.deepEqual(output.oauth2, {
    client_id: clientId,
    scopes: ['https://www.googleapis.com/auth/drive.appdata'],
  });
  assert.doesNotMatch(JSON.stringify(output), /client_secret|refresh_token|access_token/i);
});

test('Google build rejects malformed clients and every secret-bearing input', () => {
  assert.throws(() => resolveGoogleBuildConfig({ MINERADIO_GOOGLE_OAUTH_CLIENT_ID: 'web-client.example' }), /Chrome Extension OAuth client ID/);
  for (const name of ['GOOGLE_CLIENT_SECRET', 'GOOGLE_REFRESH_TOKEN', 'GOOGLE_ACCESS_TOKEN', 'GOOGLE_API_KEY']) {
    assert.throws(() => resolveGoogleBuildConfig({ [name]: 'forbidden' }), new RegExp(name));
  }
});
