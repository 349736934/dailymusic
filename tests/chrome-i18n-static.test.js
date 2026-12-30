'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');

function read(relativePath) { return fs.readFileSync(path.join(root, relativePath), 'utf8'); }
function dictionary(locale) {
  const context = { window: {} };
  vm.createContext(context);
  vm.runInContext(read(`chrome-extension-src/i18n/${locale}.js`), context);
  return context.window.MineRadioMessages[locale];
}
function attributeKeys(source) {
  return Array.from(source.matchAll(/data-i18n(?:-placeholder|-title|-aria-label)?=["']([^"']+)["']/g), (match) => match[1]);
}

test('high-value static MineRadio surfaces use the central translation attributes', () => {
  const html = read('public/index.html');
  assert.match(html, /id="fx-fab"[^>]*data-i18n-title="visuals\.open"/);
  assert.match(html, /id="search-input"[^>]*data-i18n-placeholder="search\.localPlaceholder"/);
  assert.match(html, /class="fx-section-label"[^>]*data-i18n="visuals\.presetsTitle"/);
  assert.match(html, /class="fx-section-label"[^>]*data-i18n="visuals\.userPresetsTitle"/);
  assert.match(html, /class="fx-title"[^>]*data-i18n="queue\.title"/);
  assert.match(html, /data-i18n="queue\.current"/);
  assert.match(html, /data-i18n="queue\.playlists"/);
});

test('English-mode controls reported by headed QA use central translation attributes', () => {
  const html = read('public/index.html');
  for (const pattern of [
    /<label data-i18n="visuals\.controls\.coverResolution">封面清晰度<\/label>/,
    /id="t-cinema"[^>]*>[\s\S]*?<span data-i18n="visuals\.controls\.cinemaCamera">电影镜头<\/span>/,
    /id="fx-fab-hide-btn"[^>]*data-i18n-title="visuals\.autoHide"/,
    /id="playlist-pin-btn"[\s\S]*?data-i18n-title="queue\.pin"[\s\S]*?data-i18n-aria-label="queue\.pin"/,
    /<button[^>]*data-i18n="common\.refresh"[^>]*>刷新<\/button>/,
    /onclick="closeMiniQueue\(\)"[^>]*data-i18n-title="common\.close"/,
    /data-lyric-offset-step="-0\.1"[^>]*data-i18n-title="lyrics\.delayPointOne"/,
    /data-lyric-offset-reset[^>]*data-i18n-title="lyrics\.resetTiming"/,
    /data-lyric-offset-step="0\.1"[^>]*data-i18n-title="lyrics\.advancePointOne"/,
    /id="free-camera-hint"[\s\S]*?data-i18n="camera\.freeTitle"[\s\S]*?data-i18n="camera\.freeHelp"/,
    /class="cuefield-feedback-title"[^>]*data-i18n="cuefield\.feedbackQuestion"/,
    /onclick="submitCuefieldFeedback\(1\)"[^>]*data-i18n="cuefield\.smooth"/,
    /id="source-fallback-title"[^>]*data-i18n="playback\.sourceFallbackTitle"/,
  ]) assert.match(html, pattern);
});

