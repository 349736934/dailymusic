'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const build = require('../scripts/build-chrome-extension');

const root = path.resolve(__dirname, '..');

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), 'utf8'));
}

test('Manifest V3 metadata resolves through complete English and Simplified Chinese locales', () => {
  const manifest = readJson('chrome-extension-src/manifest.json');
  const english = readJson('chrome-extension-src/_locales/en/messages.json');
  const chinese = readJson('chrome-extension-src/_locales/zh_CN/messages.json');
  assert.equal(manifest.default_locale, 'en');
  assert.equal(manifest.name, '__MSG_extensionName__');
  assert.equal(manifest.description, '__MSG_extensionDescription__');
  assert.equal(manifest.action.default_title, '__MSG_actionTitle__');
  assert.equal(manifest.commands['open-player'].description, '__MSG_commandDescription__');
  assert.equal(manifest.permissions, undefined);
  assert.equal(manifest.host_permissions, undefined);
  assert.deepEqual(Object.keys(english).sort(), Object.keys(chinese).sort());
  for (const key of ['extensionName', 'extensionShortName', 'extensionDescription', 'actionTitle', 'commandDescription']) {
    assert.equal(typeof english[key].message, 'string', `missing English manifest message ${key}`);
    assert.equal(typeof chinese[key].message, 'string', `missing Chinese manifest message ${key}`);
    assert.notEqual(english[key].message.trim(), '');
    assert.notEqual(chinese[key].message.trim(), '');
  }
});

test('generated extension carries exact localized manifest resources', () => {
  const sourceManifest = readJson('chrome-extension-src/manifest.json');
  const expectedManifest = build.createManifestForBuild(
    sourceManifest,
    build.resolveGatewayBuildConfig({}),
    build.resolveGoogleBuildConfig({
      MINERADIO_GOOGLE_OAUTH_CLIENT_ID: '709445386632-h9rele4oc2jbhed5nb9im9nojm7pd6ie.apps.googleusercontent.com',
    }),
  );
  assert.deepEqual(readJson('chrome-extension/manifest.json'), expectedManifest);

  for (const relativePath of [
    '_locales/en/messages.json',
    '_locales/zh_CN/messages.json',
    'i18n/en-US.js',
    'i18n/zh-CN.js',
    'i18n/i18n.js',
  ]) {
    const sourcePath = relativePath.startsWith('_locales/') || relativePath.startsWith('i18n/')
      ? path.join(root, 'chrome-extension-src', relativePath)
      : path.join(root, 'chrome-extension-src', relativePath);
    const generatedPath = path.join(root, 'chrome-extension', relativePath);
    assert.equal(fs.readFileSync(generatedPath, 'utf8'), fs.readFileSync(sourcePath, 'utf8'), `${relativePath} drifted from source`);
  }
});
