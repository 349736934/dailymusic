'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
function read(file) { return fs.readFileSync(path.join(root, file), 'utf8'); }

class TestElement {
  constructor(tagName = 'div') {
    this.tagName = String(tagName).toUpperCase();
    this.children = [];
    this.attributes = new Map();
    this.className = '';
    this.textContent = '';
    this.hidden = false;
    this.disabled = false;
    this.value = '';
    this.classList = {
      add: (...names) => {
        const current = new Set(this.className.split(/\s+/).filter(Boolean));
        names.forEach((name) => current.add(name));
        this.className = Array.from(current).join(' ');
      },
      remove: (...names) => {
        const removed = new Set(names);
        this.className = this.className.split(/\s+/).filter((name) => name && !removed.has(name)).join(' ');
      },
      toggle: (name, force) => {
        const current = new Set(this.className.split(/\s+/).filter(Boolean));
        const enabled = force === undefined ? !current.has(name) : Boolean(force);
        if (enabled) current.add(name);
        else current.delete(name);
        this.className = Array.from(current).join(' ');
        return enabled;
      },
      contains: (name) => this.className.split(/\s+/).includes(name),
    };
  }

  get firstChild() { return this.children[0] || null; }
  get lastChild() { return this.children[this.children.length - 1] || null; }
  appendChild(child) { this.children.push(child); child.parentElement = this; return child; }
  replaceChildren(...children) { this.children = []; children.forEach((child) => this.appendChild(child)); }
  addEventListener(name, callback) { this.handlers = this.handlers || {}; this.handlers[name] = callback; }
  focus() {}
  setAttribute(name, value) {
    this.attributes.set(String(name), String(value));
    if (name === 'class') this.className = String(value);
    if (name === 'id') this.id = String(value);
  }
  getAttribute(name) { return this.attributes.get(String(name)) ?? null; }
  contains(candidate) { return candidate === this || this.children.some((child) => child.contains(candidate)); }
  querySelector(selector) {
    const action = /^\[data-account-action="([^"]+)"\]$/.exec(selector);
    const searchInput = selector === '[data-account-search-input]';
    if ((action && this.getAttribute('data-account-action') === action[1])
      || (searchInput && this.getAttribute('data-account-search-input') != null)) return this;
    for (const child of this.children) {
      const found = child.querySelector(selector);
      if (found) return found;
    }
    return null;
  }
}

function findByClass(element, className) {
  if (String(element.className || '').split(/\s+/).includes(className)) return element;
  for (const child of element.children || []) {
    const found = findByClass(child, className);
    if (found) return found;
  }
  return null;
}

function renderAuthenticatedNetease(capabilities, options = {}) {
  const topRight = new TestElement('div');
  topRight.id = 'top-right';
  const body = new TestElement('body');
  ['login-node-graph', 'login-workflow-svg', 'login-auth-drawer', 'login-platform-tabs'].forEach((id) => {
    const legacy = new TestElement('div');
    legacy.id = id;
    body.appendChild(legacy);
  });
  const roots = [topRight, body];
  const findById = (element, id) => {
    if (element.id === id) return element;
    for (const child of element.children) {
      const found = findById(child, id);
      if (found) return found;
    }
    return null;
  };
  const document = {
    body,
    readyState: 'complete',
    createElement(tagName) { return new TestElement(tagName); },
    createElementNS(_namespace, tagName) { return new TestElement(tagName); },
    getElementById(id) {
      for (const rootElement of roots) {
        const found = findById(rootElement, id);
        if (found) return found;
      }
      return null;
    },
    addEventListener() {},
  };
  const provider = {
    initialize() { return Promise.resolve(); },
    subscribe() { return () => {}; },
    getState() {
      return {
        status: 'authenticated',
        authenticated: true,
        account: { displayName: 'User account', avatarUrl: '' },
        capabilities: { ...capabilities },
        ...options.state,
      };
    },
    cancelLogin() { if (options.cancelLogin) options.cancelLogin(); },
    login() { if (options.login) options.login(); return Promise.resolve(); },
  };
  const window = {
    document,
    localStorage: {
      getItem(key) { return options.storage ? options.storage.get(key) || null : (key === 'mineradio-account-provider-v1' ? 'netease' : null); },
      setItem(key, value) { if (options.storage) options.storage.set(key, String(value)); },
    },
    MineRadioMusicProviders: { get(id) { return id === (options.providerId || 'netease') ? provider : null; }, ...options.registry },
    MineRadioI18n: { t(key) { return key; }, getLocale() { return 'en-US'; } },
    MineRadioProviderIntegration: options.integration,
    // The panel is shared with editions that offer NetEase. The Chrome edition's own list is tested below.
    MineRadioComingSoonProviderIds: ['spotify', 'apple-music'],
    ...options.globals,
  };
  const context = vm.createContext({
    Map, Object, Promise, Set, String, console, document, window,
    registerMineRadioLocaleRenderer() {},
  });
  vm.runInContext(read('chrome-extension-src/provider-ui.js'), context, { filename: 'provider-ui.js' });
  window.MineRadioAccountUI.open();
  const rendered = document.getElementById('mineradio-account-modal');
  rendered.accountUi = window.MineRadioAccountUI;
  return rendered;
}

