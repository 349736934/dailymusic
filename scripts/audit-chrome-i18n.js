#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function walk(root, relativePath) {
  const absolute = path.join(root, relativePath);
  return fs.readdirSync(absolute, { withFileTypes: true }).flatMap((entry) => {
    const child = path.join(relativePath, entry.name);
    if (entry.isDirectory()) return walk(root, child);
    return /\.(?:html|js|mjs)$/.test(entry.name) ? [child] : [];
  });
}

function loadDictionary(root, locale) {
  const context = { window: {} };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(root, 'chrome-extension-src', 'i18n', `${locale}.js`), 'utf8'), context);
  return context.window.MineRadioMessages[locale];
}

function literalKeys(source) {
  const keys = new Set();
  const patterns = [
    /mineRadioT\(\s*['"]([^'"]+)['"]\s*[,)]/g,
    /localCaptionUiText\(\s*['"]([^'"]+)['"]\s*[,)]/g,
    /data-i18n(?:-placeholder|-title|-aria-label)?=["']([^"']+)["']/g,
  ];
  patterns.forEach((pattern) => {
    for (const match of source.matchAll(pattern)) keys.add(match[1]);
  });
  return keys;
}

function chineseInventory(files, sources) {
  const cjk = /[\u3400-\u9fff]/u;
  const locations = [];
  files.forEach((file, index) => {
    sources[index].split(/\r?\n/).forEach((line, lineIndex) => {
      if (!cjk.test(line)) return;
      let reason = 'shared Chinese desktop fallback or compatibility copy; generated Chrome visibility is covered by the runtime surface audit';
      if (/mineRadioT|localCaptionUiText|data-i18n/.test(line)) reason = 'central translation key with exact Chinese desktop fallback';
      else if (/^\s*(?:\/\/|\/\*|\*|<!--)/.test(line)) reason = 'non-user-visible source comment';
      else if (/user|song|track|artist|album|playlist|lyric|filename/i.test(line) && /\+|\$\{|textContent|innerHTML/.test(line)) reason = 'reviewed dynamic compatibility path; user payload is kept outside translation keys';
      locations.push({ file, line: lineIndex + 1, reason });
    });
  });
  return { count: locations.length, locations };
}

function auditChromeI18n(options = {}) {
  const root = path.resolve(options.root || path.join(__dirname, '..'));
  const files = [
    'public/index.html',
    ...walk(root, 'public/js/modules'),
    ...walk(root, 'chrome-extension-src').filter((file) => !/chrome-extension-src\/i18n\/(?:en-US|zh-CN)\.js$/.test(file)),
  ].sort();
  const sources = files.map((file) => fs.readFileSync(path.join(root, file), 'utf8'));
  const english = loadDictionary(root, 'en-US');
  const chinese = loadDictionary(root, 'zh-CN');
  const keys = new Set();
  sources.forEach((source) => literalKeys(source).forEach((key) => keys.add(key)));
  const enKeys = Object.keys(english).sort();
  const zhKeys = Object.keys(chinese).sort();
  const missing = {
    enUS: Array.from(keys).filter((key) => !english[key]).sort(),
    zhCN: Array.from(keys).filter((key) => !chinese[key]).sort(),
  };
  const englishCjk = enKeys.filter((key) => /[\u3400-\u9fff]/u.test(String(english[key]))).map((key) => ({ key, value: english[key] }));
  const inventory = chineseInventory(files, sources);
  const allSource = sources.join('\n');
  const i18nImplementation = [
    'chrome-extension-src/i18n/i18n.js',
    'chrome-extension-src/i18n/language-control.js',
    'public/js/modules/00-state/00a-i18n-bridge.js',
  ].map((file) => fs.readFileSync(path.join(root, file), 'utf8')).join('\n');
  const visualTabs = Array.from(allSource.matchAll(/\{ key: '(home|interface|lyrics|motion|shelf|system)', label:/g), (match) => match[1]);
  const uniqueVisualTabs = Array.from(new Set(visualTabs));
  const errors = [];
  if (missing.enUS.length) errors.push(`missing en-US keys: ${missing.enUS.join(', ')}`);
  if (missing.zhCN.length) errors.push(`missing zh-CN keys: ${missing.zhCN.join(', ')}`);
  if (englishCjk.length) errors.push(`English messages contain CJK: ${englishCjk.map((entry) => entry.key).join(', ')}`);
  if (JSON.stringify(enKeys) !== JSON.stringify(zhKeys)) errors.push('dictionary key parity mismatch');
  if (/MutationObserver/.test(i18nImplementation)) errors.push('i18n implementation uses MutationObserver');
  if (uniqueVisualTabs.length !== 6) errors.push(`expected six Visual Console tabs, found ${uniqueVisualTabs.length}`);
  return {
    ok: errors.length === 0,
    errors,
    sourceFileCount: files.length,
    sourceFiles: files,
    translationKeyCount: keys.size,
    dictionaryMessageCount: enKeys.length,
    dictionaryParity: JSON.stringify(enKeys) === JSON.stringify(zhKeys),
    missing,
    englishCjk,
    sharedChineseFallbacks: inventory,
    usesMutationObserver: /MutationObserver/.test(i18nImplementation),
    coverage: {
      staticHtml: files.includes('public/index.html') && /data-i18n/.test(sources[files.indexOf('public/index.html')]),
      dynamicJavaScript: /mineRadioT\(/.test(allSource),
      captionUi: /localCaptionUiText\(\s*['"]captions\./.test(allSource),
      visualTabs: uniqueVisualTabs,
    },
  };
}

if (require.main === module) {
  const report = auditChromeI18n();
  if (process.argv.includes('--json')) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  else process.stdout.write(`MineRadio Chrome i18n audit: ${report.ok ? 'PASS' : 'FAIL'}; ${report.sourceFileCount} source files; ${report.translationKeyCount} used keys; ${report.dictionaryMessageCount} messages; ${report.sharedChineseFallbacks.count} reviewed CJK source lines.\n`);
  if (!report.ok) process.exitCode = 1;
}

module.exports = { auditChromeI18n };
