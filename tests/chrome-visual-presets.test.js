'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const appRoot = path.resolve(__dirname, '..');

const EXPECTED_PRESETS = [
  { index: 0, id: 'emily' },
  { index: 1, id: 'tunnel' },
  { index: 2, id: 'planet' },
  { index: 3, id: 'void' },
  { index: 4, id: 'vinyl' },
  { index: 5, id: 'galaxy' },
  { index: 6, id: 'requiem' },
  { index: 7, id: 'sound-terrain' },
  { index: 8, id: 'pulse-grid' },
];
const EXPECTED_DISPLAY_ORDER = [0, 6, 7, 8, 5, 4, 2, 1, 3];

function read(relativePath) {
  return fs.readFileSync(path.join(appRoot, relativePath), 'utf8');
}

function scanBalanced(source, openingIndex, opening, closing) {
  let depth = 0;
  let quote = '';
  let escaped = false;
  let lineComment = false;
  let blockComment = false;
  for (let index = openingIndex; index < source.length; index += 1) {
    const char = source[index];
    const next = source[index + 1];
    if (lineComment) {
      if (char === '\n') lineComment = false;
      continue;
    }
    if (blockComment) {
      if (char === '*' && next === '/') { blockComment = false; index += 1; }
      continue;
    }
    if (quote) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = '';
      continue;
    }
    if (char === '/' && next === '/') { lineComment = true; index += 1; continue; }
    if (char === '/' && next === '*') { blockComment = true; index += 1; continue; }
    if (char === '"' || char === "'" || char === '`') { quote = char; continue; }
    if (char === opening) depth += 1;
    if (char === closing) {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  throw new Error(`unterminated ${opening}${closing} block`);
}

function extractFunction(source, functionName) {
  const marker = `function ${functionName}(`;
  const start = source.indexOf(marker);
  assert.notEqual(start, -1, `expected production function ${functionName}()`);
  const openingBrace = source.indexOf('{', start + marker.length);
  const closingBrace = scanBalanced(source, openingBrace, '{', '}');
  return source.slice(start, closingBrace + 1);
}

function extractArray(source, variableName) {
  const marker = `var ${variableName} = [`;
  const start = source.indexOf(marker);
  assert.notEqual(start, -1, `expected production array ${variableName}`);
  const openingBracket = source.indexOf('[', start + marker.length - 1);
  const closingBracket = scanBalanced(source, openingBracket, '[', ']');
  return vm.runInNewContext(`(${source.slice(openingBracket, closingBracket + 1)})`);
}

function createClassList() {
  const values = new Set();
  return {
    add(...names) { names.forEach((name) => values.add(name)); },
    remove(...names) { names.forEach((name) => values.delete(name)); },
    contains(name) { return values.has(name); },
    toggle(name, force) {
      const enabled = force === undefined ? !values.has(name) : !!force;
      if (enabled) values.add(name); else values.delete(name);
      return enabled;
    },
  };
}

function createPresetHarness() {
  const metadataSource = read('public/js/modules/07-fx/00-preset-archive-data.js');
  const gridSource = read('public/js/modules/07-fx/04-preset-grid-uniforms.js');
  const presetMeta = extractArray(metadataSource, 'presetMeta');
  const presetIcons = extractArray(metadataSource, 'presetIcons');
  const presetDisplayOrder = extractArray(metadataSource, 'presetDisplayOrder');
  const listeners = {};
  const cards = [];
  const grid = {
    _html: '',
    addEventListener(type, listener) { listeners[type] = listener; },
    set innerHTML(value) {
      this._html = String(value);
      cards.length = 0;
      const cardPattern = /<div class="preset-card"([^>]*)>/g;
      let match;
      while ((match = cardPattern.exec(this._html))) {
        const attributes = match[1];
        const index = /data-preset="(\d+)"/.exec(attributes);
        const semanticId = /data-preset-id="([^"]+)"/.exec(attributes);
        const card = {
          dataset: {
            preset: index ? index[1] : '',
            presetId: semanticId ? semanticId[1] : '',
          },
          classList: createClassList(),
          offsetWidth: 100,
          closest(selector) { return selector === '.preset-card' ? this : null; },
          getAttribute(name) {
            if (name === 'data-preset') return this.dataset.preset;
            if (name === 'data-preset-id') return this.dataset.presetId;
            return null;
          },
          setAttribute(name, value) {
            if (name === 'aria-pressed') this.ariaPressed = String(value);
          },
        };
        cards.push(card);
      }
    },
    get innerHTML() { return this._html; },
  };
  const errors = [];
  const moduleCalls = [];
  let saveCount = 0;
  const document = {
    getElementById(id) { return id === 'preset-grid' ? grid : null; },
    querySelectorAll(selector) { return selector === '.preset-card' || selector === '#preset-grid .preset-card' ? cards : []; },
    querySelector(selector) {
      const match = /\.preset-card\[data-preset="(\d+)"\]/.exec(selector);
      return match ? cards.find((card) => card.dataset.preset === match[1]) || null : null;
    },
  };
  const context = {
    Array,
    Math,
    Number,
    Promise,
    console: { error(...args) { errors.push(args.join(' ')); }, warn() {}, log() {} },
    document,
    fetch: async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => new ArrayBuffer(1060280),
    }),
    fx: { preset: 0, point: 1, scatter: 0 },
    presetMeta,
    presetIcons,
    presetDisplayOrder,
    presetTransition: { active: false, start: 0, duration: 0, from: 0, to: 0 },
    uniforms: {
      uPreset: { value: 0 },
      uTime: { value: 1 },
      uScatter: { value: 0 },
      uBurstAmt: { value: 0 },
      uPointScale: { value: 1 },
    },
    camPunch: 0,
    SKULL_PRESET_INDEX: 6,
    scene: {},
    playbackVisualPreset: 0,
    startupVisualPreviewActive: false,
    clearSkullPresetResidue() {},
    loadSkullParticleAsset() {},
    triggerRipple() {},
    updateSonicSeriesControlVisibility() {},
    updateSonicWorkshopColorControls() {},
    captureCurrentOrbitAsBaseline() {},
    requestStageLyricCameraSnap() {},
    applyPresetOrbitBaseline() {},
    showToast() {},
    saveLyricLayout() { saveCount += 1; },
    setTimeout(callback) { callback(); return 1; },
    window: {
      DailyMusicSoundTerrain: {
        INDEX: 7,
        clear() {},
        onPresetChange(previous, next) { moduleCalls.push(['sound-terrain', previous, next]); },
      },
      DailyMusicPulseGrid: {
        INDEX: 8,
        clear() {},
        onPresetChange(previous, next) { moduleCalls.push(['pulse-grid', previous, next]); },
      },
    },
  };
  context.DailyMusicSoundTerrain = context.window.DailyMusicSoundTerrain;
  context.DailyMusicPulseGrid = context.window.DailyMusicPulseGrid;
  vm.createContext(context);
  vm.runInContext(gridSource, context);
  return { cards, context, errors, grid, listeners, moduleCalls, presetDisplayOrder, presetMeta, saveCount: () => saveCount };
}