test('the Account experience renders the Mac node graph with the authentication drawer closed', () => {
  const modal = renderAuthenticatedNetease({ authentication: true });
  const logo = findByClass(modal, 'mineradio-account-logo');
  const wordmark = findByClass(modal, 'mineradio-account-wordmark');
  const providerList = findByClass(modal, 'login-node-providers');
  const hub = findByClass(modal, 'login-node-hub');
  const drawer = findByClass(modal, 'login-auth-drawer');

  assert.equal(logo.textContent, 'DM');
  assert.equal(wordmark.textContent, 'DAILY MUSIC');
  assert.deepEqual(providerList.children.map((item) => item.getAttribute('data-login-provider')), ['google', 'netease', 'qishui', 'qq', 'kugou', 'spotify', 'apple-music']);
  assert.equal(hub.getAttribute('data-login-node'), 'mr');
  assert.equal(findByClass(modal, 'login-node-orb').textContent, 'DM');
  assert.equal(findByClass(modal, 'login-node-copy').children[0].textContent, 'DM');
  assert.equal(drawer.hidden, true);
  assert.ok(findByClass(modal, 'login-link-layer'));
  assert.deepEqual(Array.from(modal.accountUi.getPrimaryProviderIds()), ['netease', 'qishui', 'qq', 'kugou']);
});

test('the Chrome edition offers only Google backup and Apple Music', async () => {
  const shell = read('chrome-extension-src/apple/chrome-shell.js');
  const list = (name) => JSON.parse(new RegExp(`global\\.${name} = (\\[[^\\]]*\\])`).exec(shell)[1].replaceAll("'", '"'));
  const opened = [];
  const modal = renderAuthenticatedNetease({ authentication: true, search: true }, { globals: {
    MineRadioAccountHiddenProviderIds: list('MineRadioAccountHiddenProviderIds'),
    MineRadioComingSoonProviderIds: list('MineRadioComingSoonProviderIds'),
    MineRadioExternalProviders: { 'apple-music': { getState: () => ({ status: 'signed_out' }), open: async () => { opened.push('apple-music'); } } },
  } });
  const nodes = findByClass(modal, 'login-node-providers').children.map((item) => item.getAttribute('data-login-provider'));
  assert.deepEqual(nodes, ['google', 'apple-music']);
  assert.equal(await modal.accountUi.connectProvider('netease'), false);
  assert.equal(modal.querySelector('[data-account-action="netease-login"]'), null);
  assert.equal(modal.querySelector('[data-account-action="netease-search"]'), null);
  assert.equal(await modal.accountUi.connectProvider('apple-music'), true);
  assert.deepEqual(opened, ['apple-music']);
});

test('the Chrome node graph does not duplicate dormant desktop login element IDs', () => {
  const modal = renderAuthenticatedNetease({ authentication: true });
  const ids = [];
  const visit = (element) => {
    if (element.id) ids.push(element.id);
    for (const child of element.children || []) visit(child);
  };
  visit(modal.parentElement);
  const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);

  assert.deepEqual(duplicates, []);
});

test('connecting a provider to the DM hub opens its drawer without starting login', async () => {
  let logins = 0;
  const modal = renderAuthenticatedNetease({ authentication: true }, {
    state: { status: 'signed_out', authenticated: false }, login() { logins += 1; },
  });

  const connected = await modal.accountUi.connectProvider('netease');
  const drawer = findByClass(modal, 'login-auth-drawer');
  const state = modal.accountUi.getState();

  assert.equal(connected, true);
  assert.equal(drawer.hidden, false);
  assert.equal(state.selectedProvider, 'netease');
  assert.equal(state.pendingProvider, 'netease');
  assert.deepEqual(Array.from(state.connectedProviders), []);
  assert.ok(findByClass(modal, 'mineradio-account-authorization'));
  assert.equal(logins, 0);
});

