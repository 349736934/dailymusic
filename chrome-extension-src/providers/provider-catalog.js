'use strict';
(function initializeProviderCatalog(global) {
  function create(options) {
    var registry = options.registry;
    var library = options.library;
    var translate = options.translate;
    var observed = new Map();
    var requests = new Map();
    var states = new Map();
    var listeners = new Set();
    function accountState(id) { return registry.getProviderState(id) || {}; }
    function scope(id) {
      var state = accountState(id);
      return [state.authenticated === true, state.authAttemptId || '', state.account && state.account.id || '',
        registry.supports(id, 'playlists'), registry.supports(id, 'canLoadLibrary')].join('|');
    }
    function supported(id) { return id !== 'local' && (registry.supports(id, 'playlists') || registry.supports(id, 'canLoadLibrary')); }
    function notify(id, invalidated) { listeners.forEach(function (listener) { try { listener({ providerId: id, invalidated: invalidated === true }); } catch (_) {} }); }
    function refresh(id) {
      if (!supported(id) || !accountState(id).authenticated) return Promise.resolve(null);
      var owner = scope(id);
      if (requests.has(id) && requests.get(id).scope === owner) return requests.get(id).promise;
      states.set(id, { status: 'loading', error: null });
      notify(id);
      var promise = Promise.resolve(library.load(id)).then(function (value) {
        if (owner !== scope(id)) return null;
        states.set(id, { status: 'ready', error: null });
        notify(id);
        return value;
      }).catch(function (error) {
        if (owner !== scope(id)) return null;
        states.set(id, { status: 'error', error: String(error && error.code || 'PROVIDER_UNAVAILABLE') });
        notify(id);
        return null;
      });
      var request = { scope: owner, promise: promise };
      requests.set(id, request);
      promise.then(function () { if (requests.get(id) === request) requests.delete(id); });
      return promise;
    }
    function handleState(event) {
      var id = event && event.providerId;
      if (!id || id === 'local') return;
      var owner = scope(id);
      if (observed.get(id) === owner) return;
      observed.set(id, owner);
      library.clearProvider(id);
      states.delete(id);
      notify(id);
      if (supported(id) && accountState(id).authenticated) refresh(id);
    }
    function snapshot() {
      var views = library.snapshot();
      return registry.listDescriptors().filter(function (descriptor) { return supported(descriptor.id); }).map(function (descriptor) {
        var id = descriptor.id;
        var account = accountState(id);
        var view = account.authenticated ? views.find(function (value) { return value.providerId === id; }) : null;
        return Object.freeze({ providerId: id, status: account.authenticated ? (states.get(id) || { status: 'ready' }).status : 'signed_out',
          error: account.authenticated && states.get(id) && states.get(id).error || '',
          playlists: Object.freeze(view && view.playlists || []), pages: view && view.pages || {} });
      });
    }
    function playlists(local) {
      var result = (local || []).slice();
      snapshot().forEach(function (section) {
        section.playlists.forEach(function (record) {
          var cover = /^(?:blob:|data:image\/|chrome-extension:)/i.test(String(record.cover || '')) ? record.cover : '';
          result.push(Object.freeze(Object.assign({}, record, { provider: section.providerId, editable: false, readOnly: true, cover: cover })));
        });
      });
      return Object.freeze(result);
    }
    function shelfItem(record) {
      var id = String(record.providerId || record.provider || 'local');
      var rawId = String(record.providerPlaylistId || record.id || '');
      var qualified = rawId.indexOf(id + ':') === 0 ? rawId : id + ':' + rawId;
      return { type: 'playlist', title: record.name, provider: id, playlistId: qualified, cover: record.cover || '',
        sub: translate('playlists.trackCount', { count: record.trackCount || 0 }) + ' · ' + translate('providers.' + id + '.name'),
        tag: translate(id === 'local' ? 'playlists.localTitle' : 'providers.playlists') };
    }
    if (registry.subscribe) registry.subscribe(handleState);
    library.subscribe(function (event) { notify(event.providerId, event.view === null); });
    return Object.freeze({ refresh: refresh, snapshot: snapshot, playlists: playlists, shelfItem: shelfItem,
      loadPage: function (id, kind) { return library.loadPage(id, kind); },
      initialize: function () { registry.listDescriptors().forEach(function (descriptor) { handleState({ providerId: descriptor.id }); }); },
      subscribe: function (listener) { listeners.add(listener); return function () { listeners.delete(listener); }; } });
  }
  global.MineRadioProviderCatalogModule = Object.freeze({ create: create });
})(window);