test('the real registry preserves all nine numeric values and stable semantic identities', () => {
  const metadataSource = read('public/js/modules/07-fx/00-preset-archive-data.js');
  const presets = extractArray(metadataSource, 'presetMeta');
  const displayOrder = extractArray(metadataSource, 'presetDisplayOrder');

  assert.deepEqual(
    Array.from(presets, (preset, index) => ({ index, id: preset.id })),
    EXPECTED_PRESETS,
  );
  assert.deepEqual(Array.from(displayOrder), EXPECTED_DISPLAY_ORDER);
});

test('the real preset grid supports mouse and keyboard selection with no inline code', () => {
  const harness = createPresetHarness();
  harness.context.buildPresetGrid();

  assert.equal(harness.cards.length, 9);
  assert.deepEqual(harness.cards.map((card) => Number(card.dataset.preset)), EXPECTED_DISPLAY_ORDER);
  assert.deepEqual(
    harness.cards.map((card) => card.dataset.presetId),
    EXPECTED_DISPLAY_ORDER.map((index) => EXPECTED_PRESETS[index].id),
  );
  assert.doesNotMatch(harness.grid.innerHTML, /\son[a-z]+\s*=/i);
  assert.equal(typeof harness.listeners.click, 'function');
  assert.equal(typeof harness.listeners.keydown, 'function');

  const topography = harness.cards.find((card) => card.dataset.presetId === 'sound-terrain');
  harness.listeners.click({ target: topography, preventDefault() {} });
  assert.equal(harness.context.fx.preset, 7);
  assert.equal(topography.classList.contains('active'), true);

  const workshop = harness.cards.find((card) => card.dataset.presetId === 'pulse-grid');
  let prevented = false;
  harness.listeners.keydown({ target: workshop, key: ' ', preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(harness.context.fx.preset, 8);
  assert.equal(workshop.classList.contains('active'), true);
  assert.deepEqual(harness.moduleCalls, [
    ['sound-terrain', 0, 7],
    ['pulse-grid', 0, 7],
    ['sound-terrain', 7, 8],
    ['pulse-grid', 7, 8],
  ]);
  assert.equal(harness.saveCount(), 2);
});

test('semantic selection resolves to numeric persistence and malformed values cannot change the preset', () => {
  const harness = createPresetHarness();
  harness.context.buildPresetGrid();

  assert.equal(harness.context.setPreset('galaxy', { silent: true, noSave: true, skipTransition: true, preserveCamera: true }), true);
  assert.equal(harness.context.fx.preset, 5);
  assert.equal(harness.context.playbackVisualPreset, 0, 'preview-only selection must not overwrite the saved playback preset');

  assert.equal(harness.context.setPreset(2, { silent: true, skipTransition: true, preserveCamera: true }), true);
  assert.equal(harness.context.fx.preset, 2);
  assert.equal(harness.context.playbackVisualPreset, 2, 'numeric fx.preset persistence remains compatible');

  for (const malformed of ['unknown-preset', 9, -1, 1.5, null]) {
    assert.equal(harness.context.setPreset(malformed, { silent: true, noSave: true }), false);
    assert.equal(harness.context.fx.preset, 2);
  }
  assert.equal(harness.errors.length, 5);
  harness.errors.forEach((message) => assert.match(message, /^\[MineRadio Visual QA\]/));
});

test('specialized preset initialization failures roll back without stale UI or persistence', () => {
  const harness = createPresetHarness();
  harness.context.buildPresetGrid();
  let clearCount = 0;
  harness.context.window.DailyMusicSoundTerrain.clear = () => { clearCount += 1; };
  harness.context.window.DailyMusicSoundTerrain.onPresetChange = () => {
    throw new Error('synthetic WebGL initialization failure');
  };

  assert.equal(
    harness.context.setPreset('sound-terrain', { silent: true }),
    false,
  );
  assert.equal(harness.context.fx.preset, 0);
  assert.equal(harness.context.uniforms.uPreset.value, 0);
  assert.equal(harness.context.playbackVisualPreset, 0);
  assert.equal(harness.saveCount(), 0);
  assert.equal(clearCount, 1);
  assert.match(harness.errors.at(-1), /^\[MineRadio Visual QA\] Sound Terrain failed to initialize/);
});

test('specialized presets reject an incomplete module interface before mutating state', () => {
  const harness = createPresetHarness();
  harness.context.buildPresetGrid();
  delete harness.context.window.DailyMusicPulseGrid.onPresetChange;

  assert.equal(
    harness.context.setPreset('pulse-grid', { silent: true }),
    false,
  );
  assert.equal(harness.context.fx.preset, 0);
  assert.equal(harness.context.uniforms.uPreset.value, 0);
  assert.equal(harness.saveCount(), 0);
  assert.match(harness.errors.at(-1), /^\[MineRadio Visual QA\] Pulse Grid is unavailable/);
});

test('an unavailable unrelated specialized module does not block ordinary presets', () => {
  const harness = createPresetHarness();
  harness.context.buildPresetGrid();
  delete harness.context.window.DailyMusicPulseGrid.onPresetChange;

  assert.equal(
    harness.context.setPreset('tunnel', { silent: true, noSave: true, skipTransition: true, preserveCamera: true }),
    true,
  );
  assert.equal(harness.context.fx.preset, 1);
  assert.equal(harness.context.uniforms.uPreset.value, 1);
});

test('a failed specialized deactivation restores the previous preset lifecycle', () => {
  const harness = createPresetHarness();
  harness.context.buildPresetGrid();
  assert.equal(harness.context.setPreset('sound-terrain', { silent: true, noSave: true, skipTransition: true, preserveCamera: true }), true);
  const lifecycle = [];
  harness.context.window.DailyMusicSoundTerrain.onPresetChange = (previous, next) => {
    lifecycle.push([previous, next]);
    if (previous === 7 && next === 0) throw new Error('synthetic deactivation failure');
  };

  assert.equal(harness.context.setPreset('emily', { silent: true, noSave: true, skipTransition: true, preserveCamera: true }), false);
  assert.equal(harness.context.fx.preset, 7);
  assert.equal(harness.context.uniforms.uPreset.value, 7);
  assert.equal(harness.cards.find((card) => card.dataset.presetId === 'sound-terrain').classList.contains('active'), true);
  assert.deepEqual(lifecycle, [[7, 0], [0, 7]]);
  assert.match(harness.errors.at(-1), /^\[MineRadio Visual QA\] Sound Terrain failed to initialize/);
});

test('a failed destination restores a previously deactivated specialized module', () => {
  const harness = createPresetHarness();
  harness.context.buildPresetGrid();
  assert.equal(harness.context.setPreset('sound-terrain', { silent: true, noSave: true, skipTransition: true, preserveCamera: true }), true);
  const topographyLifecycle = [];
  let workshopClearCount = 0;
  harness.context.window.DailyMusicSoundTerrain.onPresetChange = (previous, next) => {
    topographyLifecycle.push([previous, next]);
  };
  harness.context.window.DailyMusicPulseGrid.clear = () => { workshopClearCount += 1; };
  harness.context.window.DailyMusicPulseGrid.onPresetChange = (previous, next) => {
    if (next === 8) throw new Error('synthetic Workshop activation failure');
  };

  assert.equal(harness.context.setPreset('pulse-grid', { silent: true, noSave: true, skipTransition: true, preserveCamera: true }), false);
  assert.equal(harness.context.fx.preset, 7);
  assert.equal(harness.context.uniforms.uPreset.value, 7);
  assert.equal(workshopClearCount, 1);
  assert.deepEqual(topographyLifecycle, [[7, 8], [8, 7]]);
  assert.match(harness.errors.at(-1), /^\[MineRadio Visual QA\] Pulse Grid failed to initialize/);
});

test('runtime visual QA validates the rendered registry, modules, and skull asset', async () => {
  const harness = createPresetHarness();
  harness.context.buildPresetGrid();

  assert.equal(typeof harness.context.window.MineRadioVisualQA.getReport, 'function');
  assert.equal(typeof harness.context.window.MineRadioVisualQA.validate, 'function');
  const report = await harness.context.window.MineRadioVisualQA.validate({ checkAssets: true });
  assert.equal(report.ok, true);
  assert.equal(report.registry.count, 9);
  assert.deepEqual(Array.from(report.registry.indices), EXPECTED_PRESETS.map((preset) => preset.index));
  assert.deepEqual(Array.from(report.registry.ids), EXPECTED_PRESETS.map((preset) => preset.id));
  assert.equal(report.grid.count, 9);
  assert.equal(report.modules.soundTerrain, true);
  assert.equal(report.modules.pulseGrid, true);
  assert.equal(report.assets.skullPoints.ok, true);
  assert.equal(report.assets.skullPoints.bytes, 1060280);
});

function runPreferenceReader({ edition, savedValue, marker = false }) {
  const source = read('public/js/modules/00-state/02-preferences-ui-modes.js');
  const code = [
    extractFunction(source, 'isMineRadioLocalEdition'),
    extractFunction(source, 'readDiyModePreference'),
    'this.result = readDiyModePreference();',
  ].join('\n');
  const context = {
    DIY_MODE_STORE_KEY: 'mineradio-diy-player-mode-v1',
    document: { documentElement: { dataset: edition ? { mineradioEdition: edition } : {} } },
    localStorage: { getItem() { return savedValue; } },
    window: { __MINERADIO_LOCAL_EDITION__: marker },
  };
  vm.runInNewContext(code, context);
  return context.result;
}

function runPreload({ edition, savedValue, marker = false }) {
  const classes = createClassList();
  const context = {
    document: { documentElement: { classList: classes, dataset: edition ? { mineradioEdition: edition } : {} } },
    localStorage: {
      getItem(key) {
        if (key === 'mineradio-startup-fast-skip-v1') return null;
        if (key === 'mineradio-diy-player-mode-v1') return savedValue;
        return null;
      },
    },
    window: { __MINERADIO_LOCAL_EDITION__: marker },
  };
  vm.runInNewContext(read('public/js/preload-mode.js'), context);
  return classes;
}

test('Chrome first run defaults to DIY while explicit choices and desktop fallback are preserved', () => {
  assert.equal(runPreferenceReader({ edition: 'local', savedValue: null }), true);
  assert.equal(runPreferenceReader({ marker: true, savedValue: null }), true);
  assert.equal(runPreferenceReader({ edition: 'local', savedValue: '0' }), false);
  assert.equal(runPreferenceReader({ edition: 'local', savedValue: '1' }), true);
  assert.equal(runPreferenceReader({ savedValue: null }), false);

  assert.equal(runPreload({ edition: 'local', savedValue: null }).contains('diy-mode-preload'), true);
  assert.equal(runPreload({ edition: 'local', savedValue: '0' }).contains('simple-mode-preload'), true);
  assert.equal(runPreload({ savedValue: null }).contains('simple-mode-preload'), true);
});

test('the Chrome platform marks local edition before the shared runtime reads preferences', () => {
  const document = {
    documentElement: { dataset: {} },
    addEventListener() {},
  };
  const window = {
    fetch() { return Promise.resolve({ ok: true }); },
    addEventListener() {},
  };
  const context = {
    Array,
    Blob,
    Map,
    Promise,
    TextEncoder,
    URL,
    WeakMap,
    crypto: globalThis.crypto,
    document,
    location: { href: 'chrome-extension://test/app/index.html', origin: 'chrome-extension://test' },
    localStorage: { getItem() { return null; }, setItem() {} },
    MutationObserver: class { observe() {} },
    navigator: { clipboard: { readText: async () => '', writeText: async () => {} } },
    window,
  };
  window.window = window;
  window.document = document;
  vm.runInNewContext(read('chrome-extension-src/local-library-core.js'), context);
  vm.runInNewContext(read('chrome-extension-src/extension-local.js'), context);

  assert.equal(document.documentElement.dataset.mineradioEdition, 'local');
  assert.equal(window.__MINERADIO_LOCAL_EDITION__, true);
  assert.equal(typeof window.MineradioLocal.chooseLocalMusic, 'function');
});

test('the Visuals button opens the console from Simple Mode and removes the old top-bar entry', () => {
  const source = read('chrome-extension-src/local-only-adapter.js');
  const code = `${extractFunction(source, 'ensureLocalVisualsEntry')}\nthis.ensure = ensureLocalVisualsEntry;`;
  const listeners = [];
  const removed = [];
  const fab = { dataset: {}, attributes: {}, setAttribute(name, value) { this.attributes[name] = value; }, addEventListener(type, listener, capture) { listeners.push({ type, listener, capture }); } };
  const legacy = { parentNode: { removeChild(element) { removed.push(element); } } };
  let diyMode = false;
  const calls = [];
  const context = {
    document: { getElementById: (id) => ({ 'fx-fab': fab, 'mineradio-local-visuals-entry': removed.length ? null : legacy })[id] || null },
    isDiyMode: () => diyMode,
    applyDiyMode(on, options) { assert.equal(options.save, true); assert.equal(options.toast, false); diyMode = on; calls.push('diy'); },
    toggleFxPanel(force) { assert.equal(force, true); calls.push('panel'); },
  };
  vm.runInNewContext(code, context);
  assert.equal(context.ensure(), fab);
  assert.equal(context.ensure(), fab);
  assert.deepEqual(removed, [legacy]);
  assert.equal(listeners.length, 1, 'only one listener however often the page refreshes');
  assert.equal(fab.attributes['aria-controls'], 'fx-panel');

  let stopped = 0;
  const event = { preventDefault() {}, stopImmediatePropagation() { stopped += 1; } };
  listeners[0].listener(event);
  assert.deepEqual(calls, ['diy', 'panel']);
  listeners[0].listener(event);
  assert.deepEqual(calls, ['diy', 'panel'], 'in DIY mode the button keeps its normal behaviour');
  assert.equal(stopped, 1);
});
