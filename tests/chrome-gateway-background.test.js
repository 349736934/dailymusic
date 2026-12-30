'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');

function createHarness(options = {}) {
  const listeners = {};
  const fetchCalls = [];
  const openedTabs = [];
  const permissionCalls = [];
  const config = options.config || Object.freeze({
    version: '1.4.0',
    netease: Object.freeze({
      enabled: true,
      gatewayConfigured: true,
      gatewayUrl: 'https://api.example.com',
      gatewayOrigin: 'https://api.example.com',
      optionalOriginPattern: 'https://api.example.com/*',
    }),
  });
  const chrome = {
    runtime: {
      id: 'extension-id',
      getURL(value) { return `chrome-extension://extension-id/${value}`; },
      onMessage: { addListener(listener) { listeners.message = listener; } },
    },
    action: { onClicked: { addListener(listener) { listeners.action = listener; } } },
    commands: { onCommand: { addListener(listener) { listeners.command = listener; } } },
    tabs: { async create(value) { openedTabs.push(value); return value; } },
    permissions: {
      async request(value) { permissionCalls.push(['request', value]); return options.permissionGranted !== false; },
      async contains(value) { permissionCalls.push(['contains', value]); return options.permissionGranted !== false; },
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
    fetch: async (url, fetchOptions) => {
      fetchCalls.push([String(url), fetchOptions]);
      const body = options.response || { ok: true, data: { id: 'netease:42', csrfToken: 'worker-only-csrf' } };
      return new Response(JSON.stringify(body), { status: options.responseStatus || 200, headers: { 'content-type': 'application/json' } });
    },
    importScripts() {
      context.MineRadioProviderConfig = config;
      vm.runInContext(fs.readFileSync(path.join(root, 'chrome-extension-src/providers/background-provider-routes.js'), 'utf8'), context, { filename: 'background-provider-routes.js' });
    },
    setTimeout,
  });
  vm.runInContext(fs.readFileSync(path.join(root, 'chrome-extension-src/background.js'), 'utf8'), context, { filename: 'background.js' });

  function message(payload, sender = { id: 'extension-id' }) {
    return new Promise((resolve) => {
      const keepAlive = listeners.message(payload, sender, resolve);
      if (keepAlive !== true) resolve(undefined);
    });
  }
  return { fetchCalls, listeners, message, openedTabs, permissionCalls };
}

test('startAuth preserves the QR but never opens or exposes the one-time NetEase authorization URL', async () => {
  const harness = createHarness({
    response: {
      ok: true,
      data: {
        status: 'pending',
        authorizationUrl: 'https://163cn.tv/unit-login',
        qrImageDataUrl: 'data:image/png;base64,dW5pdA==',
        expiresAt: 1_800_000_600_000,
        csrfToken: 'unit-csrf',
      },
    },
  });

  const result = await harness.message({ type: 'netease:request', operation: 'startAuth', params: { locale: 'en-US', installationToken: 'A'.repeat(43) } });

  assert.equal(result.ok, true);
  assert.equal(Object.hasOwn(result.data, 'authorizationPageOpened'), false);
  assert.equal(Object.hasOwn(result.data, 'authorizationUrl'), false);
  assert.deepEqual(harness.openedTabs, []);
  assert.deepEqual(JSON.parse(harness.fetchCalls[0][1].body), { locale: 'en-US', installationToken: 'A'.repeat(43) });
});

test('startAuth fails closed when the gateway returns a foreign authorization URL', async () => {
  const harness = createHarness({
    response: {
      ok: true,
      data: {
        status: 'pending',
        authorizationUrl: 'https://attacker.invalid/login',
        qrImageDataUrl: 'data:image/png;base64,dW5pdA==',
        expiresAt: 1_800_000_600_000,
        csrfToken: 'unit-csrf',
      },
    },
  });

  const result = await harness.message({ type: 'netease:request', operation: 'startAuth', params: { locale: 'en-US' } });

  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'INVALID_GATEWAY_RESPONSE');
  assert.deepEqual(harness.openedTabs, []);
});

test('background preserves player-opening behavior and returns only public provider config', async () => {
  const harness = createHarness();
  assert.equal(typeof harness.listeners.action, 'function');
  assert.equal(typeof harness.listeners.command, 'function');
  const result = await harness.message({ type: 'provider:get-config' });
  assert.equal(result.ok, true);
  assert.equal(result.data.netease.gatewayUrl, 'https://api.example.com');
  assert.doesNotMatch(JSON.stringify(result), /private|secret|token|csrf/i);
});

