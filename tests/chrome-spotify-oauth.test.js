'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const EXTENSION_ID = 'ebedknclnfgfbfdbcefeaoebaaokffah';
const ORIGIN = `chrome-extension://${EXTENSION_ID}`;
const REDIRECT = `https://${EXTENSION_ID}.chromiumapp.org/spotify`;
const SCOPES = 'user-read-private user-library-read playlist-read-private playlist-read-collaborative';
const STATE = 'one-time-state-value-1234567890ABCDE';

function authorizationUrl(overrides = {}) {
  const url = new URL('https://accounts.spotify.com/authorize');
  url.search = new URLSearchParams({
    response_type: 'code', client_id: 'public-client-id', redirect_uri: REDIRECT,
    scope: SCOPES, state: STATE, code_challenge_method: 'S256',
    code_challenge: 'valid-pkce-challenge-value-1234567890ABCDEFG', ...overrides,
  });
  return url.toString();
}

function harness(options = {}) {
  const listeners = {};
  const fetchCalls = [];
  const identityCalls = [];
  const permissionCalls = [];
  let pendingIdentityCallback = null;
  const configured = options.configured !== false;
  const spotify = configured ? Object.freeze({
    id: 'spotify', enabled: true, networkEnabled: true, gatewayConfigured: true,
    gatewayUrl: 'https://spotify-gateway.example', gatewayOrigin: 'https://spotify-gateway.example',
    optionalOriginPattern: 'https://spotify-gateway.example/*', authMode: 'oauth',
  }) : Object.freeze({ id: 'spotify', enabled: false, networkEnabled: false, gatewayConfigured: false, gatewayUrl: '', gatewayOrigin: '', optionalOriginPattern: '', authMode: 'oauth' });
  const disabled = Object.freeze({ enabled: false, networkEnabled: false, gatewayConfigured: false, gatewayUrl: '', gatewayOrigin: '', optionalOriginPattern: '' });
  const providers = Object.freeze({ netease: disabled, spotify, qq: disabled, qishui: disabled });
  const config = Object.freeze({ version: '1.5.2', providers, netease: providers.netease });
  const responses = (options.responses || [
    { ok: true, data: { authenticated: false, account: null, csrfToken: 'worker-only-csrf' } },
    { ok: true, data: { authorizationUrl: authorizationUrl(), expiresAt: Date.now() + 600000 } },
    { ok: true, data: {
      authenticated: true,
      accessToken: 'must-not-reach-page',
      refreshToken: 'must-not-reach-page-either',
      account: { id: 'stable', displayName: '用户 Display', avatarUrl: 'https://i.scdn.co/image/safe', accessToken: 'nested-secret' },
    } },
  ]).slice();
  const chrome = {
    runtime: {
      id: EXTENSION_ID,
      lastError: null,
      getURL(value) { return `${ORIGIN}/${value}`; },
      onMessage: { addListener(listener) { listeners.message = listener; } },
    },
    identity: {
      getRedirectURL(pathname) { identityCalls.push(['redirect', pathname]); return REDIRECT; },
      launchWebAuthFlow(details, callback) {
        identityCalls.push(['launch', details]);
        if (options.deferIdentity) { pendingIdentityCallback = callback; return; }
        if (options.cancelled) { chrome.runtime.lastError = { message: 'The user did not approve access.' }; callback(); chrome.runtime.lastError = null; return; }
        callback(options.callbackUrl || `${REDIRECT}?code=official-code&state=${STATE}`);
      },
    },
    action: { onClicked: { addListener() {} } },
    commands: { onCommand: { addListener() {} } },
    tabs: { async create() {} },
    permissions: {
      async request(value) { permissionCalls.push(['request', value]); return options.permissionGranted !== false; },
      async contains(value) { permissionCalls.push(['contains', value]); return options.permissionGranted !== false; },
    },
  };
  const testSetTimeout = options.immediateOAuthTimeout
    ? function (callback, delay) {
      if (delay === 120000) { queueMicrotask(callback); return 99999; }
      return setTimeout(callback, delay);
    }
    : setTimeout;
  const context = vm.createContext({
    AbortController, clearTimeout, console, Headers, JSON, Object, Promise, Response,
    queueMicrotask, setTimeout: testSetTimeout, URL, URLSearchParams, chrome,
    fetch: async (url, init) => {
      fetchCalls.push([String(url), init]);
      const payload = responses.shift() || { ok: true, data: {} };
      return new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } });
    },
    importScripts() {
      context.MineRadioProviderConfig = config;
      vm.runInContext(read('chrome-extension-src/providers/background-provider-routes.js'), context, { filename: 'background-provider-routes.js' });
    },
  });
  vm.runInContext(read('chrome-extension-src/background.js'), context, { filename: 'background.js' });
  function message(payload, sender = { id: EXTENSION_ID }) {
    return new Promise((resolve) => {
      const keepAlive = listeners.message(payload, sender, resolve);
      if (keepAlive !== true) resolve(undefined);
    });
  }
  return {
    fetchCalls, identityCalls, message, permissionCalls,
    finishIdentity(value) {
      assert.equal(typeof pendingIdentityCallback, 'function');
      const callback = pendingIdentityCallback;
      pendingIdentityCallback = null;
      callback(value || `${REDIRECT}?code=official-code&state=${STATE}`);
    },
  };
}

