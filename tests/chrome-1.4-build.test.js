'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const {
  createManifestForGateway,
  resolveGatewayBuildConfig,
  transformChromeSplash,
  validateGeneratedExtension,
} = require('../scripts/build-chrome-extension');

const root = path.resolve(__dirname, '..');
const generatedRoot = path.join(root, 'chrome-extension');

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), 'utf8');
}

test('Chrome build brands the entry experience as Daily Music without changing desktop markup', () => {
  const desktopHtml = read('public/index.html');
  const chromeHtml = transformChromeSplash(desktopHtml);

  assert.match(desktopHtml, /id="splash-wordmark" aria-label="Mineradio"/);
  assert.match(desktopHtml, /<span class="splash-word-mine">Mine<\/span>/);
  assert.match(chromeHtml, /id="splash-wordmark" aria-label="Daily Music"/);
  assert.match(chromeHtml, /<span class="splash-word-mine">Daily<\/span>/);
  assert.match(chromeHtml, /class="splash-word-radio" aria-label="Music">Mus/);
  assert.match(chromeHtml, /data-i18n="splash\.enter">Click to enter<\/div>/);
  assert.doesNotMatch(chromeHtml, /aria-label="Mineradio"|>Mine<\/span>|>点击进入<\/div>/);
});

test('production provider permission is exact, optional, HTTPS-only, and has no unrelated provider hosts', () => {
  const sourceManifest = JSON.parse(read('chrome-extension-src/manifest.json'));
  const config = resolveGatewayBuildConfig({
    MINERADIO_NETEASE_GATEWAY_URL: 'https://gateway.example.test',
  });
  const manifest = createManifestForGateway(sourceManifest, config);
  assert.deepEqual(manifest.optional_host_permissions, ['https://gateway.example.test/*']);
  assert.equal(Object.hasOwn(manifest, 'host_permissions'), false);
  assert.equal(Object.hasOwn(manifest, 'permissions'), false);
  assert.doesNotMatch(JSON.stringify(manifest), /spotify|qishui|music\.163\.com/i);

  assert.throws(
    () => resolveGatewayBuildConfig({ MINERADIO_NETEASE_GATEWAY_URL: 'http://gateway.example.test' }),
    /must use HTTPS/,
  );
  assert.throws(
    () => resolveGatewayBuildConfig({ MINERADIO_NETEASE_GATEWAY_URL: 'http://127.0.0.1:8787' }),
    /must use HTTPS/,
  );
});

test('generated extension contains no release-secret or remote-code artifacts', () => {
  const files = [];
  function visit(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const absolutePath = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(absolutePath);
      else files.push(absolutePath);
    }
  }
  visit(generatedRoot);
  assert.equal(files.some((file) => /\.map$/i.test(file)), false, 'source map entered generated extension');
  const readable = [
    'manifest.json',
    'provider-config.js',
    'background.js',
    'provider-integration.js',
    'provider-ui.js',
    'providers/models.js',
    'providers/music-provider.js',
    'providers/local-music-provider.js',
    'providers/gateway-client.js',
    'providers/background-provider-routes.js',
    'providers/netease-music-provider.js',
    'providers/spotify-music-provider.js',
    'providers/qishui-music-provider.js',
  ].map((relativePath) => path.join(generatedRoot, relativePath));
  const text = readable.map((file) => fs.readFileSync(file, 'utf8')).join('\n');
  assert.doesNotMatch(text, /-----BEGIN [A-Z ]*PRIVATE KEY-----/);
  assert.doesNotMatch(text, /Bearer\s+[A-Za-z0-9._~+\/-]{16,}/i);
  assert.doesNotMatch(text, /NeteaseCloudMusicApi|music\.163\.com|qishui\.com|api\.spotify\.com|sdk\.scdn\.co/i);
  assert.doesNotMatch(text, /sourceMappingURL\s*=/i);
});

test('generated validation rejects a broad optional host permission', () => {
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mineradio-build-mutation-'));
  try {
    fs.cpSync(generatedRoot, temporaryRoot, { recursive: true });
    const manifestPath = path.join(temporaryRoot, 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    manifest.optional_host_permissions = ['https://*/*'];
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    assert.throws(() => validateGeneratedExtension(temporaryRoot), /optional gateway permission/i);
  } finally {
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  }
});
