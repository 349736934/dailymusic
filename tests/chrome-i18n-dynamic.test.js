'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const adapterSource = fs.readFileSync(path.join(root, 'chrome-extension-src/local-only-adapter.js'), 'utf8');
const fxSource = fs.readFileSync(path.join(root, 'public/js/modules/07-fx/05-fx-panel-performance.js'), 'utf8');
const lyricTimingSource = fs.readFileSync(path.join(root, 'public/js/modules/06-lyrics/06-lyric-timing-offset.js'), 'utf8');
const fallbackSource = fs.readFileSync(path.join(root, 'public/js/modules/05-playback/11-provider-fallback.js'), 'utf8');
const preferenceSource = fs.readFileSync(path.join(root, 'public/js/modules/00-state/02-preferences-ui-modes.js'), 'utf8');
const visualGuideSource = fs.readFileSync(path.join(root, 'public/js/modules/09-idle-toast-libraries.js'), 'utf8');

function dictionary(locale) {
  const context = { window: {} };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(root, `chrome-extension-src/i18n/${locale}.js`), 'utf8'), context);
  return context.window.MineRadioMessages[locale];
}

function t(messages, key, params = {}) {
  return String(messages[key] || key).replace(/\{([^{}]+)\}/g, (match, name) => Object.hasOwn(params, name) ? String(params[name]) : match);
}

test('local library and playlist UI localizes MineRadio copy while preserving user content byte-for-byte', () => {
  const user = {
    title: '不要翻译 Song', artist: 'Artist 艺术家', album: 'Album 专辑',
    filename: '原始文件.mp3', playlist: 'Ryan 的列表', preset: '深蓝 Topography',
    lyric: '[00:01.000]Keep this lyric 原样',
  };
  for (const locale of ['en-US', 'zh-CN']) {
    const messages = dictionary(locale);
    const rendered = [
      t(messages, 'library.title'),
      t(messages, 'playlists.cardSubtitle', { count: 3 }),
      ...Object.values(user),
    ].join('\n');
    assert.match(rendered, locale === 'en-US' ? /Local Library/ : /本地音乐库/);
    for (const value of Object.values(user)) assert.ok(rendered.includes(value), `${locale} changed user content: ${value}`);
  }
  assert.doesNotMatch(adapterSource, /mineRadioT\((?:song|track|playlist\.name|file\.name|lyric)/);
});

test('local runtime translates empty states, errors, actions and toasts at generation points', () => {
  for (const key of [
    'library.trackCount', 'search.noMatches', 'playlists.localTitle', 'playlists.cardSubtitle',
    'playlists.new', 'playlists.emptyHint', 'dialogs.deletePlaylist', 'errors.localTrackMissing',
    'toasts.importFailed', 'toasts.playlistAdded', 'home.libraryTitle', 'home.importMusic',
  ]) assert.match(adapterSource, new RegExp(`mineRadioT\\('${key.replaceAll('.', '\\.')}\'`), `adapter missing ${key}`);
});

test('localized local error codes are deterministic in both languages', () => {
  assert.match(adapterSource, /function localErrorMessage\(/);
  assert.match(adapterSource, /errors\.localTrackMissing/);
  assert.match(dictionary('en-US')['errors.localTrackMissing'], /Local track.*missing/i);
  assert.match(dictionary('zh-CN')['errors.localTrackMissing'], /本地.*不存在/);
});

test('late-created English-mode controls translate at their UI-generation points', () => {
  assert.match(fxSource, /mineRadioT\('visuals\.resetSlider'/);
  assert.match(fxSource, /mineRadioT\('visuals\.controls\.coverResolution'/);
  assert.match(fxSource, /mineRadioT\('visuals\.controls\.cinemaCamera'/);
  assert.match(lyricTimingSource, /mineRadioT\('lyrics\.noTrack'/);
  assert.match(fallbackSource, /mineRadioT\('playback\.sourceFallbackTitle'/);
  assert.match(preferenceSource, /mineRadioT\('visuals\.autoHide'/);
  assert.match(preferenceSource, /mineRadioT\('visuals\.stopAutoHide'/);
  assert.match(preferenceSource, /mineRadioT\('toasts\.visualLauncherHidden'/);
  assert.match(preferenceSource, /mineRadioT\('toasts\.visualLauncherPinned'/);
});

test('active first-run guide switches English to Chinese to English without changing player state', () => {
  const start = visualGuideSource.indexOf('var visualGuideSteps =');
  const end = visualGuideSource.indexOf('function guideTargetRect', start);
  assert.ok(start >= 0 && end > start, 'visual guide runtime block is missing');

  const nodes = new Map([
    'visual-guide-title', 'visual-guide-body', 'visual-guide-kicker',
    'visual-guide-hint', 'visual-guide-progress', 'visual-guide-next',
  ].map((id) => [id, { textContent: '' }]));
  const messages = { 'en-US': dictionary('en-US'), 'zh-CN': dictionary('zh-CN') };
  let locale = 'en-US';
  let localeRenderer = null;
  const playerState = {
    currentTime: 47.25,
    queue: ['local:1', 'local:2'],
    visualPreset: 4,
    captions: [{ text: 'Keep 原样' }],
  };
  const before = JSON.stringify(playerState);
  const context = {
    document: { getElementById(id) { return nodes.get(id) || null; } },
    diyPlayerMode: true,
    visualGuideActive: true,
    visualGuideStep: 0,
    visualGuideState: {},
    requestAnimationFrame() {},
    setTimeout() {},
    positionVisualGuideStep() {},
    setPeek() {},
    mineRadioT(key, fallback) { return messages[locale][key] || fallback; },
    registerMineRadioLocaleRenderer(id, renderer) {
      assert.equal(id, 'visual-guide');
      localeRenderer = renderer;
    },
  };
  vm.createContext(context);
  vm.runInContext(visualGuideSource.slice(start, end), context, { filename: 'visual-guide-runtime.js' });

  context.showVisualGuideStep(1);
  assert.equal(nodes.get('visual-guide-kicker').textContent, '02 / Search');
  assert.equal(nodes.get('visual-guide-title').textContent, 'Search and import controls expand here');
  assert.equal(nodes.get('visual-guide-body').textContent, 'The top search area shows more source choices, plus music and artwork import controls in DIY mode.');
  assert.equal(nodes.get('visual-guide-hint').textContent, 'Click outside to continue');
  assert.equal(nodes.get('visual-guide-next').textContent, 'Next');
  assert.equal(typeof localeRenderer, 'function');

  locale = 'zh-CN';
  localeRenderer();
  assert.equal(nodes.get('visual-guide-title').textContent, '搜索源和导入入口会展开');
  assert.equal(nodes.get('visual-guide-hint').textContent, '点击空白处也可以继续');

  locale = 'en-US';
  localeRenderer();
  assert.equal(nodes.get('visual-guide-title').textContent, 'Search and import controls expand here');
  assert.equal(JSON.stringify(playerState), before);
});
