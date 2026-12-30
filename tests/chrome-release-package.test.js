'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const appRoot = path.resolve(__dirname, '..');
const { sourceInventory } = require('../scripts/package-chrome-release');

function read(relativePath) {
  return fs.readFileSync(path.join(appRoot, relativePath), 'utf8');
}

test('the Chrome-only platform layer requires informed local-data consent before import', () => {
  const source = read('chrome-extension-src/extension-local.js');
  const english = read('chrome-extension-src/i18n/en-US.js');
  const chinese = read('chrome-extension-src/i18n/zh-CN.js');
  assert.match(source, /function ensureLocalDataConsent\(/);
  assert.match(source, /await ensureLocalDataConsent\(\)/);
  assert.match(source, /data-mineradio-consent/);
  assert.match(source, /mineRadioT\('privacy\.disclosure'/);
  assert.match(english, /automatic captions may be inaccurate/i);
  assert.match(chinese, /自动字幕可能不准确/);
});

test('source release inventory excludes NetEase CLI state and credential files', () => {
  const sourceEntries = sourceInventory();
  const forbidden = /(^|\/)(?:credentials\.enc\.json|\.netease_mcp_device\.json|app\.log|netease-sessions|spotify-sessions|spotify-token\.json|spotify-credentials\.json)(?:\/|$)|(^|\/)\.config\/ncm-cli(?:\/|$)|(^|\/)\.env(?!\.example$)(?:\.|$)|(^|\/)\.vercel(?:\/|$)|(^|\/)node_modules(?:\/|$)/i;
  assert.equal(sourceEntries.some((entry) => forbidden.test(entry)), false);
});

