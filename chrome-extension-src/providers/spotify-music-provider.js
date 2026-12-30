'use strict';

(function registerMineRadioSpotifyProvider(global) {
  var registry = global.MineRadioMusicProviders;
  var models = global.MineRadioProviderModels;
  var gateway = global.MineRadioGatewayClient;
  if (!registry || !models || !gateway) throw new Error('MineRadio Spotify provider dependencies did not initialize');

  var capabilities = models.normalizeCapabilities({});
  var state = Object.freeze({
    initialized: false,
    status: 'unconfigured',
    authenticated: false,
    account: null,
    networkEnabled: false,
    requiresAuthentication: true,
    hasLocalLibrary: false,
    hasLocalTracks: false,
    errorCode: '',
  });
  var listeners = new Set();
  var initializePromise = null;

  function snapshot() { return state; }

  function publish(patch) {
    state = Object.freeze(Object.assign({}, state, patch || {}));
    listeners.forEach(function (listener) { try { listener(state); } catch (_) {} });
    return state;
  }

  function configured(source) {
    return !!(source && source.enabled === true && source.networkEnabled === true && source.gatewayConfigured === true
      && source.gatewayUrl && source.optionalOriginPattern);
  }

  function bootstrapCapabilities() {
    return models.normalizeCapabilities({ authentication: true, supportsOAuth: true, requiresServer: true });
  }

  function remoteCapabilities(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    return models.normalizeCapabilities(Object.assign({}, raw, {
      likedSongs: raw.savedTracks === true,
      canLoadLikedSongs: raw.savedTracks === true,
      canLoadLibrary: raw.savedTracks === true,
      supportsOAuth: raw.authentication === true,
      requiresServer: true,
      playback: false,
      canResolvePlayback: false,
      lyrics: false,
      canLoadLyrics: false,
      canControlRemotePlayback: false,
    }));
  }

  function statusForError(error) {
    var code = String(error && error.code || 'PROVIDER_ERROR');
    if (code === 'PERMISSION_REQUIRED') return 'permission_required';
    if (code === 'PERMISSION_DENIED') return 'permission_denied';
    if (code === 'GATEWAY_NOT_CONFIGURED') return 'unconfigured';
    if (code === 'GATEWAY_OFFLINE' || code === 'GATEWAY_TIMEOUT') return 'offline';
    if (code === 'OAUTH_CANCELLED' || code === 'OAUTH_ACCESS_DENIED' || code === 'SESSION_REQUIRED' || code === 'AUTHENTICATION_REQUIRED') return 'signed_out';
    return 'failed';
  }

  function requireCapability(name) {
    if (!capabilities[name]) throw models.capabilityError('spotify', name);
  }

  function providerRequest(operation, params) {
    return gateway.request('spotify', operation, params || {}).catch(function (error) {
      var nextStatus = statusForError(error);
      var patch = { status: nextStatus, errorCode: String(error && error.code || 'GATEWAY_ERROR') };
      if (nextStatus === 'signed_out') {
        patch.authenticated = false;
        patch.account = null;
      }
      publish(patch);
      throw error;
    });
  }

  function restoreSession() {
    return providerRequest('getCapabilities').then(function (remote) {
      capabilities = remoteCapabilities(remote);
      if (!capabilities.authentication) {
        publish({ initialized: true, status: 'unavailable', authenticated: false, account: null, networkEnabled: true, errorCode: 'CAPABILITY_UNAVAILABLE' });
        return state;
      }
      return providerRequest('getSession').then(function (session) {
        var authenticated = session && session.authenticated === true;
        return publish({
          initialized: true,
          status: authenticated ? 'authenticated' : 'signed_out',
          authenticated: authenticated,
          account: authenticated ? models.normalizeAccount('spotify', Object.assign({}, session.account || {}, { authenticated: true })) : null,
          networkEnabled: true,
          errorCode: '',
        });
      });
    });
  }

  function initialize() {
    if (initializePromise) return initializePromise;
    initializePromise = gateway.getConfig().then(function (config) {
      var provider = config && config.providers && config.providers.spotify;
      if (!configured(provider)) {
        capabilities = models.normalizeCapabilities({});
        return publish({ initialized: true, status: 'unconfigured', authenticated: false, account: null, networkEnabled: false, errorCode: '' });
      }
      capabilities = bootstrapCapabilities();
      return gateway.hasPermission('spotify').then(function (allowed) {
        if (!allowed) return publish({ initialized: true, status: 'permission_required', authenticated: false, account: null, networkEnabled: true, errorCode: 'PERMISSION_REQUIRED' });
        return restoreSession();
      });
    }).catch(function (error) {
      return publish({ initialized: true, status: statusForError(error), authenticated: false, account: null, errorCode: String(error && error.code || 'GATEWAY_ERROR') });
    });
    return initializePromise;
  }

  function normalizeTrackPage(raw, kind) {
    raw = raw && typeof raw === 'object' ? raw : {};
    return models.normalizeSearchPage('spotify', Object.assign({}, raw, { kind: kind || raw.kind || 'track' }));
  }

  function normalizePlaylistPage(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    return Object.freeze({
      items: Object.freeze((raw.items || []).map(function (item) { return models.normalizePlaylist('spotify', item); })),
      total: raw.total == null ? null : Math.max(0, Number(raw.total) || 0),
      offset: Math.max(0, Number(raw.offset) || 0),
      hasMore: raw.hasMore === true,
    });
  }

  function search(query, options) {
    requireCapability('search');
    options = options || {};
    var type = String(options.type || 'song');
    return providerRequest('search', Object.assign({}, options, { query: String(query || ''), type: type }))
      .then(function (page) { return normalizeTrackPage(page, type === 'song' ? 'track' : type); });
  }

  function getPlaylists(options) {
    requireCapability('playlists');
    return providerRequest('getPlaylists', options || {}).then(normalizePlaylistPage);
  }

  function getPlaylist(value, options) {
    requireCapability('playlistDetails');
    var id = String(value && (value.providerPlaylistId || value.id) || value || '');
    return providerRequest('getPlaylist', Object.assign({}, options || {}, { playlistId: id })).then(function (detail) {
      var tracks = detail.tracks || [];
      var nextOffset = Math.max(0, Number(options && options.offset) || 0) + tracks.length;
      var total = detail.total == null ? null : Math.max(0, Number(detail.total) || 0);
      return Object.freeze({
        playlist: models.normalizePlaylist('spotify', detail.playlist || {}),
        tracks: Object.freeze(tracks.map(function (track) { return models.normalizeTrack('spotify', track); })),
        total: total,
        nextOffset: nextOffset,
        hasMore: tracks.length > 0 && (detail.hasMore === true || (total !== null && nextOffset < total)),
      });
    });
  }

  function getLikedSongs(options) {
    requireCapability('likedSongs');
    return providerRequest('getSavedTracks', options || {}).then(function (page) { return normalizeTrackPage(page, 'track'); });
  }

  function getLibrary(options) {
    requireCapability('canLoadLibrary');
    return getLikedSongs(options || {}).then(function (page) {
      return Object.freeze({ count: page.total == null ? page.items.length : page.total, tracks: page.items });
    });
  }

  function getProfile() {
    requireCapability('profile');
    return providerRequest('getProfile').then(function (account) { return models.normalizeAccount('spotify', account); });
  }

  function login() {
    return gateway.requestPermission('spotify').then(function (permission) {
      if (!permission || permission.granted !== true) throw Object.assign(new Error('Spotify gateway permission was not granted'), { code: 'PERMISSION_DENIED' });
      return providerRequest('getCapabilities');
    }).then(function (remote) {
      capabilities = remoteCapabilities(remote);
      requireCapability('authentication');
      publish({ status: 'authorizing', authenticated: false, account: null, errorCode: '' });
      return gateway.beginOAuth('spotify');
    }).then(function (result) {
      var account = models.normalizeAccount('spotify', Object.assign({}, result && result.account || {}, { authenticated: true }));
      return publish({ initialized: true, status: 'authenticated', authenticated: true, account: account, networkEnabled: true, errorCode: '' });
    }).catch(function (error) {
      publish({ status: statusForError(error), authenticated: false, account: null, errorCode: String(error && error.code || 'OAUTH_FAILED') });
      throw error;
    });
  }

  function logout() {
    requireCapability('authentication');
    return providerRequest('logout').then(function () {
      return publish({ status: 'signed_out', authenticated: false, account: null, errorCode: '' });
    });
  }

  function unavailable() {
    return Promise.reject(models.capabilityError('spotify', 'playback'));
  }

  function resolvePlayback(track) {
    var id = String(track && (track.providerTrackId || track.id) || track || '');
    return Promise.resolve(models.normalizePlaybackSource('spotify', {
      providerTrackId: id,
      mode: 'unavailable',
      reason: 'SPOTIFY_PLAYBACK_NOT_SUPPORTED',
    }));
  }

  var provider = Object.freeze({
    id: 'spotify',
    displayNameKey: 'providers.spotify.name',
    initialize: initialize,
    search: search,
    getLibrary: getLibrary,
    getPlaylists: getPlaylists,
    getTrack: function (track) { return Promise.resolve(track && typeof track === 'object' ? models.normalizeTrack('spotify', track) : null); },
    play: unavailable,
    resolvePlayback: resolvePlayback,
    getArtwork: function (track) { return Promise.resolve(String(track && (track.artworkUrl || track.cover) || '')); },
    getPlaylist: getPlaylist,
    getLikedSongs: getLikedSongs,
    getProfile: getProfile,
    login: login,
    logout: logout,
    getCapabilities: function () { return capabilities; },
    getState: snapshot,
    subscribe: function (listener) {
      if (typeof listener !== 'function') return function () {};
      listeners.add(listener);
      return function () { listeners.delete(listener); };
    },
  });

  global.SpotifyMusicProvider = provider;
  registry.register(provider);
})(window);