test('Spotify fixed route descriptors expose read-only gateway operations only', () => {
  const context = vm.createContext({ Object, URL, URLSearchParams });
  vm.runInContext(read('chrome-extension-src/providers/background-provider-routes.js'), context);
  const routes = context.MineRadioProviderRoutes;
  assert.deepEqual({ ...routes.describe('spotify', 'getSavedTracks', { limit: 20, offset: 0 }) }, { method: 'GET', path: '/api/spotify/saved-tracks?limit=20&offset=0' });
  assert.deepEqual(JSON.parse(JSON.stringify(routes.describe('spotify', 'startOAuth', {}))), { method: 'POST', path: '/api/spotify/auth/start', body: {} });
  for (const operation of ['getPlayback', 'getLyrics', 'writePlaylist', 'proxy']) {
    assert.throws(() => routes.describe('spotify', operation, { url: 'https://attacker.invalid' }), (error) => error.code === 'UNKNOWN_OPERATION');
  }
});

test('worker-only OAuth validates official authorization and callback URLs, then returns only safe account state', async () => {
  const h = harness();
  const result = await h.message({ type: 'provider:begin-oauth', providerId: 'spotify' });
  assert.equal(result.ok, true);
  assert.equal(result.data.account.displayName, '用户 Display');
  assert.doesNotMatch(JSON.stringify(result), /official-code|one-time-state|worker-only-csrf|code_challenge|must-not-reach-page|nested-secret|accessToken|refreshToken/i);
  assert.deepEqual(h.identityCalls[0], ['redirect', 'spotify']);
  assert.equal(h.identityCalls[1][0], 'launch');
  assert.equal(h.identityCalls[1][1].interactive, true);
  assert.equal(new URL(h.identityCalls[1][1].url).hostname, 'accounts.spotify.com');
  assert.equal(h.fetchCalls[0][0], 'https://spotify-gateway.example/api/spotify/session');
  assert.equal(h.fetchCalls[1][0], 'https://spotify-gateway.example/api/spotify/auth/start');
  assert.equal(h.fetchCalls[1][1].headers.get('x-mineradio-csrf'), 'worker-only-csrf');
  assert.equal(h.fetchCalls[2][0], 'https://spotify-gateway.example/api/spotify/auth/complete');
  assert.match(h.fetchCalls[2][1].body, /official-code/);
});

test('page messages cannot invoke OAuth start/complete routes directly', async () => {
  const h = harness();
  const start = await h.message({ type: 'provider:request', providerId: 'spotify', operation: 'startOAuth', params: {} });
  const complete = await h.message({ type: 'provider:request', providerId: 'spotify', operation: 'completeOAuth', params: { callbackUrl: `${REDIRECT}?code=x&state=y` } });
  assert.equal(start.error.code, 'OPERATION_FORBIDDEN');
  assert.equal(complete.error.code, 'OPERATION_FORBIDDEN');
  assert.equal(h.fetchCalls.length, 0);
  assert.equal(h.identityCalls.length, 0);
});

test('cancel, wrong redirect, invalid authorization URL, and missing configuration fail closed', async () => {
  assert.equal((await harness({ cancelled: true }).message({ type: 'provider:begin-oauth', providerId: 'spotify' })).error.code, 'OAUTH_CANCELLED');
  assert.equal((await harness({ callbackUrl: 'https://attacker.example/?code=x&state=y' }).message({ type: 'provider:begin-oauth', providerId: 'spotify' })).error.code, 'OAUTH_REDIRECT_INVALID');
  const badAuth = harness({ responses: [
    { ok: true, data: { authenticated: false, csrfToken: 'worker-only-csrf' } },
    { ok: true, data: { authorizationUrl: authorizationUrl({ redirect_uri: 'https://attacker.example/callback' }) } },
  ] });
  assert.equal((await badAuth.message({ type: 'provider:begin-oauth', providerId: 'spotify' })).error.code, 'INVALID_GATEWAY_RESPONSE');
  const missing = harness({ configured: false });
  assert.equal((await missing.message({ type: 'provider:begin-oauth', providerId: 'spotify' })).error.code, 'GATEWAY_NOT_CONFIGURED');
  assert.equal(missing.identityCalls.length, 0);
});

test('state mismatch, provider denial, replay while active, and timeout are normalized', async () => {
  const mismatch = await harness({ callbackUrl: `${REDIRECT}?code=official-code&state=wrong-state-value-1234567890ABCDE` })
    .message({ type: 'provider:begin-oauth', providerId: 'spotify' });
  assert.equal(mismatch.error.code, 'OAUTH_REDIRECT_INVALID');

  const denied = harness({
    callbackUrl: `${REDIRECT}?error=access_denied&state=${STATE}`,
    responses: [
      { ok: true, data: { authenticated: false, csrfToken: 'worker-only-csrf' } },
      { ok: true, data: { authorizationUrl: authorizationUrl() } },
      { ok: false, error: { code: 'OAUTH_ACCESS_DENIED', message: 'Spotify authorization was cancelled' } },
    ],
  });
  assert.equal((await denied.message({ type: 'provider:begin-oauth', providerId: 'spotify' })).error.code, 'OAUTH_ACCESS_DENIED');

  const active = harness({ deferIdentity: true });
  const first = active.message({ type: 'provider:begin-oauth', providerId: 'spotify' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal((await active.message({ type: 'provider:begin-oauth', providerId: 'spotify' })).error.code, 'OAUTH_IN_PROGRESS');
  active.finishIdentity();
  assert.equal((await first).ok, true);

  const timeout = await harness({ immediateOAuthTimeout: true, deferIdentity: true }).message({ type: 'provider:begin-oauth', providerId: 'spotify' });
  assert.equal(timeout.error.code, 'OAUTH_TIMEOUT');
});

test('permission denial prevents every gateway and identity call', async () => {
  const h = harness({ permissionGranted: false });
  const result = await h.message({ type: 'provider:begin-oauth', providerId: 'spotify' });
  assert.equal(result.error.code, 'PERMISSION_REQUIRED');
  assert.equal(h.fetchCalls.length, 0);
  assert.equal(h.identityCalls.length, 0);
});
