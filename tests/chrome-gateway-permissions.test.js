'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const manifestSource = JSON.parse(fs.readFileSync(path.join(root, 'chrome-extension-src/manifest.json'), 'utf8'));
const {
  createManifestForGateway,
  createProviderConfigSource,
  resolveGatewayBuildConfig,
} = require('../scripts/build-chrome-extension');

test('an unconfigured release has no host access and a truthful disabled provider config', () => {
  const config = resolveGatewayBuildConfig({});
  const manifest = createManifestForGateway(manifestSource, config);
  const source = createProviderConfigSource(config);

  assert.deepEqual(config, {
    development: false,
    enabled: false,
    gatewayConfigured: false,
    gatewayUrl: '',
    gatewayOrigin: '',
    optionalOriginPattern: '',
  });
  assert.equal(manifest.optional_host_permissions, undefined);
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.permissions, undefined);
  assert.match(source, /"gatewayConfigured":false/);
  assert.match(source, /"gatewayUrl":""/);
  assert.doesNotMatch(source, /PRIVATE_KEY|SESSION_SECRET|APP_ID/);
});

test('a production gateway injects exactly one HTTPS optional origin', () => {
  const config = resolveGatewayBuildConfig({ MINERADIO_NETEASE_GATEWAY_URL: 'https://api.example.com/' });
  const manifest = createManifestForGateway(manifestSource, config);

  assert.equal(config.gatewayUrl, 'https://api.example.com');
  assert.equal(config.gatewayOrigin, 'https://api.example.com');
  assert.deepEqual(manifest.optional_host_permissions, ['https://api.example.com/*']);
  assert.equal(manifest.host_permissions, undefined);
});

test('loopback is development-only and release config rejects credentials or unsafe gateway URLs', () => {
  assert.equal(resolveGatewayBuildConfig({
    MINERADIO_CHROME_DEVELOPMENT: '1',
    MINERADIO_NETEASE_GATEWAY_URL: 'http://127.0.0.1:8787',
  }).gatewayOrigin, 'http://127.0.0.1:8787');
  assert.throws(() => resolveGatewayBuildConfig({ MINERADIO_NETEASE_GATEWAY_URL: 'http://127.0.0.1:8787' }), /HTTPS/);
  assert.throws(() => resolveGatewayBuildConfig({
    MINERADIO_CHROME_DEVELOPMENT: '1',
    MINERADIO_NETEASE_GATEWAY_URL: 'http://localhost:8787',
  }), /gateway URL/);
  assert.throws(() => resolveGatewayBuildConfig({ MINERADIO_NETEASE_GATEWAY_URL: 'https://api.example.com/path' }), /origin/);
  assert.throws(() => resolveGatewayBuildConfig({ NETEASE_PRIVATE_KEY: 'must-not-enter-extension' }), /server credential/);
  assert.throws(() => resolveGatewayBuildConfig({ NETEASE_APP_ID: 'also-server-side' }), /server credential/);
});

test('the source manifest declares a service worker but no static network access', () => {
  assert.equal(manifestSource.background.service_worker, 'background.js');
  assert.equal(manifestSource.permissions, undefined);
  assert.equal(manifestSource.host_permissions, undefined);
  assert.equal(manifestSource.optional_host_permissions, undefined);
});
