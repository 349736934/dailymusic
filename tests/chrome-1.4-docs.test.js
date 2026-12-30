'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), 'utf8');
}

test('NetEase deployment guide contains the complete credential-to-rotation sequence', () => {
  const guide = read('docs/NETEASE_GATEWAY_DEPLOYMENT.md');
  const requiredSteps = [
    /## 1\. Register.*NetEase/i,
    /## 2\. Obtain.*credentials/i,
    /## 3\. Confirm.*scopes/i,
    /## 4\. Configure.*appId/i,
    /## 5\. Configure.*privateKey/i,
    /## 6\. Deploy.*gateway/i,
    /## 7\. Obtain.*HTTPS URL/i,
    /## 8\. Configure.*(?:Daily Music|MineRadio)/i,
    /## 9\. Test.*authentication/i,
    /## 10\. Rotate.*revoke/i,
  ];
  for (const pattern of requiredSteps) assert.match(guide, pattern);
  for (const variable of [
    'NETEASE_APP_ID',
    'NETEASE_PRIVATE_KEY',
    'ALLOWED_EXTENSION_ORIGINS',
    'SESSION_SECRET',
  ]) {
    assert.match(guide, new RegExp(`\\b${variable}\\b`));
  }
  assert.match(guide, /@music163\/ncm-cli[\s\S]*0\.1\.7/i);
  assert.match(guide, /private Blob/i);
  assert.match(guide, /AES-256-GCM/i);
  assert.match(guide, /missing prerequisite[\s\S]*fails closed/i);
  assert.match(guide, /\bNETEASE_CLI_RUNTIME\b/);
  assert.match(guide, /\bNETEASE_CLI_STATE_DIR\b/);
  assert.match(guide, /\bBLOB_STORE_ID\b/);
  assert.match(guide, /MINERADIO_NETEASE_GATEWAY_URL/);
  assert.match(guide, /NETEASE_PRIVATE_KEY[\s\S]*never[\s\S]*(?:extension|browser)/i);
  assert.match(guide, /full-track playback[\s\S]*(?:disabled|unavailable)/i);
});

test('reviewed extension documents contain no credential examples that resemble secrets', () => {
  const text = [
    read('docs/NETEASE_GATEWAY_DEPLOYMENT.md'),
    read('README.md'),
    read('docs/history-1.5/STORE_LISTING.md'),
    read('chrome-extension-src/privacy.html'),
  ].join('\n');
  assert.doesNotMatch(text, /-----BEGIN [A-Z ]*PRIVATE KEY-----/);
  assert.doesNotMatch(text, /Bearer\s+[A-Za-z0-9._~+\/-]{16,}/i);
  assert.doesNotMatch(text, /(?:^|\s)Cookie:\s*[^\s<]{12,}/i);
});