test('Coming Soon services say so in the footer and never start a login', async () => {
  const modal = renderAuthenticatedNetease({ authentication: true });
  const providers = findByClass(modal, 'login-node-providers');
  const qishui = providers.children.find((node) => node.getAttribute('data-login-provider') === 'qishui');
  assert.notEqual(qishui.getAttribute('aria-disabled'), 'true');
  assert.equal(qishui.disabled, false);
  assert.equal(await modal.accountUi.connectProvider('qishui'), false);
  assert.equal(modal.accountUi.getState().drawerOpen, false);
  assert.match(findByClass(modal, 'mineradio-account-footer').className, /is-notice/);
  assert.equal(modal.querySelector('[data-account-action="qishui-login"]'), null);
});

test('Account search keeps a capable signed-out provider visible for a Connect required result', () => {
  const modal = renderAuthenticatedNetease({ search: true }, {
    state: { status: 'signed_out', authenticated: false, requiresAuthentication: true },
    registry: { supports: (_id, capability) => capability === 'search' },
  });
  assert.ok(Array.from(modal.accountUi.getSearchProviderIds()).includes('netease'));
});

test('a late provider library result cannot replace the newly selected Account drawer', async () => {
  let resolveLibrary;
  const modal = renderAuthenticatedNetease({ playlists: true }, {
    providerId: 'spotify', globals: { MineRadioComingSoonProviderIds: [] },
    integration: { loadLibrary: () => new Promise((resolve) => { resolveLibrary = resolve; }) },
  });
  modal.accountUi.open('spotify');
  await new Promise((resolve) => setImmediate(resolve));
  const button = modal.querySelector('[data-account-action="spotify-playlists"]');
  modal.handlers.click({ target: { closest: () => button } });
  await Promise.resolve();
  await modal.accountUi.connectProvider('google');
  resolveLibrary({ playlists: [{ id: 'private-old-playlist' }] });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(modal.accountUi.getState().selectedProvider, 'google');
  assert.equal(modal.accountUi.getState().view, '');
});

test('provider order and top-bar visibility persist as presentation without persisting a connection', () => {
  const storage = new Map();
  const modal = renderAuthenticatedNetease({ authentication: true }, { storage });
  assert.equal(typeof modal.accountUi.moveProvider, 'function');
  assert.equal(modal.accountUi.moveProvider('google', 1), false, 'Google stays first');
  modal.accountUi.moveProvider('spotify', -1);
  modal.accountUi.setSummaryVisible('netease', false);
  const reloaded = renderAuthenticatedNetease({ authentication: true }, { storage });
  assert.deepEqual(Array.from(reloaded.accountUi.getState().providerOrder), ['google', 'netease', 'qishui', 'qq', 'spotify', 'kugou', 'apple-music']);
  assert.deepEqual(Array.from(reloaded.accountUi.getState().hiddenSummaryProviders), ['netease']);
  assert.deepEqual(Array.from(reloaded.accountUi.getState().connectedProviders), ['netease']);
  assert.doesNotMatch(JSON.stringify(Array.from(storage.entries())), /authenticated|User account|token|cookie/);
});

test('switching providers cancels a pending QR while closing and reopening the dialog preserves its owner', async () => {
  let cancelled = 0;
  const modal = renderAuthenticatedNetease({ authentication: true }, {
    state: { authenticated: false, status: 'pending', authPhase: 'waiting-for-scan', qrImageDataUrl: 'data:image/svg+xml,current' },
    cancelLogin() { cancelled += 1; },
  });
  modal.accountUi.close();
  modal.accountUi.open();
  assert.equal(cancelled, 0);
  await modal.accountUi.connectProvider('google');
  assert.equal(cancelled, 1);
});

test('an unconfigured Google node remains inspectable without claiming a pending connection', async () => {
  const modal = renderAuthenticatedNetease({ authentication: true });

  const selected = await modal.accountUi.connectProvider('google');
  const state = modal.accountUi.getState();

  assert.equal(selected, true);
  assert.equal(state.drawerOpen, true);
  assert.equal(state.selectedProvider, 'google');
  assert.equal(state.pendingProvider, '');
});

test('opening a top-bar account uses the same provider transition and cancels the previous QR', () => {
  let cancelled = 0;
  const storage = new Map([['mineradio-account-provider-v1', 'netease']]);
  const modal = renderAuthenticatedNetease({ authentication: true }, {
    storage,
    state: { authenticated: false, status: 'pending' },
    cancelLogin() { cancelled += 1; },
  });
  modal.accountUi.open('google');
  assert.equal(cancelled, 1);
  assert.equal(storage.get('mineradio-account-provider-v1'), 'google');
  assert.equal(modal.accountUi.getState().selectedProvider, 'google');
});