test('optional host access is requested only through the explicit permission message', async () => {
  const harness = createHarness({ permissionGranted: true });
  assert.equal((await harness.message({ type: 'provider:request-permission' })).data.granted, true);
  assert.equal(JSON.stringify(harness.permissionCalls[0]), JSON.stringify(['request', { origins: ['https://api.example.com/*'] }]));
  assert.equal(harness.fetchCalls.length, 0);
});

test('typed NetEase operations map to fixed paths and safe Fetch options', async () => {
  const harness = createHarness();
  const result = await harness.message({
    type: 'netease:request',
    operation: 'getTrack',
    params: { trackId: '42', url: 'https://attacker.invalid', method: 'DELETE', headers: { authorization: 'bad' } },
  });

  assert.equal(result.ok, true);
  assert.equal(result.data.id, 'netease:42');
  assert.doesNotMatch(JSON.stringify(result), /worker-only-csrf/);
  assert.equal(harness.fetchCalls.length, 1);
  assert.equal(harness.fetchCalls[0][0], 'https://api.example.com/api/netease/tracks/42');
  assert.equal(harness.fetchCalls[0][1].method, 'GET');
  assert.equal(harness.fetchCalls[0][1].credentials, 'include');
  assert.equal(harness.fetchCalls[0][1].headers.has('authorization'), false);
  assert.equal(harness.fetchCalls[0][1].headers.get('x-mineradio-extension-origin'), 'chrome-extension://extension-id');
});

test('official contract inspection maps to one fixed authenticated gateway path', async () => {
  const harness = createHarness({
    response: { ok: true, data: { commandNames: ['search'], lines: ['search song'] } },
  });
  const result = await harness.message({
    type: 'netease:request',
    operation: 'inspectOfficialContract',
    params: { url: 'https://attacker.invalid', command: 'logout' },
  });

  assert.equal(result.ok, true);
  assert.deepEqual(Array.from(result.data.commandNames), ['search']);
  assert.equal(harness.fetchCalls[0][0], 'https://api.example.com/api/netease/contract');
  assert.equal(harness.fetchCalls[0][1].method, 'GET');
  assert.equal(harness.fetchCalls[0][1].credentials, 'include');
});

test('unknown operations and malformed parameters fail before permission checks or fetch', async () => {
  const harness = createHarness();
  const unknown = await harness.message({ type: 'netease:request', operation: 'proxy', params: { url: 'https://attacker.invalid' } });
  const malformed = await harness.message({ type: 'netease:request', operation: 'getTrack', params: { trackId: '../secret' } });
  const search = await harness.message({ type: 'netease:request', operation: 'search', params: { query: '', limit: 9999 } });

  assert.equal(unknown.ok, false);
  assert.equal(unknown.error.code, 'UNKNOWN_OPERATION');
  assert.equal(malformed.error.code, 'INVALID_PARAMETERS');
  assert.equal(search.error.code, 'INVALID_PARAMETERS');
  assert.equal(harness.fetchCalls.length, 0);
  assert.equal(harness.permissionCalls.length, 0);
});

test('a denied optional permission or unconfigured gateway fails without network access', async () => {
  const denied = createHarness({ permissionGranted: false });
  const deniedResult = await denied.message({ type: 'netease:request', operation: 'getCapabilities', params: {} });
  assert.equal(deniedResult.error.code, 'PERMISSION_REQUIRED');
  assert.equal(denied.fetchCalls.length, 0);

  const unconfigured = createHarness({ config: Object.freeze({
    version: '1.4.0',
    netease: Object.freeze({ enabled: false, gatewayConfigured: false, gatewayUrl: '', gatewayOrigin: '', optionalOriginPattern: '' }),
  }) });
  const result = await unconfigured.message({ type: 'netease:request', operation: 'getCapabilities', params: {} });
  assert.equal(result.error.code, 'GATEWAY_NOT_CONFIGURED');
  assert.equal(unconfigured.fetchCalls.length, 0);
});

test('messages from another extension id are rejected', async () => {
  const harness = createHarness();
  const result = await harness.message({ type: 'provider:get-config' }, { id: 'different-extension' });
  assert.equal(result.error.code, 'SENDER_FORBIDDEN');
});
