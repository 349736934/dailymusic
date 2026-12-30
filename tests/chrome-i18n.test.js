'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const i18nRoot = path.join(root, 'chrome-extension-src', 'i18n');
const bridgePath = path.join(root, 'public/js/modules/00-state/00a-i18n-bridge.js');
const splashPath = path.join(root, 'public/js/modules/10-shell/03-splash.js');

function source(name) {
  return fs.readFileSync(path.join(i18nRoot, name), 'utf8');
}

function createStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); },
    get(key) { return values.get(key); },
  };
}

function createNode(attributes) {
  return {
    attributes,
    textContent: 'fallback',
    placeholder: '',
    title: '',
    ariaLabel: '',
    hasAttribute(name) { return Object.hasOwn(this.attributes, name); },
    getAttribute(name) { return this.attributes[name]; },
    setAttribute(name, value) {
      this.attributes[name] = String(value);
      if (name === 'aria-label') this.ariaLabel = String(value);
    },
  };
}

function loadRuntime({ languages = ['en-US'], stored = {}, nodes = [] } = {}) {
  const localStorage = createStorage(stored);
  const document = { querySelectorAll() { return nodes; } };
  const window = { localStorage, navigator: { languages, language: languages[0] }, document };
  const context = { window, localStorage, navigator: window.navigator, document, console, Set, Map, Object, Array };
  vm.createContext(context);
  for (const file of ['en-US.js', 'zh-CN.js', 'i18n.js']) vm.runInContext(source(file), context, { filename: file });
  return { api: window.MineRadioI18n, messages: window.MineRadioMessages, localStorage, document, window };
}

test('central dictionaries have exact parity and are immutable', () => {
  const { messages } = loadRuntime();
  assert.deepEqual(Object.keys(messages['en-US']).sort(), Object.keys(messages['zh-CN']).sort());
  assert.equal(Object.isFrozen(messages['en-US']), true);
  assert.equal(Object.isFrozen(messages['zh-CN']), true);
});

test('locale resolution, persistence, interpolation and missing-key reporting are deterministic', () => {
  const english = loadRuntime({ languages: ['fr-CA'] });
  assert.equal(english.api.resolveBrowserLocale(['zh-Hant-TW', 'en']), 'zh-CN');
  assert.equal(english.api.resolveBrowserLocale(['fr-CA']), 'en-US');
  assert.equal(english.api.getLocale(), 'en-US');
  assert.equal(english.api.t('library.trackCount', { count: 3 }), '3 local tracks');

  const notifications = [];
  const unsubscribe = english.api.subscribe((locale) => notifications.push(locale));
  assert.equal(english.api.setLocale('zh-CN'), 'zh-CN');
  assert.equal(english.localStorage.get('mineradio-language-v1'), 'zh-CN');
  assert.equal(english.api.t('library.trackCount', { count: 3 }), '3 首本地歌曲');
  assert.deepEqual(notifications, ['zh-CN']);
  unsubscribe();
  english.api.setLocale('en-US');
  assert.deepEqual(notifications, ['zh-CN']);

  assert.equal(english.api.t('missing.example'), 'missing.example');
  assert.deepEqual(english.api.getMissingKeys(), ['missing.example']);
  assert.equal(loadRuntime({ languages: ['en'], stored: { 'mineradio-language-v1': 'zh-CN' } }).api.getLocale(), 'zh-CN');
});

test('fresh Chrome profiles start in English while an explicit saved language still wins', () => {
  const freshChineseBrowser = loadRuntime({ languages: ['zh-CN', 'en-US'] });
  assert.equal(freshChineseBrowser.api.getLocale(), 'en-US');
  assert.equal(freshChineseBrowser.api.t('splash.enter'), 'Click to enter');
  assert.equal(freshChineseBrowser.api.t('splash.enterAria'), 'Enter Daily Music');

  const savedChinese = loadRuntime({
    languages: ['en-US'],
    stored: { 'mineradio-language-v1': 'zh-CN' },
  });
  assert.equal(savedChinese.api.getLocale(), 'zh-CN');
  assert.equal(savedChinese.api.t('splash.enter'), '点击进入');
  assert.equal(savedChinese.api.t('splash.enterAria'), '进入 Daily Music');
});

