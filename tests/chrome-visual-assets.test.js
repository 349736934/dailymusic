'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const appRoot = path.resolve(__dirname, '..');
const extensionRoot = path.join(appRoot, 'chrome-extension');

function generated(relativePath) {
  return path.join(extensionRoot, relativePath);
}

test('generated Chrome package contains the complete specialized visual subsystems', () => {
  for (const relativePath of [
    'app/sound-terrain-preset.js',
    'app/pulse-grid-preset.js',
    'app/assets/requiem-skull-points.bin',
  ]) {
    assert.equal(fs.existsSync(generated(relativePath)), true, `missing generated visual asset: ${relativePath}`);
  }

  assert.equal(fs.statSync(generated('app/assets/requiem-skull-points.bin')).size, 1060280);
  const runtime = fs.readFileSync(generated('original-runtime.js'), 'utf8');
  assert.match(runtime, /global\.DailyMusicSoundTerrain\s*=/);
  assert.match(runtime, /global\.DailyMusicPulseGrid\s*=/);
});

test('generated scripts and HTML remain safe under the Manifest V3 CSP', () => {
  const manifest = JSON.parse(fs.readFileSync(generated('manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.version, '1.6.2');
  assert.equal(manifest.content_security_policy.extension_pages, "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'; frame-src 'self' https://349736934.github.io");
  assert.deepEqual(manifest.permissions, ['identity']);
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.optional_host_permissions, undefined);
  assert.deepEqual(manifest.oauth2.scopes, ['https://www.googleapis.com/auth/drive.appdata']);

  const executablePaths = [
    'original-runtime.js',
    'inline-handlers.js',
    'extension-local.js',
    'local-only-adapter.js',
    'metadata.bundle.js',
    'local-caption-core.js',
    'local-caption-engine.js',
    'caption-worker.js',
    'app/sound-terrain-preset.js',
    'app/pulse-grid-preset.js',
  ];
  for (const relativePath of executablePaths) {
    const source = fs.readFileSync(generated(relativePath), 'utf8');
    assert.doesNotMatch(source, /\beval\s*\(/, `${relativePath} cannot use eval`);
    assert.doesNotMatch(source, /\bnew\s+Function\s*\(/, `${relativePath} cannot generate code dynamically`);
  }

  for (const relativePath of ['app/index.html', 'privacy.html']) {
    const html = fs.readFileSync(generated(relativePath), 'utf8');
    assert.doesNotMatch(html, /\son[a-z]+\s*=\s*["']/i, `${relativePath} cannot contain executable inline handlers`);
    assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/i, `${relativePath} cannot contain inline scripts`);
  }
});

test('the build validator rejects a generated package with a missing preset subsystem', (t) => {
  const { validateGeneratedExtension } = require('../scripts/build-chrome-extension');
  assert.equal(typeof validateGeneratedExtension, 'function');
  assert.doesNotThrow(() => validateGeneratedExtension(extensionRoot));

  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mineradio-visual-package-'));
  t.after(() => fs.rmSync(temporaryRoot, { recursive: true, force: true }));
  fs.cpSync(extensionRoot, temporaryRoot, { recursive: true });
  fs.rmSync(path.join(temporaryRoot, 'app', 'sound-terrain-preset.js'));
  assert.throws(
    () => validateGeneratedExtension(temporaryRoot),
    /Missing required visual asset: app\/sound-terrain-preset\.js/,
  );
});
