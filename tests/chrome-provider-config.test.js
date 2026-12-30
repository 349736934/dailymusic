'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const sourceManifest = JSON.parse(fs.readFileSync(path.join(root, 'chrome-extension-src/manifest.json'), 'utf8'));
const build = require('../scripts/build-chrome-extension');

test('unconfigured provider map is truthful and permission-free', () => {
  const config = build.resolveProviderBuildConfig({});
  const manifest = build.createManifestForProviders(sourceManifest, config);

  assert.equal(config.development, false);
  assert.deepEqual(Object.keys(config.providers), ['netease', 'spotify', 'qq', 'qishui']);
  for (const provider of Object.values(config.providers)) {
    assert.equal(provider.enabled, false);
    assert.equal(provider.gatewayConfigured, false);
    assert.equal(provider.gatewayUrl, '');
    assert.equal(provider.optionalOriginPattern, '');
  }
  assert.equal(manifest.optional_host_permissions, undefined);
  assert.equal(manifest.host_permissions, undefined);
});

test('configured providers produce only exact sorted optional HTTPS origins', () => {
  const config = build.resolveProviderBuildConfig({
    MINERADIO_NETEASE_GATEWAY_URL: 'https://z-provider.example/',
    MINERADIO_SPOTIFY_GATEWAY_URL: 'https://a-provider.example',
  });
  const manifest = build.createManifestForProviders(sourceManifest, config);

  assert.equal(config.providers.netease.gatewayUrl, 'https://z-provider.example');
  assert.equal(config.providers.spotify.gatewayUrl, 'https://a-provider.example');
  assert.deepEqual(manifest.optional_host_permissions, [
    'https://a-provider.example/*',
    'https://z-provider.example/*',
  ]);
  assert.equal(config.providers.qq.gatewayConfigured, false);
  assert.equal(config.providers.qishui.gatewayConfigured, false);
});

test('unsafe origins, forbidden provider configuration, and credentials fail closed', () => {
  for (const unsafe of [
    'http://api.example.com',
    'https://user:pass@api.example.com',
    'https://api.example.com/path',
    'https://api.example.com?query=1',
    'https://api.example.com/#fragment',
  ]) {
    assert.throws(() => build.resolveProviderBuildConfig({ MINERADIO_SPOTIFY_GATEWAY_URL: unsafe }), /gateway URL|HTTPS|origin/i);
  }
  assert.throws(() => build.resolveProviderBuildConfig({ MINERADIO_QISHUI_GATEWAY_URL: 'https://qishui.example' }), /not approved|zero-network/i);
  assert.throws(() => build.resolveProviderBuildConfig({ MINERADIO_QQ_GATEWAY_URL: 'https://qq.example' }), /not approved|zero-network/i);
  assert.throws(() => build.resolveProviderBuildConfig({ SPOTIFY_CLIENT_SECRET: 'must-not-enter-extension' }), /credential|secret/i);
  assert.throws(() => build.resolveProviderBuildConfig({ NETEASE_PRIVATE_KEY: 'must-not-enter-extension' }), /credential|secret/i);
});

test('generated public provider config has a frozen map and legacy NetEase alias without credentials', () => {
  const config = build.resolveProviderBuildConfig({ MINERADIO_NETEASE_GATEWAY_URL: 'https://api.example.com' });
  const source = build.createProviderConfigSource(config);
  const context = vm.createContext({ Object });
  vm.runInContext(source, context);

  assert.equal(context.MineRadioProviderConfig.providers.netease.gatewayConfigured, true);
  assert.equal(context.MineRadioProviderConfig.netease, context.MineRadioProviderConfig.providers.netease);
  assert.equal(context.MineRadioProviderConfig.providers.qishui.networkEnabled, false);
  assert.equal(context.MineRadioProviderConfig.providers.qq.networkEnabled, false);
  assert.doesNotMatch(source, /PRIVATE_KEY|CLIENT_SECRET|ACCESS_TOKEN|REFRESH_TOKEN|SESSION_SECRET/);
});
