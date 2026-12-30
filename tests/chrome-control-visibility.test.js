'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), 'utf8');
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

test('Chrome keeps the permanent Visuals entry visible in Simple and DIY modes', () => {
  const css = read('chrome-extension-src/extension-local.css');
  const adapter = read('chrome-extension-src/local-only-adapter.js');

  assert.match(adapter, /getElementById\('fx-fab'\)/);
  assert.match(adapter, /toggleFxPanel\(true\)/);
  assert.match(css, /html\.simple-mode-preload body #fx-fab,\s*html body\.simple-mode #fx-fab,\s*html\.diy-mode-preload body #fx-fab,\s*html body\.diy-mode #fx-fab\s*\{[^}]*display:[^;}]*!important/);
});

test('the native-only allowlist exactly matches edition-neutral source markers', () => {
  const contract = JSON.parse(read('chrome-extension-src/visual-control-contract.json'));
  const html = read('public/index.html');
  const hotkeys = read('public/js/modules/07-fx/06-hotkeys.js');
  const source = html + '\n' + hotkeys;
  const css = read('chrome-extension-src/extension-local.css');
  const markers = Array.from(source.matchAll(/data-desktop-only-control="([^"]+)"/g), (match) => match[1]);

  assert.deepEqual([...new Set(markers)].sort(), [...contract.desktopOnlyControls].sort());
  assert.match(css, /html\[data-mineradio-edition="local"\]\s+\[data-desktop-only-control\]\s*\{\s*display:\s*none\s*!important/);
  for (const marker of contract.desktopOnlyControls) {
    assert.match(source, new RegExp(`data-desktop-only-control="${escapeRegex(marker)}"`));
  }
  assert.match(html, /data-desktop-only-control="desktop-lyrics-controls"/);
  assert.match(html, /data-desktop-only-control="t-wallpaperMode"/);
  assert.match(hotkeys, /data-desktop-only-control="global-hotkey-controls"/);
});

test('no browser-compatible visual control is placed inside a native-only wrapper', () => {
  const contract = JSON.parse(read('chrome-extension-src/visual-control-contract.json'));
  const html = read('public/index.html');
  const nativeBlocks = Array.from(html.matchAll(/<[^>]+data-desktop-only-control="[^"]+"[^>]*>[\s\S]*?<\/[^>]+>/g), (match) => match[0]);

  for (const id of Object.values(contract.browserCompatibleControls).flat()) {
    assert.match(html, new RegExp(`id="${escapeRegex(id)}"`), id);
    assert.equal(nativeBlocks.some((block) => new RegExp(`id="${escapeRegex(id)}"`).test(block)), false, `${id} is nested in native-only markup`);
  }
});

test('Visual Console organization cannot move native-only descendants back into Chrome pages', () => {
  const workspace = read('public/js/modules/07-fx/09-console-workspace.js');
  assert.match(workspace, /function fxConsoleNativeOnlyInChrome\(/);
  assert.match(workspace, /fxConsoleNativeOnlyInChrome\(el\)/);
  assert.match(workspace, /fxConsoleNativeOnlyInChrome\(control\)/);
});

test('clean-profile onboarding exposes localized import actions and local-data disclosure', () => {
  const adapter = read('chrome-extension-src/local-only-adapter.js');
  const english = read('chrome-extension-src/i18n/en-US.js');
  const chinese = read('chrome-extension-src/i18n/zh-CN.js');

  assert.match(adapter, /id\s*=\s*'mineradio-local-onboarding'/);
  assert.match(adapter, /data-local-import="audio"/);
  assert.match(adapter, /data-local-import="folder"/);
  assert.match(adapter, /mineRadioT\('library\.importMusic'/);
  assert.match(adapter, /mineRadioT\('library\.importFolder'/);
  assert.match(english, /'library\.importMusic':\s*'Import Music'/);
  assert.match(english, /'library\.importFolder':\s*'Import Folder'/);
  assert.match(english, /Your music stays on this device unless you turn on Google backup/);
  assert.match(chinese, /'library\.importMusic':\s*'导入音乐'/);
  assert.match(chinese, /'library\.importFolder':\s*'导入文件夹'/);
  assert.match(chinese, /'library\.staysLocal':\s*'[^']*Google[^']*'/);
});
