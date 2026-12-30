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

function config() {
  const netease = Object.freeze({
    enabled: true,
    networkEnabled: true,
    gatewayConfigured: true,
    gatewayUrl: 'https://netease.example',
    gatewayOrigin: 'https://netease.example',
    optionalOriginPattern: 'https://netease.example/*',
  });
  const disabled = Object.freeze({ enabled: false, networkEnabled: false, gatewayConfigured: false, gatewayUrl: '', gatewayOrigin: '', optionalOriginPattern: '' });
  const providers = Object.freeze({ netease, spotify: disabled, qq: disabled, qishui: disabled });
  return Object.freeze({ version: '1.5.2', providers, netease });
}

function backgroundHarness(options = {}) {
  const listeners = {};
  const fetchCalls = [];
  const permissionCalls = [];
  const responseQueue = (options.responses || [{ ok: true, data: { id: 'netease:42', csrfToken: 'worker-only-csrf' } }]).slice();
  const chrome = {
    runtime: {
      id: 'extension-id',
      getURL(value) { return `chrome-extension://extension-id/${value}`; },
      onMessage: { addListener(listener) { listeners.message = listener; } },
    },
    action: { onClicked: { addListener() {} } },
    commands: { onCommand: { addListener() {} } },
    tabs: { async create() {} },
    permissions: {
      async request(value) { permissionCalls.push(['request', value]); return options.permissionGranted !== false; },
      async contains(value) { permissionCalls.push(['contains', value]); return options.permissionGranted !== false; },
    },
  };
  const context = vm.createContext({
    AbortController,
    clearTimeout,
    console,
    fetch: async (url, fetchOptions) => {
      fetchCalls.push([String(url), fetchOptions]);
      const payload = responseQueue.length ? responseQueue.shift() : { ok: true, data: {} };
      if (payload === 'invalid-json') return new Response('not-json', { status: 502, headers: { 'content-type': 'text/plain' } });
      return new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } });
    },
    Headers,
    JSON,
    Object,
    Promise,
    Response,
    setTimeout,
    URL,
    URLSearchParams,
    chrome,
    importScripts() {
      context.MineRadioProviderConfig = config();
      vm.runInContext(read('chrome-extension-src/providers/background-provider-routes.js'), context, { filename: 'background-provider-routes.js' });
    },
  });
  vm.runInContext(read('chrome-extension-src/background.js'), context, { filename: 'background.js' });
  function message(payload, sender = { id: 'extension-id' }) {
    return new Promise((resolve) => {
      const keepAlive = listeners.message(payload, sender, resolve);
      if (keepAlive !== true) resolve(undefined);
    });
  }
  return { fetchCalls, message, permissionCalls };
}

