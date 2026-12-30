'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const EXTENSION_ID = 'ebedknclnfgfbfdbcefeaoebaaokffah';
const EXTENSION_ORIGIN = `chrome-extension://${EXTENSION_ID}`;
const GATEWAY_URL = 'https://gateway.test';
const RUNTIME_ID = '123e4567-e89b-42d3-a456-426614174000';

async function gatewayHarness() {
  const [{ createGateway }, { loadConfig }, { createNeteaseClient }] = await Promise.all([
    import('../netease-gateway/src/app.js'),
    import('../netease-gateway/src/config.js'),
    import('../netease-gateway/src/netease-client.js'),
  ]);
  const now = 1_800_000_000_000;
  const capabilities = {
    authentication: true,
    profile: false,
    search: false,
    playlists: false,
    playlistDetails: false,
    likedSongs: false,
    recommendations: false,
    lyrics: false,
    artwork: false,
    trackMetadata: false,
    playback: false,
    audioQuality: false,
  };
  const transport = {
    async startAuth() {
      return {
        authorizationId: RUNTIME_ID,
        authorizationUrl: 'https://163cn.tv/contract-login',
        qrImageDataUrl: 'data:image/png;base64,bGl2ZS1jb250cmFjdA==',
        expiresAt: now + 600_000,
      };
    },
    async checkAuth() {
      return {
        status: 'authorized',
        account: { providerId: 'netease', id: '42', displayName: 'Contract Account', avatarUrl: '', authenticated: true },
        authorization: { runtimeId: RUNTIME_ID, expiresAt: now + 86_400_000 },
      };
    },
    async getSession() { return { authenticated: true, account: null }; },
    async logout() { return { authenticated: false }; },
  };
  const config = loadConfig({
    NETEASE_APP_ID: 'contract-app-id',
    NETEASE_PRIVATE_KEY: 'contract-private-material',
    ALLOWED_EXTENSION_ORIGINS: EXTENSION_ORIGIN,
    SESSION_SECRET: 'contract-session-secret-that-is-at-least-thirty-two-bytes',
    NETEASE_CLI_RUNTIME: 'persistent',
    NETEASE_CLI_STATE_DIR: '/tmp/daily-music-contract-state',
  }, { mode: 'production', runtimeAvailable: true, officialCapabilities: capabilities });
  const client = createNeteaseClient({ capabilities, transport });
  const gateway = createGateway({ config, client, clock: () => now, logger: { warn() {}, error() {} } });

  let cookie = '';
  const calls = [];
  async function fetchThroughGateway(url, options = {}) {
    const headers = new Headers(options.headers || {});
    if (cookie) headers.set('cookie', cookie);
    const request = new Request(String(url), {
      method: options.method || 'GET',
      headers,
      body: options.body,
      signal: options.signal,
    });
    calls.push({ path: new URL(request.url).pathname, headers: new Headers(headers), method: request.method });
    const response = await gateway.handle(request);
    const setCookies = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [];
    for (const value of setCookies) {
      const pair = value.split(';', 1)[0];
      if (/Max-Age=0/i.test(value)) cookie = '';
      else cookie = pair;
    }
    return response;
  }

  return { calls, fetchThroughGateway, gateway, getCookie: () => cookie };
}

