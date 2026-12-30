'use strict';

importScripts(
  'provider-config.js',
  'providers/background-provider-routes.js',
  'google-sync-config.js',
  'google-sync/drive-client.js',
  'google-sync/background-controller.js'
);

(function initializeMineRadioBackground(global) {
  var config = global.MineRadioProviderConfig || Object.freeze({ providers: Object.freeze({}) });
  var routes = global.MineRadioProviderRoutes;
  if (!routes) throw new Error('MineRadio provider routes did not initialize');
  var googleConfig = global.MineRadioGoogleSyncConfig || Object.freeze({ enabled: false, clientConfigured: false });
  var googleController = null;

  // Remembers a sign-out while Chrome has stopped this worker or the browser was closed. Holds only
  // a session number and whether the account is signed out: no token and no account details.
  function googleSessionStore() {
    function open() {
      return new Promise(function (resolve, reject) {
        var request = indexedDB.open('daily-music-google-session', 1);
        request.onupgradeneeded = function () { request.result.createObjectStore('session'); };
        request.onsuccess = function () { resolve(request.result); };
        request.onerror = function () { reject(request.error); };
      });
    }
    return {
      load: async function () {
        var db = await open();
        try {
          return await new Promise(function (resolve, reject) {
            var request = db.transaction('session').objectStore('session').get('current');
            request.onsuccess = function () { resolve(request.result || null); };
            request.onerror = function () { reject(request.error); };
          });
        } finally { db.close(); }
      },
      save: async function (value) {
        var db = await open();
        try {
          await new Promise(function (resolve, reject) {
            var change = db.transaction('session', 'readwrite');
            change.objectStore('session').put(value, 'current');
            change.oncomplete = resolve;
            change.onerror = change.onabort = function () { reject(change.error); };
          });
        } finally { db.close(); }
      }
    };
  }
  if (global.MineRadioGoogleDriveClient && global.MineRadioGoogleBackgroundController) {
    var googleDriveClient = global.MineRadioGoogleDriveClient.create({
      fetch: global.fetch.bind(global),
      apiOrigin: googleConfig.apiOrigin || 'https://www.googleapis.com'
    });
    googleController = global.MineRadioGoogleBackgroundController.create({
      chrome: chrome,
      config: googleConfig,
      driveClient: googleDriveClient,
      sessionStore: googleSessionStore(),
      maxDocumentBytes: global.MineRadioGoogleDriveClient.MAX_DOCUMENT_BYTES
    });
  }
  var csrfTokens = Object.create(null);
  var MAX_RESPONSE_BYTES = 1024 * 1024;
  var spotifyOAuthActive = false;

  function openPlayer() {
    return chrome.tabs.create({ url: chrome.runtime.getURL('app/index.html') });
  }

  function providerError(code, message, retryable) {
    return { ok: false, error: { code: code, message: message, retryable: retryable === true } };
  }

  function spotifySafeOAuthResult(envelope) {
    if (!envelope || envelope.ok !== true || !envelope.data || envelope.data.authenticated !== true) {
      return envelope && envelope.ok === false ? envelope : providerError('INVALID_GATEWAY_RESPONSE', 'The Spotify gateway returned an invalid account response');
    }
    var source = envelope.data.account;
    if (!source || typeof source !== 'object') return providerError('INVALID_GATEWAY_RESPONSE', 'The Spotify gateway returned an invalid account response');
    var id = String(source.id == null ? '' : source.id).slice(0, 128);
    if (!id) return providerError('INVALID_GATEWAY_RESPONSE', 'The Spotify gateway returned an invalid account response');
    return {
      ok: true,
      data: {
        authenticated: true,
        account: {
          id: id,
          displayName: String(source.displayName == null ? '' : source.displayName).slice(0, 500),
          avatarUrl: String(source.avatarUrl == null ? '' : source.avatarUrl).slice(0, 2048),
          authenticated: true
        }
      }
    };
  }

  function providerMap() {
    if (config.providers && typeof config.providers === 'object') return config.providers;
    return config.netease ? { netease: config.netease } : {};
  }

  function providerConfiguration(providerId) {
    return providerMap()[String(providerId || '').trim().toLowerCase()] || null;
  }

  function publicProvider(providerId, source) {
    source = source && typeof source === 'object' ? source : {};
    return Object.freeze({
      id: String(source.id || providerId),
      enabled: source.enabled === true,
      networkEnabled: source.networkEnabled === true || (providerId === 'netease' && source.enabled === true),
      gatewayConfigured: source.gatewayConfigured === true,
      gatewayUrl: String(source.gatewayUrl || ''),
      gatewayOrigin: String(source.gatewayOrigin || ''),
      optionalOriginPattern: String(source.optionalOriginPattern || ''),
      authMode: String(source.authMode || (providerId === 'netease' ? 'qr' : 'none'))
    });
  }

  function publicConfig() {
    var providers = {};
    Object.keys(providerMap()).forEach(function (id) { providers[id] = publicProvider(id, providerConfiguration(id)); });
    if (!providers.netease) providers.netease = publicProvider('netease', {});
    providers = Object.freeze(providers);
    return Object.freeze({ version: config.version, providers: providers, netease: providers.netease });
  }

  function configuredProvider(providerId) {
    var provider = String(providerId || '').trim().toLowerCase();
    var source = providerConfiguration(provider);
    if (!source) throw Object.assign(new Error('Unknown music provider'), { code: 'UNKNOWN_PROVIDER' });
    if ((provider === 'qq' || provider === 'qishui') && source.networkEnabled !== true) {
      throw Object.assign(new Error('This provider has no approved network integration'), { code: 'PROVIDER_NETWORK_DISABLED' });
    }
    var networkEnabled = source.networkEnabled === true || (provider === 'netease' && source.enabled === true);
    if (!source.enabled || !networkEnabled || !source.gatewayConfigured || !source.gatewayUrl || !source.optionalOriginPattern) {
      throw Object.assign(new Error('The provider gateway is not configured'), { code: 'GATEWAY_NOT_CONFIGURED' });
    }
    return source;
  }

  async function hasGatewayPermission(providerId, provider) {
    return chrome.permissions.contains({ origins: [provider.optionalOriginPattern] });
  }

  async function requestProviderPermission(providerId) {
    var provider;
    try { provider = configuredProvider(providerId); }
    catch (error) { return providerError(error.code || 'GATEWAY_NOT_CONFIGURED', error.message || 'The provider gateway is not configured'); }
    try {
      var granted = await chrome.permissions.request({ origins: [provider.optionalOriginPattern] });
      return { ok: true, data: { granted: granted === true } };
    } catch (_) {
      return providerError('PERMISSION_DENIED', 'Gateway permission was not granted');
    }
  }

  function uiSafeEnvelope(providerId, envelope) {
    if (!envelope || typeof envelope !== 'object') return providerError('INVALID_GATEWAY_RESPONSE', 'The gateway returned an invalid response');
    if (envelope.data && typeof envelope.data === 'object' && envelope.data.csrfToken) csrfTokens[providerId] = String(envelope.data.csrfToken);
    if (!envelope.ok) return providerError(String(envelope.error && envelope.error.code || 'GATEWAY_ERROR'), String(envelope.error && envelope.error.message || 'The gateway request failed'), envelope.error && envelope.error.retryable);
    var data = envelope.data && typeof envelope.data === 'object' ? Object.assign({}, envelope.data) : envelope.data;
    if (data && typeof data === 'object') delete data.csrfToken;
    return { ok: true, data: data };
  }

  async function readEnvelope(response) {
    var text = await response.text();
    if (text.length > MAX_RESPONSE_BYTES) throw Object.assign(new Error('The gateway response is too large'), { code: 'INVALID_GATEWAY_RESPONSE' });
    try { return JSON.parse(text); }
    catch (_) { throw Object.assign(new Error('The gateway returned invalid JSON'), { code: 'INVALID_GATEWAY_RESPONSE' }); }
  }

  async function providerRequest(providerId, operation, params, internalOptions) {
    var provider = String(providerId || '').trim().toLowerCase();
    internalOptions = internalOptions && typeof internalOptions === 'object' ? internalOptions : {};
    var descriptor;
    try { descriptor = routes.describe(provider, operation, params); }
    catch (error) { return providerError(error.code || 'INVALID_PARAMETERS', error.message || 'Invalid request'); }
    var providerConfig;
    try { providerConfig = configuredProvider(provider); }
    catch (error) { return providerError(error.code || 'GATEWAY_NOT_CONFIGURED', error.message || 'The provider gateway is not configured'); }
    if (!await hasGatewayPermission(provider, providerConfig)) return providerError('PERMISSION_REQUIRED', 'Permission to contact the provider gateway is required');
    var headers = new Headers({
      accept: 'application/json',
      'x-mineradio-extension-origin': 'chrome-extension://' + chrome.runtime.id
    });
    var request = { method: descriptor.method, headers: headers, credentials: 'include' };
    if (descriptor.body) {
      headers.set('content-type', 'application/json');
      request.body = JSON.stringify(descriptor.body);
    }
    if (descriptor.method === 'POST' && operation !== 'startAuth') {
      // The MV3 service worker can be stopped while idle, which forgets the in-memory CSRF token.
      // Sign-out must still work afterwards, so restore the session (read-only) to obtain a fresh token.
      if (!csrfTokens[provider] && operation === 'logout') {
        await providerRequest(provider, 'getSession', {});
      }
      if (!csrfTokens[provider]) return providerError('SESSION_REQUIRED', 'Restore the provider session before changing it');
      headers.set('x-mineradio-csrf', csrfTokens[provider]);
    }
    var controller = new AbortController();
    request.signal = controller.signal;
    // QR creation and status checks run the official CLI on the gateway, which needs more than a plain read.
    var deadlineMs = operation === 'startAuth' || operation === 'checkAuth' ? 28000 : 10000;
    var timer = setTimeout(function () { controller.abort(); }, deadlineMs);
    try {
      var response = await fetch(providerConfig.gatewayUrl + descriptor.path, request);
      var envelope = await readEnvelope(response);
      var safe = uiSafeEnvelope(provider, envelope);
      if ((operation === 'startAuth' || operation === 'startOAuth') && safe.ok === true) {
        var authorizationUrl = routes.officialAuthorizationUrl(provider, operation, safe.data && safe.data.authorizationUrl, internalOptions.expectedRedirect);
        if (!authorizationUrl) return providerError('INVALID_GATEWAY_RESPONSE', 'The gateway returned an invalid provider authorization URL');
        if (internalOptions.keepAuthorizationUrl === true) safe.data.authorizationUrl = authorizationUrl;
        else delete safe.data.authorizationUrl;
      }
      if (operation === 'logout' && safe.ok === true) delete csrfTokens[provider];
      return safe;
    } catch (error) {
      if (error && error.code === 'INVALID_GATEWAY_RESPONSE') return providerError(error.code, error.message);
      return providerError(error && error.name === 'AbortError' ? 'GATEWAY_TIMEOUT' : 'GATEWAY_OFFLINE', 'The provider gateway is unavailable', true);
    } finally {
      clearTimeout(timer);
    }
  }

  function spotifyRedirectUrl() {
    if (!chrome.identity || typeof chrome.identity.getRedirectURL !== 'function') {
      throw Object.assign(new Error('Spotify OAuth is unavailable'), { code: 'OAUTH_UNAVAILABLE' });
    }
    var redirect = String(chrome.identity.getRedirectURL('spotify') || '');
    var expected = 'https://' + chrome.runtime.id + '.chromiumapp.org/spotify';
    if (redirect !== expected) throw Object.assign(new Error('Spotify OAuth redirect does not match this extension'), { code: 'OAUTH_REDIRECT_INVALID' });
    return redirect;
  }

  function launchSpotifyAuthorization(url) {
    return new Promise(function (resolve, reject) {
      if (!chrome.identity || typeof chrome.identity.launchWebAuthFlow !== 'function') {
        reject(Object.assign(new Error('Spotify OAuth is unavailable'), { code: 'OAUTH_UNAVAILABLE' }));
        return;
      }
      var settled = false;
      var timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        reject(Object.assign(new Error('Spotify authorization timed out'), { code: 'OAUTH_TIMEOUT', retryable: true }));
      }, 120000);
      try {
        chrome.identity.launchWebAuthFlow({ url: url, interactive: true }, function (callbackUrl) {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          var runtimeError = chrome.runtime.lastError;
          if (runtimeError || !callbackUrl) {
            reject(Object.assign(new Error('Spotify authorization was cancelled'), { code: 'OAUTH_CANCELLED' }));
            return;
          }
          resolve(String(callbackUrl));
        });
      } catch (_) {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(Object.assign(new Error('Spotify authorization could not start'), { code: 'OAUTH_UNAVAILABLE' }));
        }
      }
    });
  }

  async function beginSpotifyOAuth() {
    if (spotifyOAuthActive) return providerError('OAUTH_IN_PROGRESS', 'Spotify authorization is already in progress');
    var provider;
    try { provider = configuredProvider('spotify'); }
    catch (error) { return providerError(error.code || 'GATEWAY_NOT_CONFIGURED', error.message || 'The Spotify gateway is not configured'); }
    if (!await hasGatewayPermission('spotify', provider)) return providerError('PERMISSION_REQUIRED', 'Permission to contact the Spotify gateway is required');
    var redirect;
    try { redirect = spotifyRedirectUrl(); }
    catch (error) { return providerError(error.code || 'OAUTH_REDIRECT_INVALID', error.message || 'Spotify OAuth is unavailable'); }
    spotifyOAuthActive = true;
    try {
      var session = await providerRequest('spotify', 'getSession', {});
      if (!session.ok) return session;
      var start = await providerRequest('spotify', 'startOAuth', {}, { expectedRedirect: redirect, keepAuthorizationUrl: true });
      if (!start.ok) return start;
      var expectedState = new URL(start.data.authorizationUrl).searchParams.get('state');
      var callbackUrl = await launchSpotifyAuthorization(start.data.authorizationUrl);
      var safeCallback = routes.officialCallbackUrl('spotify', callbackUrl, redirect, expectedState);
      if (!safeCallback) return providerError('OAUTH_REDIRECT_INVALID', 'Spotify returned an invalid authorization redirect');
      return spotifySafeOAuthResult(await providerRequest('spotify', 'completeOAuth', { callbackUrl: safeCallback }));
    } catch (error) {
      return providerError(error && error.code || 'OAUTH_FAILED', error && error.message || 'Spotify authorization failed', error && error.retryable);
    } finally {
      spotifyOAuthActive = false;
    }
  }

  chrome.action.onClicked.addListener(openPlayer);
  chrome.commands.onCommand.addListener(function (command) {
    if (command === 'open-player') openPlayer();
  });

  chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
    if (!message || typeof message !== 'object') return false;
    if (sender && sender.id && sender.id !== chrome.runtime.id) {
      sendResponse(providerError('SENDER_FORBIDDEN', 'The message sender is not allowed'));
      return false;
    }
    if (message.type === 'open-player') {
      openPlayer().then(function () { sendResponse({ ok: true }); }).catch(function (error) {
        sendResponse(providerError('OPEN_FAILED', String(error && error.message || error)));
      });
      return true;
    }
    if (message.type === 'provider:get-config') {
      sendResponse({ ok: true, data: publicConfig() });
      return false;
    }
    if (message.type === 'provider:request-permission') {
      requestProviderPermission(String(message.providerId || 'netease')).then(sendResponse);
      return true;
    }
    if (message.type === 'provider:request') {
      if (String(message.providerId || '') === 'spotify' && (message.operation === 'startOAuth' || message.operation === 'completeOAuth')) {
        sendResponse(providerError('OPERATION_FORBIDDEN', 'Spotify OAuth is available only through the worker authorization flow'));
        return false;
      }
      providerRequest(String(message.providerId || ''), String(message.operation || ''), message.params).then(sendResponse);
      return true;
    }
    if (message.type === 'provider:begin-oauth') {
      if (String(message.providerId || '') !== 'spotify') {
        sendResponse(providerError('UNKNOWN_PROVIDER', 'Unknown OAuth provider'));
        return false;
      }
      beginSpotifyOAuth().then(sendResponse);
      return true;
    }
    if (message.type === 'netease:request') {
      providerRequest('netease', String(message.operation || ''), message.params).then(sendResponse);
      return true;
    }
    if (String(message.type || '').indexOf('google:') === 0) {
      if (!googleController) {
        sendResponse(providerError('GOOGLE_SYNC_NOT_CONFIGURED', 'Google Sync is not configured'));
        return false;
      }
      googleController.handle(message, sender).then(sendResponse);
      return true;
    }
    return false;
  });
})(globalThis);
