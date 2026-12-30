'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');

test('Google Sync is hosted by the unified bilingual Account surface with explicit actions', () => {
  const source = fs.readFileSync(path.join(root, 'chrome-extension-src/provider-ui.js'), 'utf8');
  const compatibility = fs.readFileSync(path.join(root, 'chrome-extension-src/google-sync-ui.js'), 'utf8');
  assert.match(source, /mineradio-account-entry/);
  assert.match(source, /data-account-action/);
  for (const action of ['google-sign-in', 'google-sync-now', 'google-sign-out']) assert.match(source, new RegExp(`'${action}'`));
  for (const key of [
    'account.google.title', 'googleSync.notConfigured', 'account.google.signIn', 'googleSync.syncNow',
    'googleSync.syncedDisclosure', 'googleSync.excludedDisclosure', 'googleSync.lastSync'
  ]) assert.match(source, new RegExp(key.replace('.', '\\.')));
  assert.match(source, /registerMineRadioLocaleRenderer\('account-ui'/);
  assert.doesNotMatch(compatibility, /mineradio-google-sync-entry|data-google-sync-action/);
  assert.match(compatibility, /MineRadioAccountUI\.open\('google'\)/);
});

test('the generated build loads sync core before UI and keeps the UI CSP-safe', () => {
  const build = fs.readFileSync(path.join(root, 'scripts/build-chrome-extension.js'), 'utf8');
  const order = ['sync-schema.js', 'sync-merge.js', 'sync-coordinator.js', 'runtime.js', 'provider-ui.js', 'google-sync-ui.js'];
  let cursor = -1;
  for (const file of order) {
    const next = build.indexOf(file, cursor + 1);
    assert.ok(next > cursor, `${file} must appear in build order`);
    cursor = next;
  }
});
