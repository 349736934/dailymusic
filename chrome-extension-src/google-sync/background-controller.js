(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.MineRadioGoogleBackgroundController = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';

  function failure(code, message, retryable) {
    return { ok: false, error: { code: code, message: message || code, retryable: retryable === true } };
  }

  function coded(code, message) { return Object.assign(new Error(message || code), { code: code }); }
  function cancelled() { return coded('GOOGLE_SYNC_CANCELLED', 'The Google account was signed out'); }

  function memoryStore() {
    var value = null;
    return { load: async function () { return value; }, save: async function (next) { value = next; } };
  }

  // The worker decides whether the account is signed in. Every sign-out starts a new session number
  // and is remembered across restarts, so:
  // - Chrome's silent token renewal cannot sign the person back in,
  // - requests that are still running are aborted and their answers thrown away,
  // - requests from any tab that started in an earlier session are refused.
  function create(options) {
    options = options || {};
    var chromeApi = options.chrome;
    var config = options.config || {};
    var driveClient = options.driveClient || {};
    var store = options.sessionStore || memoryStore();
    var maxDocumentBytes = Number(options.maxDocumentBytes) || (4 * 1024 * 1024);
    if (!chromeApi || !chromeApi.runtime) throw new Error('GOOGLE_CHROME_API_REQUIRED');

    var session = { epoch: 0, signedOut: false };
    var changedHere = false;
    var loading = null;
    var active = new Set();
    var issued = new Set();

    function ready() {
      if (!loading) {
        loading = Promise.resolve().then(function () { return store.load(); }).then(function (saved) {
          if (!saved || typeof saved !== 'object') return;
          session.epoch = Math.max(session.epoch, Number(saved.epoch) || 0);
          if (!changedHere) session.signedOut = saved.signedOut === true;
        }).catch(function () {});
      }
      return loading;
    }

    function newSession(signedOut) {
      changedHere = true;
      session.signedOut = signedOut;
      session.epoch = Math.max(session.epoch + 1, Date.now());
      active.forEach(function (controller) { controller.abort(); });
      active.clear();
    }

    async function remember() {
      try { await store.save({ epoch: session.epoch, signedOut: session.signedOut }); } catch (_) {}
    }

    function broadcast() {
      try {
        var sent = chromeApi.runtime.sendMessage && chromeApi.runtime.sendMessage({ type: 'google:session', signedIn: !session.signedOut, epoch: session.epoch });
        if (sent && typeof sent.catch === 'function') sent.catch(function () {}); // no tab is open
      } catch (_) {}
    }

    // Never asks Chrome for a token: that could issue a new one.
    async function forgetTokens() {
      var tokens = Array.from(issued);
      issued.clear();
      for (var index = 0; index < tokens.length; index++) {
        try { await chromeApi.identity.removeCachedAuthToken({ token: tokens[index] }); } catch (_) {}
      }
      if (typeof chromeApi.identity.clearAllCachedAuthTokens === 'function') {
        try { await chromeApi.identity.clearAllCachedAuthTokens(); } catch (_) {}
      }
    }

    function publicConfig() {
      return {
        enabled: config.enabled === true,
        clientConfigured: config.clientConfigured === true,
        scope: DRIVE_SCOPE
      };
    }

    function configured() {
      return config.enabled === true && config.clientConfigured === true && chromeApi.identity;
    }

    async function token(interactive) {
      var result = await chromeApi.identity.getAuthToken({ interactive: interactive === true, scopes: [DRIVE_SCOPE] });
      var value = typeof result === 'string' ? result : result && result.token;
      if (!value) throw coded('GOOGLE_AUTH_REQUIRED', 'Google authorization is required');
      issued.add(value);
      return value;
    }

    // Runs one request for the current session only.
    async function inSession(message, operation) {
      await ready();
      if (session.signedOut) throw coded('GOOGLE_AUTH_REQUIRED', 'Google authorization is required');
      if (Number(message.epoch) !== session.epoch) throw cancelled();
      var epoch = session.epoch;
      var controller = new AbortController();
      active.add(controller);
      function current() { return !controller.signal.aborted && session.epoch === epoch && !session.signedOut; }
      function guard() { if (!current()) throw cancelled(); }
      try {
        var result = await operation(guard, controller.signal);
        guard();
        return result;
      } catch (error) {
        if (current()) throw error;
        // A token that arrived after the sign-out must not stay in Chrome's cache.
        if (session.signedOut) await forgetTokens();
        throw cancelled();
      } finally {
        active.delete(controller);
      }
    }

    async function withToken(guard, operation) {
      var first = await token(false);
      guard();
      try { return await operation(first); }
      catch (error) {
        if (!error || error.code !== 'GOOGLE_AUTH_INVALID') throw error;
        guard();
        issued.delete(first);
        await chromeApi.identity.removeCachedAuthToken({ token: first });
        guard();
        var second = await token(false);
        guard();
        return operation(second);
      }
    }

    async function status() {
      await ready();
      if (session.signedOut) return { configured: true, signedIn: false, email: '', epoch: session.epoch };
      var epoch = session.epoch;
      try { await token(false); }
      catch (_) { return { configured: true, signedIn: false, email: '', epoch: session.epoch }; }
      if (session.epoch !== epoch || session.signedOut) {
        if (session.signedOut) await forgetTokens();
        return { configured: true, signedIn: false, email: '', epoch: session.epoch };
      }
      if (!session.epoch) { session.epoch = Date.now(); await remember(); }
      return { configured: true, signedIn: true, email: '', epoch: session.epoch };
    }

    async function signIn() {
      await ready();
      var epoch = session.epoch;
      await token(true);
      if (session.epoch !== epoch) {
        if (session.signedOut) await forgetTokens();
        throw cancelled();
      }
      if (session.signedOut || !session.epoch) newSession(false);
      await remember();
      broadcast();
      // Daily Music does not read the person's Google name, id or email address.
      return { signedIn: true, email: '', epoch: session.epoch };
    }

    async function signOut() {
      newSession(true); // before anything that takes time
      await ready();
      await remember();
      broadcast();
      await forgetTokens();
      return { signedOut: true, epoch: session.epoch };
    }

    async function handle(message, sender) {
      message = message && typeof message === 'object' ? message : {};
      if (sender && sender.id && sender.id !== chromeApi.runtime.id) return failure('SENDER_FORBIDDEN', 'The message sender is not allowed');
      if (message.type === 'google:get-config') return { ok: true, data: publicConfig() };
      if (String(message.type || '').indexOf('google:') !== 0) return failure('UNKNOWN_OPERATION', 'Unknown Google operation');
      if (!configured()) return failure('GOOGLE_SYNC_NOT_CONFIGURED', 'Google Sync is not configured');
      try {
        if (message.type === 'google:get-status') return { ok: true, data: await status() };
        if (message.type === 'google:sign-in') return { ok: true, data: await signIn() };
        if (message.type === 'google:sign-out') return { ok: true, data: await signOut() };
        if (message.type === 'google:read-sync') {
          return { ok: true, data: await inSession(message, function (guard, signal) {
            return withToken(guard, function (accessToken) { return driveClient.readDocument(accessToken, { signal: signal }); });
          }) };
        }
        if (message.type === 'google:write-sync') {
          var encoded = new TextEncoder().encode(JSON.stringify(message.document || null));
          if (encoded.byteLength > maxDocumentBytes) return failure('GOOGLE_SYNC_DOCUMENT_TOO_LARGE', 'Google sync document is too large');
          return { ok: true, data: await inSession(message, function (guard, signal) {
            return withToken(guard, function (accessToken) {
              return driveClient.writeDocument(accessToken, message.document, String(message.fileId || ''), { signal: signal });
            });
          }) };
        }
        // Short-lived token for the page's song upload/download to the private
        // Drive app folder (audio Blobs cannot travel through runtime messages).
        if (message.type === 'google:media-token') {
          return { ok: true, data: await inSession(message, async function (guard) {
            var stale = String(message.invalidate || '');
            if (stale) {
              issued.delete(stale);
              await chromeApi.identity.removeCachedAuthToken({ token: stale });
              guard();
            }
            return { token: await token(false) };
          }) };
        }
        return failure('UNKNOWN_OPERATION', 'Unknown Google operation');
      } catch (error) {
        // fetch() rejects with a bare TypeError when the connection drops.
        var code = error && error.code || (error && error.name === 'TypeError' ? 'GOOGLE_SYNC_NETWORK_ERROR' : 'GOOGLE_SYNC_FAILED');
        return failure(String(code), String(error && error.message || 'Google Sync failed'), code !== 'GOOGLE_SYNC_CANCELLED');
      }
    }

    return Object.freeze({ handle: handle, publicConfig: publicConfig });
  }

  return Object.freeze({ create: create });
});