test('deep Visual Console audit surfaces use central translations at their generation points', () => {
  const html = read('public/index.html');
  const performance = read('public/js/modules/07-fx/05-fx-panel-performance.js');
  const details = read('public/js/modules/05-playback/06-track-detail-lyrics-actions.js');
  const requiredHtmlKeys = [
    'visuals.controls.backgroundColor', 'visuals.controls.backgroundMedia',
    'visuals.controls.backgroundCover', 'visuals.controls.backgroundChoose',
    'visuals.controls.backgroundCrop', 'visuals.controls.backgroundClear',
    'lyrics.sourceOriginal', 'lyrics.sourceCustom', 'lyrics.linesSingle',
    'lyrics.linesDual', 'lyrics.linesTriple', 'lyrics.linesCinema', 'lyrics.linesCustom',
    'lyrics.translationOff', 'lyrics.translationCurrent', 'lyrics.translationDual', 'lyrics.translationMulti',
    'shelf.modeOff', 'shelf.modeSide', 'shelf.modeStage', 'shelf.cameraDynamic',
    'shelf.cameraStatic', 'shelf.presenceAuto', 'shelf.presenceAlways',
    'shelf.showPodcasts', 'shelf.mergeCollections', 'settings.startupAutoplay',
    'settings.startupFastSkip', 'settings.resumePosition', 'settings.resumeRestart',
  ];
  for (const key of requiredHtmlKeys) {
    assert.match(html, new RegExp(`data-i18n[^\\n>]*["']${key.replaceAll('.', '\\.')}`), `static control missing ${key}`);
  }
  for (const key of [
    'visuals.controls.backgroundMediaHint', 'visuals.controls.backgroundMediaTypes',
    'visuals.controls.lyricCustomLines', 'visuals.controls.translationGap',
    'visuals.controls.translationScale', 'visuals.controls.translationOpacity',
  ]) assert.match(performance, new RegExp(`['"]${key.replaceAll('.', '\\.')}['"]`), `generated visual control missing ${key}`);
  for (const key of ['captions.generating', 'lyrics.customSource', 'lyrics.placeholderSource', 'lyrics.originalSource']) {
    assert.match(details, new RegExp(`['"]${key.replaceAll('.', '\\.')}['"]`), `track details missing ${key}`);
  }
});

test('English-mode headed-QA messages are complete English strings', () => {
  const english = dictionary('en-US');
  const chinese = dictionary('zh-CN');
  const keys = [
    'common.refresh', 'common.close',
    'visuals.controls.coverResolution', 'visuals.controls.cinemaCamera', 'visuals.resetSlider',
    'visuals.autoHide', 'visuals.stopAutoHide', 'toasts.visualLauncherHidden', 'toasts.visualLauncherPinned',
    'lyrics.noTrack', 'lyrics.delayPointOne', 'lyrics.resetTiming', 'lyrics.advancePointOne',
    'camera.freeTitle', 'camera.freeHelp',
    'cuefield.feedbackQuestion', 'cuefield.smooth', 'cuefield.rough', 'cuefield.unsure',
    'playback.sourceFallbackTitle',
  ];
  for (const key of keys) {
    assert.ok(english[key], `missing en-US ${key}`);
    assert.ok(chinese[key], `missing zh-CN ${key}`);
    assert.doesNotMatch(english[key], /[\u3400-\u9fff]/u, `en-US ${key} contains Chinese text`);
  }
});

test('every declared static key exists in both dictionaries', () => {
  const sources = [
    read('public/index.html'),
    read('chrome-extension-src/extension-local.js'),
    read('chrome-extension-src/i18n/language-control.js'),
  ];
  const keys = Array.from(new Set(sources.flatMap(attributeKeys))).sort();
  const english = dictionary('en-US');
  const chinese = dictionary('zh-CN');
  assert.ok(keys.length >= 20, `expected broad static coverage, found ${keys.length} keys`);
  for (const key of keys) {
    assert.ok(english[key], `missing en-US ${key}`);
    assert.ok(chinese[key], `missing zh-CN ${key}`);
  }
});

test('language selector is accessible and switches only through MineRadioI18n', () => {
  const source = read('chrome-extension-src/i18n/language-control.js');
  assert.match(source, /data-mineradio-language-control/);
  assert.match(source, /data-mineradio-locale="en-US"/);
  assert.match(source, /data-mineradio-locale="zh-CN"/);
  assert.match(source, /MineRadioI18n\.setLocale/);
  assert.match(source, /button\.addEventListener\('click'/);
  assert.match(source, /aria-pressed/);
  assert.doesNotMatch(source, /location\.reload|history\.go|document\.location|MutationObserver/);
});

test('local-data consent is one translated disclosure rather than simultaneous bilingual overlays', () => {
  const source = read('chrome-extension-src/extension-local.js');
  for (const key of ['privacy.eyebrow', 'privacy.title', 'privacy.disclosure', 'privacy.policy', 'dialogs.cancel', 'dialogs.continue']) {
    assert.match(source, new RegExp(`data-i18n[^\\n]*${key.replaceAll('.', '\\.')}`), `consent missing ${key}`);
  }
  assert.doesNotMatch(source, /Privacy policy \/ 隐私政策|Cancel \/ 取消|Continue \/ 继续/);
});
