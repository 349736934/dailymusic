'use strict';

(function initializeMineRadioProviderLibrary(global) {
  function create(options) {
    options = options || {};
    var registry = options.registry;
    var models = options.models || global.MineRadioProviderModels;
    if (!registry || !models) throw new Error('MineRadio provider library dependencies did not initialize');
    var cache = new Map();
    var versions = new Map();
    var listeners = new Set();
    var timeoutMs = Math.min(15000, Math.max(1, Number(options.timeoutMs) || 8000));
    var retryDelayMs = Math.min(2000, Math.max(1, Number(options.retryDelayMs) || 250));

    function accountScope(id) {
      var state = registry.getProviderState ? registry.getProviderState(id) || {} : {};
      return [id, state.authenticated === true, state.authAttemptId || '', state.account && state.account.id || ''].join('|');
    }

    function assertCurrent(entry) {
      if (cache.get(entry.id) !== entry || entry.scope !== accountScope(entry.id) || entry.version !== versions.get(entry.id)) {
        throw Object.assign(new Error('Provider library request was superseded'), { code: 'LIBRARY_CANCELLED' });
      }
    }

    function cached(id) {
      var entry = cache.get(String(id));
      return entry && entry.scope === accountScope(String(id)) ? entry : null;
    }

    function update(entry) {
      var library = entry.pages.library || { items: [] };
      var playlists = entry.pages.playlists || { items: [] };
      entry.view = Object.freeze({ providerId: entry.id, tracks: library.items, playlists: playlists.items,
        libraryCursor: library.cursor || '', playlistCursor: playlists.cursor || '',
        libraryHasMore: library.hasMore === true, playlistHasMore: playlists.hasMore === true,
        pages: Object.freeze(Object.assign({}, entry.pages)) });
      listeners.forEach(function (listener) { try { listener(Object.freeze({ providerId: entry.id, view: entry.view })); } catch (_) {} });
      return entry.view;
    }

    function begin(id) {
      var version = (versions.get(id) || 0) + 1;
      versions.set(id, version);
      var entry = { id: id, version: version, scope: accountScope(id), pages: {}, pending: {} };
      cache.set(id, entry);
      update(entry);
      return entry;
    }

    function provider(id, capability) {
      var key = String(id || '');
      var value = registry.get(key);
      if (!value || !registry.supports(key, capability)) throw models.capabilityError(key, capability);
      var state = registry.getProviderState ? registry.getProviderState(key) || {} : {};
      if (state.requiresAuthentication && !state.authenticated) {
        throw Object.assign(new Error('Provider authentication is required'), { code: 'AUTHENTICATION_REQUIRED' });
      }
      return value;
    }

    function requestPage(entry, owner, method, page, attempt) {
      assertCurrent(entry);
      var request = new Promise(function (resolve, reject) {
        var timer = setTimeout(function () {
          reject(Object.assign(new Error('Provider request timed out'), { code: 'PROVIDER_TIMEOUT' }));
        }, timeoutMs);
        function finish(callback, value) { clearTimeout(timer); callback(value); }
        try { Promise.resolve(owner[method](page)).then(function (value) { finish(resolve, value); }, function (error) { finish(reject, error); }); }
        catch (error) { finish(reject, error); }
      });
      return request.catch(function (error) {
        assertCurrent(entry);
        // Never retry authentication, capability, malformed data or timed-out work.
        if (attempt >= 2 || ['GATEWAY_UNAVAILABLE', 'NETWORK_ERROR'].indexOf(error && error.code) < 0) throw error;
        return new Promise(function (resolve) { setTimeout(resolve, retryDelayMs * Math.pow(2, attempt)); })
          .then(function () { return requestPage(entry, owner, method, page, attempt + 1); });
      });
    }

    function trackPage(id, raw) {
      raw = raw && typeof raw === 'object' ? raw : {};
      var items = Array.isArray(raw.items) ? raw.items : (Array.isArray(raw.tracks) ? raw.tracks : []);
      return Object.freeze({
        providerId: id,
        items: Object.freeze(items.map(function (item) { return models.normalizeTrack(id, item); })),
        cursor: String(raw.cursor || ''),
        total: raw.total == null ? null : Math.max(0, Number(raw.total) || 0),
        hasMore: raw.hasMore === true,
        offset: Math.max(0, Number(raw.offset) || 0),
      });
    }

    function playlistPage(id, raw) {
      var source = Array.isArray(raw) ? { items: raw } : raw && typeof raw === 'object' ? raw : {};
      var items = Array.isArray(source.items) ? source.items : [];
      return Object.freeze({
        providerId: id,
        items: Object.freeze(items.map(function (item) { return models.normalizePlaylist(id, item); })),
        cursor: String(source.cursor || ''),
        total: source.total == null ? null : Math.max(0, Number(source.total) || 0),
        hasMore: source.hasMore === true,
        offset: Math.max(0, Number(source.offset) || 0),
      });
    }

    async function load(id, loadOptions) {
      var key = String(id || '');
      loadOptions = loadOptions || {};
      var hasLibrary = registry.supports(key, 'canLoadLibrary');
      var hasPlaylists = registry.supports(key, 'playlists') || registry.supports(key, 'canLoadPlaylists');
      if (!hasLibrary && !hasPlaylists) throw models.capabilityError(key, 'canLoadLibrary');
      var active = cached(key);
      if (active && active.loading) return active.loading;
      var entry = begin(key);
      var operations = [];
      if (hasLibrary) operations.push(loadPage(key, 'library', loadOptions.library || {}));
      if (hasPlaylists) operations.push(loadPage(key, 'playlists', loadOptions.playlists || {}));
      entry.loading = Promise.all(operations).then(function () {
        assertCurrent(entry);
        return entry.view;
      });
      try { return await entry.loading; }
      finally { entry.loading = null; }
    }

    function loadPage(id, kind, pageOptions) {
      var key = String(id || '');
      var contract = { library: ['canLoadLibrary', 'getLibrary'], playlists: ['playlists', 'getPlaylists'], liked: ['canLoadLikedSongs', 'getLikedSongs'] }[kind];
      if (!contract) return Promise.reject(models.capabilityError(key, String(kind)));
      var owner;
      try { owner = provider(key, contract[0]); } catch (error) { return Promise.reject(error); }
      var entry = cached(key) || begin(key);
      if (entry.pending[kind]) return entry.pending[kind];
      var previous = entry.pages[kind];
      var page = Object.assign({ offset: previous && previous.nextOffset || 0, cursor: previous && previous.cursor || '' }, pageOptions || {});
      var operation = requestPage(entry, owner, contract[1], page, 0).then(function (raw) {
        assertCurrent(entry);
        var incoming = kind === 'playlists' ? playlistPage(key, raw) : trackPage(key, raw);
        var seen = new Set();
        var items = (previous && previous.items || []).concat(incoming.items).filter(function (item) {
          if (seen.has(item.id)) return false;
          seen.add(item.id);
          return true;
        });
        var stalled = incoming.hasMore && (!incoming.items.length || (previous && incoming.cursor && incoming.cursor === previous.cursor));
        entry.pages[kind] = Object.freeze(Object.assign({}, incoming, {
          items: Object.freeze(items),
          nextOffset: Math.max(0, Number(page.offset) || 0) + incoming.items.length,
          hasMore: incoming.hasMore && !stalled,
          error: stalled ? models.normalizeProviderError(key, kind, { code: 'PAGINATION_STALLED' }) : null,
        }));
        update(entry);
        return entry.pages[kind];
      });
      entry.pending[kind] = operation;
      function settled() { if (entry.pending[kind] === operation) delete entry.pending[kind]; }
      operation.then(settled, settled);
      return operation;
    }

    function loadLikedSongs(id, pageOptions) {
      var key = String(id || '');
      var owner = provider(key, 'canLoadLikedSongs');
      return Promise.resolve(owner.getLikedSongs(pageOptions || {})).then(function (raw) { return trackPage(key, raw); });
    }

    function clearProvider(id) {
      var key = String(id || '');
      cache.delete(key);
      versions.set(key, (versions.get(key) || 0) + 1);
      listeners.forEach(function (listener) { try { listener(Object.freeze({ providerId: key, view: null })); } catch (_) {} });
    }

    return Object.freeze({
      load: load,
      loadPage: loadPage,
      loadLikedSongs: loadLikedSongs,
      getCached: function (id) { var entry = cached(id); return entry && entry.view || null; },
      snapshot: function () { return Object.freeze(Array.from(cache.values()).filter(function (entry) { return entry.scope === accountScope(entry.id); }).map(function (entry) { return entry.view; })); },
      subscribe: function (listener) { listeners.add(listener); return function () { listeners.delete(listener); }; },
      cancel: clearProvider,
      clearProvider: clearProvider,
      handleLogout: clearProvider,
      clearAll: function () { Array.from(cache.keys()).forEach(clearProvider); },
    });
  }

  global.MineRadioProviderLibrary = Object.freeze({ create: create });
})(window);