test('splash entry exposes the translated Daily Music name to assistive technology', () => {
  const splashSource = fs.readFileSync(splashPath, 'utf8');
  const match = /function markSplashReadyToEnter\(\) \{[\s\S]*?\n\}/.exec(splashSource);
  assert.ok(match, 'missing splash-ready function');

  const attributes = new Map();
  const splash = {
    classList: { contains() { return false; }, add() {} },
    setAttribute(name, value) { attributes.set(name, String(value)); },
  };
  const context = {
    document: { getElementById() { return splash; } },
    markAppPerf() {},
    mineRadioT(key, fallback) {
      assert.equal(key, 'splash.enterAria');
      assert.equal(fallback, '点击进入 Mineradio');
      return 'Enter Daily Music';
    },
    splashReadyToEnter: false,
    splashTimer: 1,
  };
  vm.createContext(context);
  vm.runInContext(match[0], context);
  context.markSplashReadyToEnter();

  assert.equal(attributes.get('role'), 'button');
  assert.equal(attributes.get('aria-label'), 'Enter Daily Music');
});

test('document translation is attribute-scoped and locale changes do not reload or touch playback', () => {
  const textNode = createNode({ 'data-i18n': 'visuals.title' });
  const inputNode = createNode({ 'data-i18n-placeholder': 'search.localPlaceholder' });
  const titleNode = createNode({ 'data-i18n-title': 'visuals.open', 'data-i18n-aria-label': 'visuals.open' });
  const runtime = loadRuntime({ nodes: [textNode, inputNode, titleNode] });
  const audio = { currentTime: 37.5, paused: false };
  runtime.window.audio = audio;
  runtime.api.translateDocument(runtime.document);
  assert.equal(textNode.textContent, 'Visuals');
  assert.equal(inputNode.placeholder, 'Search local music…');
  assert.equal(titleNode.title, 'Open visuals');
  assert.equal(titleNode.ariaLabel, 'Open visuals');
  runtime.api.setLocale('zh-CN');
  assert.deepEqual(audio, { currentTime: 37.5, paused: false });
  assert.equal(textNode.textContent, '视觉控制台');
  assert.doesNotMatch(source('i18n.js'), /MutationObserver|location\.reload|history\.go|document\.location/);
});

test('static translations interpolate declared data-i18n parameters instead of exposing placeholders', () => {
  const queueCount = createNode({ 'data-i18n': 'queue.count', 'data-i18n-count': '0' });
  const runtime = loadRuntime({ nodes: [queueCount] });
  runtime.api.translateDocument(runtime.document);
  assert.equal(queueCount.textContent, '0 tracks');
  runtime.api.setLocale('zh-CN');
  assert.equal(queueCount.textContent, '0 首');
});

test('shared bridge preserves exact Chinese fallback and replaces duplicate renderer IDs', () => {
  const bridgeSource = fs.readFileSync(bridgePath, 'utf8');
  const fallbackContext = { window: {}, Map, Object };
  vm.createContext(fallbackContext);
  vm.runInContext(bridgeSource, fallbackContext);
  assert.equal(fallbackContext.mineRadioT('visuals.title', '视觉控制台'), '视觉控制台');

  const renderCalls = [];
  const translatedContext = {
    window: { MineRadioI18n: { t(key) { return key === 'visuals.title' ? 'Visuals' : key; }, subscribe() { return function () {}; } } },
    Map,
    Object,
  };
  vm.createContext(translatedContext);
  vm.runInContext(bridgeSource, translatedContext);
  assert.equal(translatedContext.mineRadioT('visuals.title', '视觉控制台'), 'Visuals');
  translatedContext.registerMineRadioLocaleRenderer('same-id', () => renderCalls.push('old'));
  translatedContext.registerMineRadioLocaleRenderer('same-id', () => renderCalls.push('new'));
  translatedContext.refreshMineRadioLocaleRenderers();
  assert.deepEqual(renderCalls, ['new']);
});