function backgroundHarness(routeFetch) {
  const listeners = {};
  const openedTabs = [];
  const config = Object.freeze({
    version: '1.5.2',
    netease: Object.freeze({
      enabled: true,
      gatewayConfigured: true,
      gatewayUrl: GATEWAY_URL,
      gatewayOrigin: GATEWAY_URL,
      optionalOriginPattern: `${GATEWAY_URL}/*`,
    }),
  });
  const chrome = {
    runtime: {
      id: EXTENSION_ID,
      getURL(value) { return `${EXTENSION_ORIGIN}/${value}`; },
      onMessage: { addListener(listener) { listeners.message = listener; } },
    },
    action: { onClicked: { addListener() {} } },
    commands: { onCommand: { addListener() {} } },
    tabs: { async create(value) { openedTabs.push(value); return value; } },
    permissions: {
      async contains() { return true; },
      async request() { return true; },
    },
  };
  const context = vm.createContext({
    AbortController,
    Headers,
    Object,
    Promise,
    Response,
    URL,
    URLSearchParams,
    chrome,
    clearTimeout,
    console,
    fetch: routeFetch,
    importScripts() {
      context.MineRadioProviderConfig = config;
      vm.runInContext(fs.readFileSync(path.join(root, 'chrome-extension-src/providers/background-provider-routes.js'), 'utf8'), context, { filename: 'background-provider-routes.js' });
    },
    setTimeout,
  });
  vm.runInContext(fs.readFileSync(path.join(root, 'chrome-extension-src/background.js'), 'utf8'), context, { filename: 'background.js' });
  return {
    openedTabs,
    message(payload) {
      return new Promise((resolve) => {
        const keepAlive = listeners.message(payload, { id: EXTENSION_ID }, resolve);
        if (keepAlive !== true) resolve(undefined);
      });
    },
  };
}

test('published service-worker contract completes QR session and CSRF logout without exposing server state', async () => {
  const routed = await gatewayHarness();
  const background = backgroundHarness(routed.fetchThroughGateway);

  const capability = await background.message({ type: 'netease:request', operation: 'getCapabilities', params: {} });
  assert.equal(capability.ok, true);
  assert.equal(capability.data.authentication, true);
  for (const [name, enabled] of Object.entries(capability.data)) {
    if (name !== 'authentication') assert.equal(enabled, false, `${name} must stay disabled`);
  }

  const started = await background.message({ type: 'netease:request', operation: 'startAuth', params: { locale: 'en-US' } });
  assert.equal(started.ok, true);
  assert.equal(started.data.status, 'pending');
  assert.match(started.data.qrImageDataUrl, /^data:image\/png;base64,/);
  assert.equal(Object.hasOwn(started.data, 'authorizationPageOpened'), false);
  assert.equal(Object.hasOwn(started.data, 'authorizationUrl'), false);
  assert.equal(JSON.stringify(background.openedTabs), JSON.stringify([]));
  assert.doesNotMatch(JSON.stringify(started), /csrf|runtimeId|private|authorizationId/i);
  assert.match(routed.getCookie(), /^__Host-mineradio_netease=/);

  const authorized = await background.message({ type: 'netease:request', operation: 'checkAuth', params: {} });
  assert.deepEqual(JSON.parse(JSON.stringify(authorized.data)), {
    status: 'authorized',
    account: { providerId: 'netease', id: '42', displayName: 'Contract Account', avatarUrl: '', authenticated: true },
  });
  const session = await background.message({ type: 'netease:request', operation: 'getSession', params: {} });
  assert.equal(session.data.authenticated, true);
  assert.equal(session.data.account.displayName, 'Contract Account');
  assert.equal(Object.hasOwn(session.data, 'csrfToken'), false);

  const logout = await background.message({ type: 'netease:request', operation: 'logout', params: {} });
  assert.deepEqual(JSON.parse(JSON.stringify(logout)), { ok: true, data: { authenticated: false, account: null } });
  assert.equal(routed.getCookie(), '');
  assert.equal(routed.calls.at(-1).headers.has('x-mineradio-csrf'), true);
  assert.equal(routed.calls.every((call) => call.headers.get('x-mineradio-extension-origin') === EXTENSION_ORIGIN), true);
});

test('a conflicting website Origin is rejected even when it copies the published extension attestation', async () => {
  const routed = await gatewayHarness();
  const response = await routed.gateway.handle(new Request(`${GATEWAY_URL}/api/netease/capabilities`, {
    headers: {
      origin: 'https://attacker.example',
      'x-mineradio-extension-origin': EXTENSION_ORIGIN,
    },
  }));
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error.code, 'ORIGIN_FORBIDDEN');
});