test('the Chrome account center is permanent, accessible, and exposes every truthful account surface', () => {
  const source = read('chrome-extension-src/provider-ui.js');
  const css = read('chrome-extension-src/extension-local.css');
  assert.match(source, /mineradio-account-entry/);
  assert.match(source, /role', 'dialog'/);
  assert.match(source, /aria-modal/);
  assert.match(source, /registry\.listDescriptors\(\)/);
  assert.match(source, /account\.comingSoon/);
  assert.match(source, /providers\.playbackUnavailable/);
  assert.match(source, /data-account-action/);
  assert.doesNotMatch(source, /onclick\s*=/i);
  assert.match(css, /#mineradio-account-entry/);
  assert.match(css, /\.mineradio-account-modal/);
});

test('provider UI translates MineRadio copy at render points and keeps remote user content inert', () => {
  const source = read('chrome-extension-src/provider-ui.js');
  assert.match(source, /MineRadioI18n/);
  assert.match(source, /registerMineRadioLocaleRenderer\('account-ui'/);
  assert.match(source, /make\('strong', '', String\(track\.name/);
  assert.match(source, /make\('span', '', String\(track\.artist/);
  assert.match(source, /make\('strong', '', String\(playlist\.name/);
  assert.doesNotMatch(source, /api\.t\(track\.|mineRadioT\([^,]+,\s*track\./);
  assert.doesNotMatch(source, /MutationObserver/);
});

test('locale refresh is narrow and does not activate a provider or invoke playback', () => {
  const source = read('chrome-extension-src/provider-ui.js');
  const match = /registerMineRadioLocaleRenderer\('account-ui',\s*function\s*\(\)\s*\{([\s\S]*?)\}\);/.exec(source);
  assert.ok(match, 'missing narrow account locale renderer');
  assert.match(match[1], /render\(\)/);
  assert.doesNotMatch(match[1], /activate|play\(|login\(|initialize|playQueueAt|audio/);
});

test('NetEase authorization renders every official QR state through central i18n', () => {
  const source = read('chrome-extension-src/provider-ui.js');
  const english = read('chrome-extension-src/i18n/en-US.js');
  const chinese = read('chrome-extension-src/i18n/zh-CN.js');
  const keys = [
    'providers.authorizationWaiting',
    'providers.authorizationScanned',
    'providers.authorizationConnected',
    'providers.authorizationExpired',
    'providers.authorizationFailed',
    'providers.authorizationUnavailable',
  ];

  for (const key of keys) {
    assert.match(source, new RegExp(key.replace('.', '\\.')));
    assert.match(english, new RegExp(`'${key.replace('.', '\\.')}':`));
    assert.match(chinese, new RegExp(`'${key.replace('.', '\\.')}':`));
  }
  assert.match(english, /Daily Music never receives your NetEase password/);
  assert.match(chinese, /Daily Music 不会获取您的网易云音乐密码/);
});

test('a signed-in service shows only the actions it really supports', async () => {
  const open = async (capabilities) => {
    const modal = renderAuthenticatedNetease({ authentication: true, ...capabilities }, { providerId: 'spotify', globals: { MineRadioComingSoonProviderIds: [] } });
    modal.accountUi.open('spotify');
    await new Promise((resolve) => setImmediate(resolve));
    return modal;
  };
  const none = await open({ search: false, playlists: false, likedSongs: false });
  assert.ok(none.querySelector('[data-account-action="spotify-logout"]'));
  assert.equal(none.querySelector('[data-account-action="spotify-playlists"]'), null);
  assert.equal(none.querySelector('[data-account-action="spotify-liked"]'), null);
  assert.equal(none.querySelector('[data-account-action="spotify-search"]'), null);
  assert.equal(none.querySelector('[data-account-search-input]'), null);
  const some = await open({ playlists: true, likedSongs: true });
  assert.ok(some.querySelector('[data-account-action="spotify-playlists"]'));
  assert.ok(some.querySelector('[data-account-action="spotify-liked"]'));
});

test('the NetEase sign-in drawer closes by itself once the account is confirmed', async () => {
  const modal = renderAuthenticatedNetease({ authentication: true });
  modal.accountUi.open('netease');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(modal.accountUi.getState().drawerOpen, false);
  assert.deepEqual(Array.from(modal.accountUi.getState().connectedProviders), ['netease']);
});
