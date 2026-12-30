'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');

test('1.5 Qishui remains zero-network and online lyrics are provider-authorized', () => {
  const qishui = [
    read('chrome-extension-src/providers/qishui-music-provider.js'),
    read('chrome-extension/providers/qishui-music-provider.js'),
  ].join('\n');
  assert.doesNotMatch(qishui, /fetch\s*\(|XMLHttpRequest|WebSocket|https?:\/\//i);
  assert.match(qishui, /network[^\n]*false|zero-network/i);
  assert.match(qishui, /blocked_by_provider/);
  assert.doesNotMatch(qishui, /douyin|passport|spade_a|AES-?CTR|a_bogus|msToken|entitlementBypass|cookie|secret/i);
  const lyrics = [read('chrome-extension-src/lyrics/lyrics-provider.js'), read('chrome-extension-src/lyrics/runtime.js')].join('\n');
  assert.match(lyrics, /qishui/i);
  assert.match(lyrics, /authenticated|capabilit/i);
  assert.doesNotMatch(lyrics, /google\.(?:com|ca)|genius\.com|musixmatch|azlyrics/i);
});

test('QQ is a capability-false provider with no private transport in source or generated output', () => {
  const source = [
    read('chrome-extension-src/providers/qq-music-provider.js'),
    read('chrome-extension/providers/qq-music-provider.js'),
  ].join('\n');
  assert.match(source, /blocked_by_provider/);
  assert.match(source, /networkEnabled:\s*false/);
  assert.doesNotMatch(source, /https?:\/\/|qq\.com|musicu|vkey|g_tk|vipProbe|cookie|fetch\s*\(|XMLHttpRequest|WebSocket/i);
});

test('1.5 release inputs contain no embedded credential material', () => {
  const files = [
    'chrome-extension-src/manifest.json', 'chrome-extension-src/background.js',
    'chrome-extension-src/google-sync/drive-client.js',
    'chrome-extension-src/google-sync/background-controller.js',
    'chrome-extension-src/providers/netease-music-provider.js',
  ];
  const source = files.map(read).join('\n');
  assert.doesNotMatch(source, /-----BEGIN [A-Z ]*PRIVATE KEY-----/);
  assert.doesNotMatch(source, /client_secret\s*[:=]\s*['"][^'"]+/i);
  assert.doesNotMatch(source, /(?:access|refresh)[_-]?token\s*[:=]\s*['"][A-Za-z0-9._~+\/-]{12,}/i);
  assert.doesNotMatch(source, /Bearer\s+[A-Za-z0-9._~+\/-]{16,}/i);
});

test('1.5 Chrome and gateway release paths use only the official NetEase CLI boundary', () => {
  const gatewayPackage = JSON.parse(read('netease-gateway/package.json'));
  assert.equal(gatewayPackage.dependencies['@music163/ncm-cli'], '0.1.7');
  assert.equal(Object.keys(gatewayPackage.dependencies).some((name) => /NeteaseCloudMusicApi/i.test(name)), false);

  const chromeInputs = [
    'chrome-extension-src/providers/netease-music-provider.js',
    'chrome-extension-src/background.js',
  ].map(read).join('\n');
  const gatewayInputs = [
    'netease-gateway/src/ncm-cli-runner.js',
    'netease-gateway/src/ncm-cli-transport.js',
  ].map(read).join('\n');
  assert.doesNotMatch(`${chromeInputs}\n${gatewayInputs}`, /NeteaseCloudMusicApi|\/(?:weapi|eapi)\b/i);
  assert.doesNotMatch(chromeInputs, /credentials\.enc\.json|\.netease_mcp_device\.json|NETEASE_PRIVATE_KEY\s*[:=]\s*['"][^'"]+/i);
  assert.doesNotMatch(gatewayInputs, /credentials\.enc\.json|NETEASE_PRIVATE_KEY\s*[:=]\s*['"][^'"]+/i);
  assert.match(gatewayInputs, /path\.resolve\(cwd, '\.netease_mcp_device\.json'\)/);
  assert.match(gatewayInputs, /writeFileSync\(destination,[\s\S]*flag:\s*'wx',[\s\S]*mode:\s*0o600/);
});