test('fixed route descriptors accept NetEase and reject disabled providers before network', () => {
  const context = vm.createContext({ Object, URL, URLSearchParams });
  vm.runInContext(read('chrome-extension-src/providers/background-provider-routes.js'), context);
  const routes = context.MineRadioProviderRoutes;

  assert.deepEqual({ ...routes.describe('netease', 'getTrack', { trackId: '42' }) }, {
    method: 'GET', path: '/api/netease/tracks/42',
  });
  assert.throws(() => routes.describe('netease', 'proxy', { url: 'https://attacker.invalid' }), (error) => error.code === 'UNKNOWN_OPERATION');
  assert.throws(() => routes.describe('qishui', 'search', { query: 'song' }), (error) => error.code === 'PROVIDER_NETWORK_DISABLED');
  assert.throws(() => routes.describe('qq', 'login', {}), (error) => error.code === 'PROVIDER_NETWORK_DISABLED');
  assert.doesNotMatch(read('chrome-extension-src/providers/background-provider-routes.js'), /fetch\s*\(|XMLHttpRequest|WebSocket/);
});

test('generic provider request maps only code-defined method/path and strips worker CSRF', async () => {
  const harness = backgroundHarness();
  const result = await harness.message({
    type: 'provider:request',
    providerId: 'netease',
    operation: 'getTrack',
    params: { trackId: '42', url: 'https://attacker.invalid', method: 'DELETE', headers: { authorization: 'bad' } },
  });

  assert.equal(result.ok, true);
  assert.equal(result.data.id, 'netease:42');
  assert.doesNotMatch(JSON.stringify(result), /worker-only-csrf/);
  assert.equal(harness.fetchCalls[0][0], 'https://netease.example/api/netease/tracks/42');
  assert.equal(harness.fetchCalls[0][1].method, 'GET');
  assert.equal(harness.fetchCalls[0][1].headers.has('authorization'), false);
});

test('permission is scoped to the selected provider and disabled providers make no request', async () => {
  const harness = backgroundHarness();
  const permission = await harness.message({ type: 'provider:request-permission', providerId: 'netease' });
  const qishui = await harness.message({ type: 'provider:request', providerId: 'qishui', operation: 'search', params: { query: 'song' } });
  const qq = await harness.message({ type: 'provider:request-permission', providerId: 'qq' });

  assert.equal(permission.data.granted, true);
  assert.equal(JSON.stringify(harness.permissionCalls[0]), JSON.stringify(['request', { origins: ['https://netease.example/*'] }]));
  assert.equal(qishui.error.code, 'PROVIDER_NETWORK_DISABLED');
  assert.equal(qq.error.code, 'PROVIDER_NETWORK_DISABLED');
  assert.equal(harness.fetchCalls.length, 0);
});

test('unknown providers, malformed ids, denied permission, and non-JSON responses fail closed', async () => {
  const harness = backgroundHarness({ permissionGranted: false });
  const unknown = await harness.message({ type: 'provider:request', providerId: 'other', operation: 'getTrack', params: { trackId: '42' } });
  const malformed = await harness.message({ type: 'provider:request', providerId: 'netease', operation: 'getTrack', params: { trackId: '../secret' } });
  const denied = await harness.message({ type: 'provider:request', providerId: 'netease', operation: 'getTrack', params: { trackId: '42' } });

  assert.equal(unknown.error.code, 'UNKNOWN_PROVIDER');
  assert.equal(malformed.error.code, 'INVALID_PARAMETERS');
  assert.equal(denied.error.code, 'PERMISSION_REQUIRED');
  assert.equal(harness.fetchCalls.length, 0);

  const invalid = backgroundHarness({ responses: ['invalid-json'] });
  const invalidResult = await invalid.message({ type: 'provider:request', providerId: 'netease', operation: 'getTrack', params: { trackId: '42' } });
  assert.equal(invalidResult.error.code, 'INVALID_GATEWAY_RESPONSE');
});

test('page gateway client supports generic provider messages and the temporary NetEase alias', async () => {
  const calls = [];
  const providerConfig = config();
  const chrome = {
    runtime: {
      lastError: null,
      sendMessage(message, callback) {
        calls.push(message);
        if (message.type === 'provider:get-config') callback({ ok: true, data: providerConfig });
        else callback({ ok: true, data: { granted: true, operation: message.operation } });
      },
    },
    permissions: {
      async request(value) { calls.push({ permission: value }); return true; },
    },
  };
  const window = {};
  const context = vm.createContext({ chrome, Error, Object, Promise, String, window, setTimeout, clearTimeout });
  vm.runInContext(read('chrome-extension-src/providers/gateway-client.js'), context);
  const client = window.MineRadioGatewayClient;

  await client.getConfig();
  await client.requestPermission('netease');
  await client.request('netease', 'getTrack', { trackId: '42' });
  await client.request('getSession', {});

  assert.equal(JSON.stringify(calls[1]), JSON.stringify({ permission: { origins: ['https://netease.example/*'] } }));
  assert.equal(JSON.stringify(calls[2]), JSON.stringify({ type: 'provider:request', providerId: 'netease', operation: 'getTrack', params: { trackId: '42' } }));
  assert.equal(JSON.stringify(calls[3]), JSON.stringify({ type: 'netease:request', operation: 'getSession', params: {} }));
});
