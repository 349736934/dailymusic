'use strict';

(function registerMineRadioNeteaseMusicProvider(global) {
  var registry = global.MineRadioMusicProviders;
  var models = global.MineRadioProviderModels;
  var gateway = global.MineRadioGatewayClient;
  var authRuntime = global.MineRadioProviderAuthState;
  if (!registry || !models || !gateway || !authRuntime) throw new Error('MineRadio NetEase provider dependencies did not initialize');
  var auth = authRuntime.create('netease');

  var capabilities = models.normalizeCapabilities({});
  var state = {
    initialized: false,
    status: 'initializing',
    authenticated: false,
    account: null,
    qrImageDataUrl: '',
    authExpiresAt: 0,
    officialContract: null,
    errorCode: '',
  };
  var listeners = new Set();
  var initializePromise = null;
  var authPollTimer = null;
  var authPollFailures = 0;
  var MAX_TRANSIENT_POLL_FAILURES = 3;
  var loginPromise = null;
  var installationTokenValue = '';
  var INSTALLATION_TOKEN_KEY = 'dailyMusic.netease.installationToken.v1';
  var INSTALLATION_TOKEN = /^[A-Za-z0-9_-]{43}$/;

  function installationToken() {
    if (INSTALLATION_TOKEN.test(installationTokenValue)) return installationTokenValue;
    try {
      var stored = String(global.localStorage && global.localStorage.getItem(INSTALLATION_TOKEN_KEY) || '');
      if (INSTALLATION_TOKEN.test(stored)) {
        installationTokenValue = stored;
        return stored;
      }
    } catch (_) {}
    if (!global.crypto || typeof global.crypto.getRandomValues !== 'function' || typeof global.btoa !== 'function') {
      throw Object.assign(new Error('NetEase installation identity is unavailable'), { code: 'PROVIDER_STATE_UNAVAILABLE' });
    }
    var bytes = new Uint8Array(32);
    global.crypto.getRandomValues(bytes);
    var binary = '';
    for (var index = 0; index < bytes.length; index += 1) binary += String.fromCharCode(bytes[index]);
    installationTokenValue = global.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    if (!INSTALLATION_TOKEN.test(installationTokenValue)) {
      throw Object.assign(new Error('NetEase installation identity is invalid'), { code: 'PROVIDER_STATE_UNAVAILABLE' });
    }
    try { global.localStorage && global.localStorage.setItem(INSTALLATION_TOKEN_KEY, installationTokenValue); } catch (_) {}
    return installationTokenValue;
  }

  function snapshot() {
    return Object.freeze({
      initialized: state.initialized,
      status: state.status,
      authenticated: state.authenticated,
      requiresAuthentication: capabilities.authentication === true,
      hasLocalLibrary: false,
      hasLocalTracks: false,
      account: state.account,
      qrImageDataUrl: state.qrImageDataUrl,
      authExpiresAt: state.authExpiresAt,
      authPhase: auth.snapshot().phase,
      authAttemptId: auth.snapshot().attemptId,
      officialContract: state.officialContract,
      errorCode: state.errorCode,
      capabilities: capabilities,
    });
  }

  function publish(changes) {
    Object.assign(state, changes || {});
    var value = snapshot();
    listeners.forEach(function (listener) {
      try { listener(value); } catch (_) {}
    });
    return value;
  }

  function transitionAuth(id, phase, changes) {
    if (!auth.transition(id, phase)) return snapshot();
    return publish(changes);
  }

  function clearAuthTimer() {
    if (authPollTimer !== null) clearTimeout(authPollTimer);
    authPollTimer = null;
  }

  function cancelLogin() {
    if (state.authenticated) return snapshot();
    clearAuthTimer();
    loginPromise = null;
    auth.cancel();
    return publish({ status: 'signed_out', authenticated: false, account: null, qrImageDataUrl: '', authExpiresAt: 0, errorCode: '' });
  }

  function completeAuthorization(id, account) {
    if (!auth.isCurrentAttempt(id)) return snapshot();
    transitionAuth(id, 'authorized', { status: 'authorizing', qrImageDataUrl: '', errorCode: '' });
    transitionAuth(id, 'loading-profile');
    return transitionAuth(id, 'connected', {
      status: 'authenticated', authenticated: true,
      account: account && typeof account === 'object' ? models.normalizeAccount('netease', Object.assign({}, account, { authenticated: true })) : null,
      qrImageDataUrl: '', authExpiresAt: 0, errorCode: ''
    });
  }

  function statusForError(error) {
    if (error && error.code === 'PERMISSION_REQUIRED') return 'permission_required';
    if (error && error.code === 'GATEWAY_NOT_CONFIGURED') return 'unconfigured';
    if (error && error.code === 'AUTHENTICATION_REQUIRED') return 'signed_out';
    if (error && error.code === 'CAPABILITY_UNAVAILABLE') return 'unavailable';
    return 'offline';
  }

  function normalizeRemoteCapabilities(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    return models.normalizeCapabilities(Object.assign({}, raw, {
      canLoadLibrary: raw.canLoadLibrary === true || raw.canLoadLikedSongs === true || raw.likedSongs === true,
      supportsQrLogin: raw.authentication === true || raw.canLogin === true,
      requiresServer: true,
    }));
  }

  function normalizeOfficialContract(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    var commandNames = Array.isArray(raw.commandNames) ? raw.commandNames.slice(0, 128).map(function (value) {
      return String(value || '');
    }).filter(function (value) { return /^[a-z][a-z0-9-]*$/.test(value); }) : [];
    var lines = Array.isArray(raw.lines) ? raw.lines.slice(0, 512).map(function (value) {
      return String(value || '').slice(0, 512);
    }).filter(function (value) { return value && !/[\u0000\u0001-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value); }) : [];
    return Object.freeze({ commandNames: Object.freeze(commandNames), lines: Object.freeze(lines) });
  }

  function inspectOfficialContract() {
    if (!state.authenticated) {
      return Promise.reject(Object.assign(new Error('Sign in to NetEase first'), { code: 'AUTHENTICATION_REQUIRED' }));
    }
    var attemptId = auth.snapshot().attemptId;
    return gateway.request('netease', 'inspectOfficialContract', {}).then(function (contract) {
      var normalized = normalizeOfficialContract(contract);
      if (auth.isCurrentAttempt(attemptId) && state.authenticated) publish({ officialContract: normalized });
      return normalized;
    });
  }

  function inspectOfficialContractSafely() {
    return inspectOfficialContract().catch(function () { return null; });
  }

  function initialize() {
    if (initializePromise) return initializePromise;
    var attemptId = auth.createAttempt('initializing');
    initializePromise = gateway.getConfig().then(function (config) {
      if (!auth.isCurrentAttempt(attemptId)) return snapshot();
      var providerConfig = config && config.providers && config.providers.netease || config && config.netease || {};
      if (!providerConfig.enabled || !providerConfig.gatewayConfigured) {
        return transitionAuth(attemptId, 'logged-out', { initialized: true, status: 'unconfigured', authenticated: false, errorCode: '' });
      }
      capabilities = normalizeRemoteCapabilities({
        authentication: true,
        supportsQrLogin: true,
        requiresServer: true,
      });
      return gateway.request('netease', 'getCapabilities', {}).then(function (remoteCapabilities) {
        if (!auth.isCurrentAttempt(attemptId)) return null;
        capabilities = normalizeRemoteCapabilities(remoteCapabilities);
        transitionAuth(attemptId, 'restoring-session');
        return capabilities.authentication ? gateway.request('netease', 'getSession', {}) : null;
      }).then(function (session) {
        if (!auth.isCurrentAttempt(attemptId)) return snapshot();
        if (!capabilities.authentication) {
          return transitionAuth(attemptId, 'logged-out', { initialized: true, status: 'unavailable', authenticated: false, account: null, errorCode: 'CAPABILITY_UNAVAILABLE' });
        }
        var authenticated = session && session.authenticated === true;
        var current = authenticated ? completeAuthorization(attemptId, session.account) : transitionAuth(attemptId, 'logged-out', {
          initialized: true,
          status: authenticated ? 'authenticated' : 'signed_out',
          authenticated: authenticated,
          account: authenticated ? models.normalizeAccount('netease', Object.assign({}, session.account || {}, { authenticated: true })) : null,
          errorCode: '',
        });
        publish({ initialized: true });
        return authenticated ? inspectOfficialContractSafely().then(function () { return snapshot(); }) : current;
      });
    }).catch(function (error) {
      if (!auth.isCurrentAttempt(attemptId)) return snapshot();
      return transitionAuth(attemptId, 'failed', { initialized: true, status: statusForError(error), authenticated: false, errorCode: String(error && error.code || 'GATEWAY_ERROR') });
    });
    return initializePromise;
  }

  function requireCapability(name) {
    if (!capabilities[name]) throw models.capabilityError('netease', name);
  }

  function providerRequest(operation, params) {
    var attemptId = auth.snapshot().attemptId;
    return gateway.request('netease', operation, params || {}).catch(function (error) {
      if (!auth.isCurrentAttempt(attemptId)) throw error;
      var nextStatus = statusForError(error);
      var signedOut = nextStatus === 'signed_out';
      if (signedOut) {
        clearAuthTimer();
        auth.cancel();
      }
      publish({
        status: nextStatus,
        authenticated: signedOut ? false : state.authenticated,
        account: signedOut ? null : state.account,
        officialContract: signedOut ? null : state.officialContract,
        errorCode: String(error && error.code || 'GATEWAY_ERROR'),
      });
      throw error;
    });
  }

  function normalizeTrackPage(page) {
    var source = page && typeof page === 'object' ? page : {};
    return Object.assign({}, source, { items: (source.items || []).map(function (item) { return models.normalizeTrack('netease', item); }) });
  }

  function normalizePlaylistPage(page) {
    var source = page && typeof page === 'object' ? page : {};
    return Object.assign({}, source, { items: (source.items || []).map(function (item) { return models.normalizePlaylist('netease', item); }) });
  }

  function search(query, options) {
    requireCapability('search');
    return providerRequest('search', Object.assign({}, options || {}, { query: String(query || '') })).then(normalizeTrackPage);
  }

  function getLibrary(options) {
    return getLikedSongs(options).then(function (page) { return Object.assign({}, page, { count: page.total || page.items.length, tracks: page.items }); });
  }

  function getPlaylists(options) {
    requireCapability('playlists');
    return providerRequest('getPlaylists', options || {}).then(normalizePlaylistPage);
  }

  function getPlaylist(id) {
    requireCapability('playlistDetails');
    return providerRequest('getPlaylist', { playlistId: String(id && (id.providerPlaylistId || id.id) || id || '') }).then(function (detail) {
      return Object.assign({}, detail, {
        playlist: models.normalizePlaylist('netease', detail.playlist || {}),
        tracks: (detail.tracks || []).map(function (track) { return models.normalizeTrack('netease', track); }),
      });
    });
  }

  function getLikedSongs(options) {
    requireCapability('likedSongs');
    return providerRequest('getLikedSongs', options || {}).then(normalizeTrackPage);
  }

  function getTrack(id) {
    requireCapability('trackMetadata');
    return providerRequest('getTrack', { trackId: String(id && (id.providerTrackId || id.id) || id || '') })
      .then(function (track) { return models.normalizeTrack('netease', track); });
  }

  function getProfile() {
    requireCapability('profile');
    return providerRequest('getProfile').then(function (account) { return models.normalizeAccount('netease', account); });
  }

  function getLyrics(track) {
    requireCapability('lyrics');
    return providerRequest('getLyrics', { trackId: String(track && (track.providerTrackId || track.id) || track || '') });
  }

  function play(track) {
    try { requireCapability('playback'); }
    catch (error) { return Promise.reject(error); }
    var normalized = models.normalizeTrack('netease', track || {});
    return providerRequest('getPlayback', { trackId: normalized.providerTrackId }).then(function (media) {
      return models.normalizeTrack('netease', Object.assign({}, normalized, media, {
        providerTrackId: normalized.providerTrackId,
        localUrl: media.mediaUrl,
        playable: true,
      }));
    });
  }

  function getArtwork(track) {
    return Promise.resolve(String(track && (track.artworkUrl || track.cover) || ''));
  }

  function pollAuthorization(token) {
    if (!auth.isCurrentAttempt(token) || (state.status !== 'pending' && state.status !== 'scanned')) return;
    authPollTimer = null;
    if (state.authExpiresAt && Date.now() >= state.authExpiresAt) {
      transitionAuth(token, 'expired', { status: 'expired', qrImageDataUrl: '', errorCode: 'AUTHORIZATION_EXPIRED' });
      return;
    }
    gateway.request('netease', 'checkAuth', {}).then(function (result) {
      if (!auth.isCurrentAttempt(token)) return;
      authPollFailures = 0;
      if (result && result.status === 'authorized') {
        completeAuthorization(token, result.account);
        inspectOfficialContractSafely();
        return;
      }
      if (result && (result.status === 'expired' || result.status === 'failed')) {
        transitionAuth(token, result.status, { status: result.status, authenticated: false, account: null, qrImageDataUrl: '', errorCode: result.status === 'expired' ? 'AUTHORIZATION_EXPIRED' : 'AUTHORIZATION_FAILED' });
        return;
      }
      if (result && result.status === 'scanned') {
        transitionAuth(token, 'scanned', { status: 'scanned', errorCode: '' });
        transitionAuth(token, 'waiting-for-phone-confirmation');
      } else if (result && result.status === 'confirmed') {
        transitionAuth(token, 'waiting-for-phone-confirmation', { status: 'scanned', errorCode: '' });
      } else {
        // A lagging pending response cannot undo a scan already observed.
        transitionAuth(token, 'waiting-for-scan', { status: 'pending', errorCode: '' });
      }
      authPollTimer = setTimeout(function () { pollAuthorization(token); }, 2000);
    }).catch(function (error) {
      if (!auth.isCurrentAttempt(token)) return;
      // A slow or briefly unreachable gateway (serverless cold start, network blip) should not discard a
      // QR code the person may already have scanned. Keep polling a few times before giving up.
      var transient = !!error && (error.retryable === true || error.code === 'GATEWAY_OFFLINE' || error.code === 'GATEWAY_TIMEOUT');
      if (transient && authPollFailures < MAX_TRANSIENT_POLL_FAILURES) {
        authPollFailures += 1;
        authPollTimer = setTimeout(function () { pollAuthorization(token); }, 2000);
        return;
      }
      transitionAuth(token, 'failed', { status: statusForError(error), qrImageDataUrl: '', errorCode: String(error && error.code || 'GATEWAY_ERROR') });
    });
  }

  function login(options) {
    if (loginPromise) return loginPromise;
    var locale = options && options.locale === 'zh-CN' ? 'zh-CN' : 'en-US';
    clearAuthTimer();
    authPollFailures = 0;
    var token = auth.createAttempt('requesting-login');
    publish({ status: 'authorizing', qrImageDataUrl: '', authExpiresAt: 0, errorCode: '' });
    var operation = gateway.requestPermission('netease').then(function (permission) {
      if (!auth.isCurrentAttempt(token)) return null;
      if (!permission || permission.granted !== true) throw Object.assign(new Error('Gateway permission was not granted'), { code: 'PERMISSION_DENIED' });
      return gateway.request('netease', 'getCapabilities', {});
    }).then(function (remoteCapabilities) {
      if (!auth.isCurrentAttempt(token)) return null;
      capabilities = normalizeRemoteCapabilities(remoteCapabilities);
      requireCapability('authentication');
      transitionAuth(token, 'qr-generating');
      return gateway.request('netease', 'startAuth', { locale: locale, installationToken: installationToken() });
    }).then(function (authorization) {
      if (!auth.isCurrentAttempt(token)) return snapshot();
      if (!authorization || !/^data:image\/(?:png|svg\+xml)[;,]/.test(String(authorization.qrImageDataUrl || ''))
          || !Number.isFinite(Number(authorization.expiresAt)) || Number(authorization.expiresAt) <= Date.now()) {
        throw Object.assign(new Error('The authorization response is incomplete'), { code: 'AUTHORIZATION_INVALID' });
      }
      transitionAuth(token, 'qr-ready', {
        initialized: true,
        status: 'pending',
        authenticated: false,
        account: null,
        qrImageDataUrl: String(authorization.qrImageDataUrl || ''),
        authExpiresAt: Math.min(Number(authorization.expiresAt), Date.now() + 10 * 60 * 1000),
        officialContract: null,
        errorCode: '',
      });
      var current = transitionAuth(token, 'waiting-for-scan');
      authPollTimer = setTimeout(function () { pollAuthorization(token); }, 2000);
      return current;
    }).catch(function (error) {
      if (!auth.isCurrentAttempt(token)) return snapshot();
      transitionAuth(token, 'failed', { status: error && error.code === 'PERMISSION_DENIED' ? 'permission_denied' : statusForError(error), qrImageDataUrl: '', errorCode: String(error && error.code || 'GATEWAY_ERROR') });
      throw error;
    });
    loginPromise = operation;
    function settled() { if (loginPromise === operation) loginPromise = null; }
    operation.then(settled, settled);
    return operation;
  }

  function logout() {
    requireCapability('authentication');
    clearAuthTimer();
    loginPromise = null;
    var token = auth.createAttempt('logging-out');
    publish({ status: 'logging_out', qrImageDataUrl: '' });
    return gateway.request('netease', 'logout', {}).then(function () {
      return transitionAuth(token, 'logged-out', { status: 'signed_out', authenticated: false, account: null, qrImageDataUrl: '', authExpiresAt: 0, officialContract: null, errorCode: '' });
    }).catch(function (error) {
      if (auth.isCurrentAttempt(token)) transitionAuth(token, 'failed', { status: statusForError(error), errorCode: String(error && error.code || 'GATEWAY_ERROR') });
      throw error;
    });
  }

  var provider = Object.freeze({
    id: 'netease',
    displayNameKey: 'providers.netease.name',
    initialize: initialize,
    search: search,
    getLibrary: getLibrary,
    getPlaylists: getPlaylists,
    getTrack: getTrack,
    play: play,
    getArtwork: getArtwork,
    getPlaylist: getPlaylist,
    getLikedSongs: getLikedSongs,
    getLyrics: getLyrics,
    getProfile: getProfile,
    inspectOfficialContract: inspectOfficialContract,
    login: login,
    cancelLogin: cancelLogin,
    logout: logout,
    getCapabilities: function () { return capabilities; },
    getState: snapshot,
    subscribe: function (listener) {
      if (typeof listener !== 'function') return function () {};
      listeners.add(listener);
      return function () { listeners.delete(listener); };
    },
  });

  global.NeteaseMusicProvider = provider;
  registry.register(provider);
})(window);
