'use strict';

(function initializeMineRadioGatewayClient(global) {
  var cachedConfig = null;

  function getProviderConfig(providerId) {
    var id = String(providerId || 'netease');
    var providers = cachedConfig && cachedConfig.providers || {};
    if (providers[id]) return providers[id];
    if (id === 'netease' && cachedConfig && cachedConfig.netease) return cachedConfig.netease;
    return {};
  }

  function makeError(payload) {
    var source = payload && payload.error || payload || {};
    var error = new Error(String(source.message || 'The MineRadio gateway request failed'));
    error.name = 'MineRadioGatewayError';
    error.code = String(source.code || 'GATEWAY_ERROR');
    error.retryable = source.retryable === true;
    return error;
  }

  function send(message) {
    return new Promise(function (resolve, reject) {
      var settled = false;
      var interactive = message.type === 'provider:begin-oauth' || message.type === 'provider:request-permission';
      // QR creation and status checks run the official CLI on the gateway (cold start + resume slices),
      // so they get a longer allowance than ordinary reads. The worker's own deadline is shorter than this.
      var longRunning = message.operation === 'startAuth' || message.operation === 'checkAuth';
      var timer = setTimeout(function () {
        finish(reject, makeError({ code: 'GATEWAY_OFFLINE', message: 'The extension worker did not respond in time', retryable: true }));
      }, interactive ? 600000 : longRunning ? 35000 : 15000);
      function finish(callback, value) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        callback(value);
      }
      try {
        chrome.runtime.sendMessage(message, function (response) {
          var runtimeError = chrome.runtime.lastError;
          if (runtimeError) return finish(reject, makeError({ code: 'GATEWAY_OFFLINE', message: runtimeError.message, retryable: true }));
          if (!response || response.ok !== true) return finish(reject, makeError(response));
          finish(resolve, response.data);
        });
      } catch (error) {
        finish(reject, makeError({ code: 'GATEWAY_OFFLINE', message: error && error.message, retryable: true }));
      }
    });
  }

  global.MineRadioGatewayClient = Object.freeze({
    getConfig: function () {
      return send({ type: 'provider:get-config' }).then(function (config) {
        cachedConfig = config;
        return config;
      });
    },
    getProviderConfig: getProviderConfig,
    hasPermission: function (providerId) {
      var id = String(providerId || 'netease');
      var provider = getProviderConfig(id);
      var origin = String(provider.optionalOriginPattern || '');
      if (!origin || !chrome.permissions || typeof chrome.permissions.contains !== 'function') return Promise.resolve(false);
      try { return Promise.resolve(chrome.permissions.contains({ origins: [origin] })).then(function (allowed) { return allowed === true; }); }
      catch (_) { return Promise.resolve(false); }
    },
    requestPermission: function (providerId) {
      var explicitProvider = arguments.length > 0;
      var id = String(providerId || 'netease');
      var provider = getProviderConfig(id);
      var origin = String(provider.optionalOriginPattern || '');
      if (origin && chrome.permissions && typeof chrome.permissions.request === 'function') {
        try {
          return Promise.resolve(chrome.permissions.request({ origins: [origin] })).then(function (granted) {
            return { granted: granted === true };
          }).catch(function (error) {
            throw makeError({ code: 'PERMISSION_DENIED', message: error && error.message || 'Gateway permission was not granted' });
          });
        } catch (error) {
          return Promise.reject(makeError({ code: 'PERMISSION_DENIED', message: error && error.message || 'Gateway permission was not granted' }));
        }
      }
      return send(explicitProvider
        ? { type: 'provider:request-permission', providerId: id }
        : { type: 'provider:request-permission' });
    },
    request: function (providerId, operation, params) {
      if (arguments.length >= 3) {
        return send({
          type: 'provider:request',
          providerId: String(providerId || ''),
          operation: String(operation || ''),
          params: params || {},
        });
      }
      return send({ type: 'netease:request', operation: String(providerId || ''), params: operation || {} });
    },
    beginOAuth: function (providerId) {
      return send({ type: 'provider:begin-oauth', providerId: String(providerId || '') });
    },
  });
})(window);
