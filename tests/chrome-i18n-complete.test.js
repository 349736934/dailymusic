'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const audit = require('../scripts/audit-chrome-i18n.js');

test('complete Chrome i18n inventory covers every reachable first-party source', () => {
  const report = audit.auditChromeI18n({ root });
  assert.equal(report.ok, true, JSON.stringify(report.errors, null, 2));
  assert.ok(report.sourceFileCount >= 100, `only ${report.sourceFileCount} sources were audited`);
  assert.ok(report.translationKeyCount >= 250, `only ${report.translationKeyCount} keys were audited`);
  assert.deepEqual(report.missing.enUS, []);
  assert.deepEqual(report.missing.zhCN, []);
  assert.deepEqual(report.englishCjk, []);
  assert.equal(report.dictionaryParity, true);
  assert.ok(report.sharedChineseFallbacks.count > 0, 'desktop-safe Chinese fallbacks were not inventoried');
  assert.ok(report.sharedChineseFallbacks.locations.every((entry) => entry.file && entry.line > 0 && entry.reason));
});

test('complete audit includes static HTML, dynamic caption UI, and every Visual Console tab', () => {
  const report = audit.auditChromeI18n({ root });
  assert.equal(report.coverage.staticHtml, true);
  assert.equal(report.coverage.dynamicJavaScript, true);
  assert.equal(report.coverage.captionUi, true);
  assert.deepEqual(report.coverage.visualTabs, ['home', 'interface', 'lyrics', 'motion', 'shelf', 'system']);
  assert.equal(report.usesMutationObserver, false);
});
