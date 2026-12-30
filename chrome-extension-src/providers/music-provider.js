'use strict';

(function initializeMineRadioMusicProviderRegistry(global) {
  var REQUIRED_METHODS = ['initialize', 'search', 'getLibrary', 'getPlaylists', 'getTrack', 'play', 'getArtwork'];
  var OPTIONAL_METHODS = {
    getPlaylist: 'playlistDetails',
    getLikedSongs: 'likedSongs',
    getRecommendations: 'recommendations',
    getRelatedTracks: 'relatedTracks',
    getLyrics: 'lyrics',
    login: 'authentication',
    logout: 'authentication',
    beginLogin: 'authentication',
    pollLogin: 'authentication',
    getProfile: 'profile',
    getAlbum: 'albumMetadata',
    getArtist: 'artistMetadata',
    resolvePlayback: 'playback'
  };
  var models = global.MineRadioProviderModels;
  if (!models) throw new Error('MineRadio provider models did not initialize');
  var providers = new Map();
  var initializationPromises = new Map();
  var initializationStates = new Map();
  var listeners = new Set();
  var activeId = '';
  var defaultLibraryId = '';
  var selectedViewId = '';
  var readyPromise = Promise.resolve(null);

  function validateProvider(provider) {
    if (!provider || typeof provider !== 'object') throw new TypeError('MusicProvider must be an object');
    var id = String(provider.id || '').trim();
    if (!id) throw new TypeError('MusicProvider id is required');
    REQUIRED_METHODS.forEach(function (method) {
      if (typeof provider[method] !== 'function') throw new TypeError('MusicProvider ' + id + ' is missing ' + method + '()');
    });
    return id;
  }

  function normalizedProvider(provider, id) {
    var normalized = Object.assign({}, provider);
    normalized.id = id;
    normalized.displayNameKey = String(provider.displayNameKey || ('providers.' + id + '.name'));
    if (typeof normalized.getCapabilities !== 'function') {
      normalized.getCapabilities = function () { return models.normalizeCapabilities({}); };
    }
    if (typeof normalized.getState !== 'function') normalized.getState = function () { return {}; };
    if (typeof normalized.getAuthStatus !== 'function') normalized.getAuthStatus = function () { return normalized.getState(); };
    if (typeof normalized.beginLogin !== 'function' && typeof normalized.login === 'function') {
      normalized.beginLogin = function (options) { return normalized.login(options); };
    }
    if (typeof normalized.resolvePlayback !== 'function' && typeof normalized.play === 'function') {
      normalized.resolvePlayback = function (track, options) { return normalized.play(track, options); };
    }
    Object.keys(OPTIONAL_METHODS).forEach(function (method) {
      if (typeof normalized[method] === 'function') return;
      normalized[method] = function () {
        return Promise.reject(models.capabilityError(id, OPTIONAL_METHODS[method]));
      };
    });
    return Object.freeze(normalized);
  }

  function idleInitializationState(id) {
    return Object.freeze({
      providerId: id,
      status: 'idle',
      initialized: false,
      error: null
    });
  }

  function getInitializationState(id) {
    var key = String(id || '').trim();
    return initializationStates.get(key) || idleInitializationState(key);
  }

  function getProviderState(id) {
    var key = String(id || '').trim();
    var provider = providers.get(key);
    if (!provider) return Object.freeze({ providerId: key, initialized: false, initializationStatus: 'missing', initializationError: null });
    var source = {};
    try { source = provider.getState() || {}; } catch (_) {}
    var initialization = getInitializationState(key);
    return Object.freeze(Object.assign({}, source, {
      providerId: key,
      initialized: source.initialized === true || initialization.initialized,
      initializationStatus: initialization.status,
      initializationError: initialization.error
    }));
  }

  function publish(type, id) {
    var event = Object.freeze({
      type: String(type || 'state'),
      providerId: String(id || ''),
      state: id ? getProviderState(id) : null
    });
    listeners.forEach(function (listener) {
      try { listener(event); } catch (_) {}
    });
  }

  function setInitializationState(id, status, error) {
    initializationStates.set(id, Object.freeze({
      providerId: id,
      status: status,
      initialized: status === 'ready',
      error: error || null
    }));
    publish('initialization', id);
  }

  function register(provider) {
    var id = validateProvider(provider);
    if (providers.has(id)) throw new Error('MusicProvider ' + id + ' is already registered');
    var normalized = normalizedProvider(provider, id);
    providers.set(id, normalized);
    initializationStates.set(id, idleInitializationState(id));
    if (!defaultLibraryId && id === 'local') defaultLibraryId = id;
    if (!selectedViewId) selectedViewId = defaultLibraryId || id;
    if (!activeId && defaultLibraryId) activeId = defaultLibraryId;
    if (typeof normalized.subscribe === 'function') {
      normalized.subscribe(function () { publish('state', id); });
    }
    publish('registered', id);
    return normalized;
  }

  function timeoutPromise(promise, timeoutMs, id) {
    var duration = Number(timeoutMs);
    if (!Number.isFinite(duration) || duration <= 0) return Promise.resolve(promise);
    return new Promise(function (resolve, reject) {
      var settled = false;
      var timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        var error = new Error('The music provider initialization timed out.');
        error.code = 'NETWORK_TIMEOUT';
        error.retryable = true;
        reject(error);
      }, duration);
      Promise.resolve(promise).then(function (value) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      }, function (error) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(error);
      });
    });
  }

  function initializeProvider(id, options) {
    var key = String(id || '').trim();
    var provider = providers.get(key);
    if (!provider) return Promise.reject(new Error('Unknown MusicProvider: ' + key));
    var current = getInitializationState(key);
    if (current.status === 'ready') return Promise.resolve(provider);
    if (initializationPromises.has(key)) return initializationPromises.get(key);
    setInitializationState(key, 'initializing', null);
    var operation = Promise.resolve().then(function () { return provider.initialize(); });
    var promise = timeoutPromise(operation, options && options.timeoutMs, key).then(function () {
      setInitializationState(key, 'ready', null);
      return provider;
    }).catch(function (rawError) {
      var source = rawError && typeof rawError === 'object' ? rawError : {};
      var safe = models.normalizeProviderError(key, 'initialize', {
        code: source.code || 'PROVIDER_UNAVAILABLE',
        retryable: source.retryable === true || source.code === 'NETWORK_TIMEOUT',
        retryAfter: source.retryAfter
      });
      setInitializationState(key, 'failed', safe);
      initializationPromises.delete(key);
      throw safe;
    });
    initializationPromises.set(key, promise);
    promise.catch(function () {}); // the failure is kept in the provider's state; callers still receive it
    return promise;
  }

  function settledInitialization(id, options) {
    return initializeProvider(id, options).then(function (provider) {
      return { status: 'fulfilled', provider: provider };
    }, function (error) {
      return { status: 'rejected', error: error };
    });
  }

  function initializeAll(options) {
    var ids = Array.from(providers.keys());
    var localId = defaultLibraryId && providers.has(defaultLibraryId) ? defaultLibraryId : '';
    if (localId && !activeId) activeId = localId;
    var local = localId ? settledInitialization(localId, options) : Promise.resolve(null);
    var all = local.then(function () {
      return Promise.all(ids.filter(function (id) { return id !== localId; }).map(function (id) {
        return settledInitialization(id, options);
      }));
    }).then(function () { return getState(); });
    if (localId) { readyPromise = local.then(function () { return providers.get(localId); }); readyPromise.catch(function () {}); }
    return all;
  }

  function retryInitialization(id, options) {
    var key = String(id || '').trim();
    initializationPromises.delete(key);
    initializationStates.set(key, idleInitializationState(key));
    return initializeProvider(key, options);
  }

  function activate(id) {
    var key = String(id || '').trim();
    var provider = providers.get(key);
    if (!provider) throw new Error('Unknown MusicProvider: ' + key);
    activeId = key;
    if (!defaultLibraryId && key === 'local') defaultLibraryId = key;
    readyPromise = initializeProvider(key).then(function () { return provider; });
    readyPromise.catch(function () {});
    publish('activated', key);
    return readyPromise;
  }

  function selectView(id, options) {
    var key = String(id || '').trim();
    if (!providers.has(key)) return Promise.reject(new Error('Unknown MusicProvider: ' + key));
    selectedViewId = key;
    publish('selected', key);
    return initializeProvider(key, options);
  }

  function getActive() {
    var key = activeId || defaultLibraryId;
    return key ? providers.get(key) || null : null;
  }

  function getCapabilities(id) {
    var provider = providers.get(String(id || '').trim());
    return provider ? models.normalizeCapabilities(provider.getCapabilities()) : models.normalizeCapabilities({});
  }

  function getState() {
    var provider = getActive();
    var providerState = provider ? getProviderState(provider.id) : {};
    var capabilities = provider ? getCapabilities(provider.id) : models.normalizeCapabilities({});
    return Object.freeze({
      activeMusicProvider: provider ? provider.id : '',
      defaultLibraryProviderId: defaultLibraryId,
      selectedProviderId: selectedViewId,
      availableProviderIds: Object.freeze(Array.from(providers.keys())),
      isLocalEdition: !!global.__MINERADIO_LOCAL_EDITION__,
      authenticated: !!providerState.authenticated,
      requiresAuthentication: !!providerState.requiresAuthentication,
      hasLocalLibrary: !!providerState.hasLocalLibrary,
      hasLocalTracks: !!providerState.hasLocalTracks,
      status: String(providerState.status || ''),
      initialized: !!providerState.initialized,
      capabilities: capabilities
    });
  }

  function listDescriptors() {
    return Object.freeze(Array.from(providers.values(), function (provider) {
      return Object.freeze({
        id: provider.id,
        displayNameKey: provider.displayNameKey,
        capabilities: getCapabilities(provider.id),
        state: getProviderState(provider.id)
      });
    }));
  }

  global.MineRadioMusicProviders = Object.freeze({
    register: register,
    activate: activate,
    initializeProvider: initializeProvider,
    initializeAll: initializeAll,
    retryInitialization: retryInitialization,
    selectView: selectView,
    getSelectedProviderId: function () { return selectedViewId; },
    getDefaultLibraryProviderId: function () { return defaultLibraryId; },
    getInitializationState: getInitializationState,
    getProviderState: getProviderState,
    refreshState: function (id) { publish('state', id); return Promise.resolve(getProviderState(id)); },
    subscribe: function (listener) {
      if (typeof listener !== 'function') return function () {};
      listeners.add(listener);
      return function () { listeners.delete(listener); };
    },
    get: function (id) { return providers.get(String(id || '').trim()) || null; },
    getActive: getActive,
    getState: getState,
    getCapabilities: getCapabilities,
    supports: function (id, capability) { return !!getCapabilities(id)[String(capability || '')]; },
    listDescriptors: listDescriptors,
    list: function () { return Object.freeze(Array.from(providers.keys())); },
    ready: function () { return readyPromise; },
    requiredMethods: Object.freeze(REQUIRED_METHODS.slice()),
    optionalMethods: Object.freeze(Object.keys(OPTIONAL_METHODS))
  });
})(window);
