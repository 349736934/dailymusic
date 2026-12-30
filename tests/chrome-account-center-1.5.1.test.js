'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const build = require('../scripts/build-chrome-extension');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

function dictionary(file, locale) {
  const window = {};
  vm.runInNewContext(read(file), { window });
  return window.MineRadioMessages[locale];
}

test('the Account entry opens the Mac-style provider-to-hub node graph', () => {
  const source = read('chrome-extension-src/provider-ui.js');
  const legacyGoogle = read('chrome-extension-src/google-sync-ui.js');
  const css = read('chrome-extension-src/extension-local.css');

  assert.match(source, /mineradio-account-entry/);
  assert.match(source, /mineradio-account-modal/);
  assert.match(source, /login-node-graph/);
  assert.match(source, /login-node-providers/);
  assert.match(source, /login-node-hub/);
  assert.match(source, /login-auth-drawer/);
  assert.match(source, /data-login-provider-output/);
  assert.match(source, /data-login-mr-target/);
  assert.match(source, /MineRadioGoogleSyncRuntimeModule/);
  assert.doesNotMatch(source, /mineradio-provider-entry/);
  assert.doesNotMatch(legacyGoogle, /mineradio-google-sync-entry/);
  assert.match(css, /\.login-node-graph\s*\{[^}]*grid-template-columns/s);
  assert.match(css, /#mineradio-account-modal\s+\[data-login-provider\]\s*\{[^}]*display:\s*grid\s*!important/s);
  assert.match(css, /#mineradio-account-modal\s+\.login-provider-node\s*\{[^}]*grid-template-columns:\s*35px\s+minmax\(0,\s*1fr\)\s+auto/s);
  assert.match(css, /@media \(max-width: 760px\)[\s\S]*\.login-node-graph/);
  assert.match(css, /@media \(max-width: 760px\)[\s\S]*#mineradio-account-modal\s+\.login-node-graph\s*\{[^}]*width:\s*calc\(100%\s*-\s*40px\)/s);
});

test('the account center keeps Google functional and derives music accounts from provider descriptors', () => {
  const source = read('chrome-extension-src/provider-ui.js');
  assert.match(source, /registry\.listDescriptors\(\)/);
  for (const action of ['google-sign-in', 'google-sync-now', 'google-sign-out']) {
    assert.match(source, new RegExp(`'${action}'`));
  }
  assert.match(source, /PRESENTATION_ONLY/);
  assert.match(source, /connectProvider/);
  assert.doesNotMatch(source, /fetch\s*\(|XMLHttpRequest|WebSocket/);
});

test('disabled providers are capability-gated and cannot request permission from the UI', () => {
  const source = read('chrome-extension-src/provider-ui.js');
  assert.match(source, /canLogin|authentication/);
  assert.match(source, /blocked_by_provider|coming_soon/);
  assert.doesNotMatch(source, /registry\.register\([^)]*(?:kugou|qq)/i);
  assert.doesNotMatch(source, /chrome\.permissions\.request[^\n]*(?:qishui|kugou|qq)/i);
});

test('account-center copy has exact English and Simplified Chinese parity', () => {
  const english = dictionary('chrome-extension-src/i18n/en-US.js', 'en-US');
  const chinese = dictionary('chrome-extension-src/i18n/zh-CN.js', 'zh-CN');
  assert.deepEqual(Object.keys(english).sort(), Object.keys(chinese).sort());
  for (const key of [
    'account.open', 'account.title', 'account.heroTitle', 'account.heroBody',
    'account.localWithoutLogin', 'account.selectProvider', 'account.google.title',
    'account.google.signIn', 'account.providers.netease', 'account.providers.qishui',
    'account.providers.kugou', 'account.providers.qq', 'account.comingSoon',
    'account.connectionsTitle', 'account.connectionsBody',
  ]) {
    assert.ok(english[key], `missing English ${key}`);
    assert.ok(chinese[key], `missing Chinese ${key}`);
  }
});

test('1.5.1 account locale refresh is narrow and cannot reset playback or visual state', () => {
  const source = read('chrome-extension-src/provider-ui.js');
  const match = /registerMineRadioLocaleRenderer\('account-ui',\s*function\s*\(\)\s*\{([\s\S]*?)\}\);/.exec(source);
  assert.ok(match, 'missing narrow account locale renderer');
  assert.match(match[1], /render\(\)/);
  assert.doesNotMatch(match[1], /play\(|pause\(|initialize|setActive|playQueueAt|currentTime|fx\.|audio/);
});

test('the build gate rejects legacy Account branding and provider order', () => {
  const source = read('chrome-extension-src/provider-ui.js');
  const report = build.validateAccountPresentation(source);

  assert.equal(report.logo, 'DM');
  assert.equal(report.wordmark, 'DAILY MUSIC');
  assert.deepEqual(report.primaryProviderIds, ['netease', 'qishui', 'qq', 'kugou']);
  assert.throws(() => build.validateAccountPresentation(source.replace("'mineradio-account-logo', 'DM'", "'mineradio-account-logo', 'MR'")), /Daily Music Account logo/);
  assert.throws(() => build.validateAccountPresentation(source.replace("'login-node-orb', 'DM'", "'login-node-orb', 'MR'")), /Daily Music Account hub/);
  assert.throws(() => build.validateAccountPresentation(source.replace("'netease', 'qishui', 'qq', 'kugou'", "'netease', 'qq', 'qishui', 'kugou'")), /provider order/);
  assert.throws(() => build.validateAccountPresentation(source.replace("make('div', 'login-node-graph')", "make('div', 'legacy-account-layout')")), /node graph/);
});
