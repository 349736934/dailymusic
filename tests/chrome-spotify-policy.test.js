'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const manifest = JSON.parse(read('chrome-extension-src/manifest.json'));
const build = require('../scripts/build-chrome-extension');

function extensionId(key) {
  const digest = crypto.createHash('sha256').update(Buffer.from(key, 'base64')).digest().subarray(0, 16);
  return [...digest].map((byte) => 'abcdefghijklmnop'[byte >> 4] + 'abcdefghijklmnop'[byte & 15]).join('');
}

test('production manifest key pins the exact Spotify Chrome Identity callback', () => {
  const id = extensionId(require('../chrome-extension-src/release-config.json').extensionPublicKey);
  assert.equal(id, 'ebedknclnfgfbfdbcefeaoebaaokffah');
  assert.equal(`https://${id}.chromiumapp.org/spotify`, 'https://ebedknclnfgfbfdbcefeaoebaaokffah.chromiumapp.org/spotify');
  assert.match(read('docs/SPOTIFY_GATEWAY_DEPLOYMENT.md'), new RegExp(id));
});

test('Spotify configuration adds only identity and its exact optional gateway origin', () => {
  const providers = build.resolveProviderBuildConfig({ MINERADIO_SPOTIFY_GATEWAY_URL: 'https://spotify-gateway.example' });
  const noGoogle = build.resolveGoogleBuildConfig({});
  const built = build.createManifestForBuild(manifest, providers, noGoogle);
  assert.deepEqual(built.permissions, ['identity']);
  assert.equal(built.permissions.includes('identity.email'), false);
  assert.deepEqual(built.optional_host_permissions, ['https://spotify-gateway.example/*']);
  assert.equal(built.host_permissions, undefined);

  const unconfigured = build.createManifestForBuild(manifest, build.resolveProviderBuildConfig({}), noGoogle);
  assert.equal(unconfigured.permissions, undefined);
  assert.equal(unconfigured.optional_host_permissions, undefined);
});

test('Google Sync and Spotify share identity without weakening Google scope', () => {
  const providers = build.resolveProviderBuildConfig({ MINERADIO_SPOTIFY_GATEWAY_URL: 'https://spotify-gateway.example' });
  const google = build.resolveGoogleBuildConfig({ MINERADIO_GOOGLE_OAUTH_CLIENT_ID: '123456789-example.apps.googleusercontent.com' });
  const built = build.createManifestForBuild(manifest, providers, google);
  assert.deepEqual(built.permissions, ['identity']);
  assert.equal(built.host_permissions, undefined);
  assert.deepEqual(built.oauth2.scopes, ['https://www.googleapis.com/auth/drive.appdata']);
});

test('Spotify source has no playback, lyric, write, storage-token, SDK, or remote-script path', () => {
  const source = [
    read('chrome-extension-src/providers/spotify-music-provider.js'),
    read('chrome-extension-src/providers/background-provider-routes.js'),
    read('chrome-extension-src/background.js'),
  ].join('\n');
  assert.doesNotMatch(source, /api\.spotify\.com|sdk\.scdn\.co|WebPlayback|chrome\.storage|localStorage.*spotify|SPOTIFY_CLIENT_SECRET|accessToken|refreshToken/i);
  assert.doesNotMatch(read('chrome-extension-src/providers/spotify-music-provider.js'), /fetch\s*\(|XMLHttpRequest|WebSocket|createElement\(['"]script/i);
  assert.match(source, /mode:\s*['"]unavailable['"]/);
});

test('Spotify bilingual UI copy is complete and does not translate user content', () => {
  function dictionary(file, locale) {
    const window = {};
    vm.runInNewContext(read(file), { window });
    return window.MineRadioMessages[locale];
  }
  const english = dictionary('chrome-extension-src/i18n/en-US.js', 'en-US');
  const chinese = dictionary('chrome-extension-src/i18n/zh-CN.js', 'zh-CN');
  assert.deepEqual(Object.keys(english).sort(), Object.keys(chinese).sort());
  for (const key of ['providers.spotify.name', 'providers.spotify.description', 'providers.spotify.connect', 'providers.spotify.permissionDisclosure', 'providers.spotify.playbackUnavailable']) {
    assert.ok(english[key], `missing English ${key}`);
    assert.ok(chinese[key], `missing Chinese ${key}`);
  }
  for (const userValue of ['用户 Song', '用户 Display', '我的 Playlist']) assert.equal(Object.hasOwn(english, userValue), false);
});
