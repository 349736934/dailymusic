'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), 'utf8');
}

function namedFunctionSource(source, name) {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `missing ${name}`);
  const body = source.indexOf('{', start);
  let depth = 0;
  for (let index = body; index < source.length; index += 1) {
    if (source[index] === '{') depth += 1;
    if (source[index] === '}') depth -= 1;
    if (depth === 0) return source.slice(start, index + 1);
  }
  throw new Error(`unterminated ${name}`);
}

function stateHarness(options = {}) {
  const providerState = options.providerState || null;
  const window = {
    __MINERADIO_LOCAL_EDITION__: !!options.local,
    MineRadioMusicProviders: providerState ? { getState: () => ({ ...providerState }) } : undefined,
  };
  const context = vm.createContext({
    Array,
    window,
    persistentLocalLibraryTracks: options.tracks || [],
    hasAnyPlatformLogin: () => !!options.loggedIn,
  });
  vm.runInContext(read('public/js/modules/00-state/00b-music-provider-state.js'), context);
  return context;
}

test('Chrome legacy account compatibility delegates to provider state without fake login values', () => {
  const adapter = read('chrome-extension-src/local-only-adapter.js');
  assert.doesNotMatch(adapter, /hasAnyPlatformLogin\s*=\s*function\s*\(\)\s*\{\s*return true/);
  assert.doesNotMatch(adapter, /(?:loginStatus|qqLoginStatus|kugouLoginStatus|qishuiLoginStatus|spotifyLoginStatus)\.loggedIn\s*=\s*false/);
  assert.match(adapter, /providerRegistry\.getProviderState\(providerId\)/);
  assert.match(adapter, /refreshLegacyProviderLoginStatus\('netease',\s*loginStatus\)/);
  assert.match(adapter, /providerRegistry\.subscribe\(function/);

  const local = stateHarness({
    local: true,
    tracks: [{ id: 'local:one' }],
    providerState: {
      activeMusicProvider: 'local',
      hasLocalLibrary: true,
      hasLocalTracks: true,
    },
  });
  assert.equal(local.hasAnyPlatformLogin(), false);
  assert.equal(local.isLocalEdition(), true);
  assert.equal(local.activeMusicProviderId(), 'local');
  assert.equal(local.hasLocalLibrary(), true);
  assert.equal(local.hasLocalTracks(), true);
  assert.equal(local.hasPlayableMusicSource(), true);
});

test('Chrome main search uses its own All/Local/provider controller without activating an account', () => {
  const adapter = read('chrome-extension-src/local-only-adapter.js');
  assert.match(adapter, /MineRadioMainProviderSearch\.create/);
  assert.match(adapter, /mainProviderSearch\.search\(query,\s*\{ providerId: selected, onPartial/);
  assert.doesNotMatch(adapter, /legacySearchProviderId|providerRegistry\.getSelectedProviderId\(\)/);

  const local = stateHarness({
    local: true,
    tracks: [{ id: 'local:one' }],
    providerState: {
      activeMusicProvider: 'local',
      hasLocalLibrary: true,
      hasLocalTracks: true,
    },
  });
  assert.equal(local.hasAnyPlatformLogin(), false);
  assert.equal(local.isLocalEdition(), true);
  assert.equal(local.activeMusicProviderId(), 'local');
  assert.equal(local.hasLocalLibrary(), true);
  assert.equal(local.hasLocalTracks(), true);
  assert.equal(local.hasPlayableMusicSource(), true);
});

test('legacy account mapping preserves normalized provider identity and truthfully clears stale authentication', () => {
  const source = read('chrome-extension-src/local-only-adapter.js');
  const functionSource = namedFunctionSource(source, 'legacyProviderLoginStatus');
  const states = {
    netease: {
      status: 'authenticated',
      authenticated: true,
      account: { id: 'user-42', displayName: 'Account Name', avatarUrl: 'https://music.126.net/avatar.jpg' },
    },
  };
  const context = vm.createContext({
    Object,
    String,
    providerRegistry: { getProviderState: (providerId) => states[providerId] },
  });
  vm.runInContext(functionSource, context);
  const connected = context.legacyProviderLoginStatus('netease', { nickname: '网易云音乐' });
  assert.equal(connected.loggedIn, true);
  assert.equal(connected.userId, 'user-42');
  assert.equal(connected.nickname, 'Account Name');
  assert.equal(connected.avatar, 'https://music.126.net/avatar.jpg');

  states.netease = { status: 'signed_out', authenticated: false, account: null };
  const signedOut = context.legacyProviderLoginStatus('netease', connected);
  assert.equal(signedOut.loggedIn, false);
  assert.equal(signedOut.userId, '');
  assert.equal(signedOut.avatar, '');
});

test('main search selection is independent of the Account provider and the active player', () => {
  const window = { MineRadioComingSoonProviderIds: [] };
  vm.runInNewContext(read('chrome-extension-src/providers/main-provider-search.js'), { window });
  const calls = [];
  const controller = window.MineRadioMainProviderSearch.create({
    registry: {
      listDescriptors: () => [{ id: 'local' }, { id: 'netease', state: { status: 'signed_out' } }],
      supports: () => true,
      getSelectedProviderId: () => 'netease',
      activate: () => calls.push('activate'),
    },
    storage: { getItem: () => 'local', setItem() {} },
    search: async () => ({}),
  });
  assert.equal(controller.getSelection(), 'local');
  assert.equal(controller.select('netease'), true);
  assert.deepEqual(calls, []);
});

test('empty local and authenticated desktop states retain truthful fallbacks', () => {
  const empty = stateHarness({
    local: true,
    providerState: { activeMusicProvider: 'local', hasLocalLibrary: true, hasLocalTracks: false },
  });
  assert.equal(empty.hasLocalLibrary(), true);
  assert.equal(empty.hasLocalTracks(), false);
  assert.equal(empty.hasPlayableMusicSource(), false);

  const desktopLoggedOut = stateHarness({ local: false, loggedIn: false });
  const desktopLoggedIn = stateHarness({ local: false, loggedIn: true });
  assert.equal(desktopLoggedOut.hasPlayableMusicSource(), desktopLoggedOut.hasAnyPlatformLogin());
  assert.equal(desktopLoggedIn.hasPlayableMusicSource(), desktopLoggedIn.hasAnyPlatformLogin());
  assert.equal(desktopLoggedIn.activeMusicProviderId(), '');
});

test('content-readiness call sites use provider state while account functions remain authentication-only', () => {
  const contentFiles = [
    'public/js/modules/04-shelf/01-manager-core.js',
    'public/js/modules/05-playback/03-home-discover-weather.js',
    'public/js/modules/05-playback/03a-home-dashboard.js',
    'public/js/modules/05-playback/04-home-empty-wallpaper.js',
    'public/js/modules/05-playback/09-queue-snapshot-autoplay.js',
    'public/js/modules/09-idle-toast-libraries.js',
    'public/js/modules/10-shell/03-splash.js',
    'public/js/modules/10-shell/05-startup-bindings.js',
  ];
  const combined = contentFiles.map(read).join('\n');
  const account = read('public/js/modules/08-account/01-login-modal-utils.js');

  assert.match(combined, /hasPlayableMusicSource\(\)/);
  assert.doesNotMatch(combined, /hasAnyPlatformLogin\(\)/);
  assert.match(account, /function hasAnyPlatformLogin\(\)/);
  assert.match(account, /hasPlatformLogin\('netease'\)/);
  assert.doesNotMatch(account, /activeMusicProviderId|hasLocalTracks/);
});

test('the shared provider state module loads immediately after the i18n bridge', () => {
  const loader = read('public/js/index-loader.js');
  const core = loader.indexOf("'js/modules/00-state/00-core-stores.js'");
  const i18n = loader.indexOf("'js/modules/00-state/00a-i18n-bridge.js'");
  const provider = loader.indexOf("'js/modules/00-state/00b-music-provider-state.js'");
  const nextState = loader.indexOf("'js/modules/00-state/01-perf-render-state.js'");
  assert.ok(core >= 0 && core < i18n && i18n < provider && provider < nextState);
});
