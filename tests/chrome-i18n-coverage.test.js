'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
function read(relativePath) { return fs.readFileSync(path.join(root, relativePath), 'utf8'); }
function sourceFiles(relativePath) {
  const absolute = path.join(root, relativePath);
  return fs.readdirSync(absolute, { withFileTypes: true }).flatMap((entry) => {
    const child = path.join(relativePath, entry.name);
    if (entry.isDirectory()) return sourceFiles(child);
    return /\.(?:html|js|mjs)$/.test(entry.name) ? [child] : [];
  });
}
const auditedSources = [
  'public/index.html',
  ...sourceFiles('public/js/modules'),
  ...sourceFiles('chrome-extension-src').filter((file) => !file.includes('/i18n/en-US.js') && !file.includes('/i18n/zh-CN.js')),
];
function dictionary(locale) {
  const context = { window: {} };
  vm.createContext(context);
  vm.runInContext(read(`chrome-extension-src/i18n/${locale}.js`), context);
  return context.window.MineRadioMessages[locale];
}

test('literal translation calls and static attributes have exact dictionary coverage', () => {
  const sources = auditedSources.map(read);
  const keys = new Set();
  for (const source of sources) {
    for (const match of source.matchAll(/mineRadioT\(\s*['"]([^'"]+)['"]\s*[,)]/g)) keys.add(match[1]);
    for (const match of source.matchAll(/localCaptionUiText\(\s*['"]([^'"]+)['"]\s*[,)]/g)) keys.add(match[1]);
    for (const match of source.matchAll(/data-i18n(?:-placeholder|-title|-aria-label)?=["']([^"']+)["']/g)) keys.add(match[1]);
  }
  const english = dictionary('en-US');
  const chinese = dictionary('zh-CN');
  assert.ok(keys.size >= 250, `expected complete Chrome-source localization coverage, found ${keys.size} keys`);
  for (const key of keys) {
    assert.ok(english[key], `missing en-US ${key}`);
    assert.ok(chinese[key], `missing zh-CN ${key}`);
  }
  assert.deepEqual(Object.keys(english).sort(), Object.keys(chinese).sort());
});

test('localization implementation has no observer overlay and never translates user payloads as keys', () => {
  const i18nSources = fs.readdirSync(path.join(root, 'chrome-extension-src/i18n')).filter((name) => name.endsWith('.js')).map((name) => read(`chrome-extension-src/i18n/${name}`)).join('\n');
  assert.doesNotMatch(i18nSources, /MutationObserver/);
  for (const relativePath of auditedSources) {
    const source = read(relativePath);
    assert.doesNotMatch(source, /mineRadioT\(\s*(?:song|track|playlist\.name|file\.name|lyric(?:s|Payload)?)/, `${relativePath} translates user content as a key`);
  }
});
