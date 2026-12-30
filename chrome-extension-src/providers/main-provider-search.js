'use strict';

(function initializeMineRadioMainProviderSearch(global) {
  var DEFAULT_STORAGE_KEY = 'mineradio-main-search-provider-v1';
  var PRESENTATION_ORDER = Object.freeze(['netease', 'qishui', 'qq', 'kugou', 'spotify']);
  // Online services that are Coming Soon in this release stay out of search.
  var COMING_SOON_PROVIDER_IDS = Object.freeze(Array.isArray(global.MineRadioComingSoonProviderIds)
    ? global.MineRadioComingSoonProviderIds.slice()
    : ['netease', 'spotify', 'apple-music']);
  global.MineRadioComingSoonProviderIds = COMING_SOON_PROVIDER_IDS;
  var HIDDEN_STATUSES = Object.freeze({
    unconfigured: true,
    unavailable: true,
    coming_soon: true,
    blocked_by_provider: true,
  });

  function create(options) {
    options = options || {};
    var registry = options.registry;
    var storage = options.storage || global.localStorage;
    var searchOperation = options.search;
    var storageKey = String(options.storageKey || DEFAULT_STORAGE_KEY);
    var generation = 0;
    if (!registry || typeof registry.listDescriptors !== 'function') {
      throw new Error('MineRadio main provider search requires the provider registry');
    }
    if (typeof searchOperation !== 'function') {
      throw new Error('MineRadio main provider search requires a search operation');
    }

    function descriptorState(descriptor) {
      if (descriptor && descriptor.state) return descriptor.state;
      if (typeof registry.getProviderState === 'function') return registry.getProviderState(descriptor.id) || {};
      return {};
    }

    function isSearchable(descriptor) {
      if (!descriptor || !descriptor.id) return false;
      if (COMING_SOON_PROVIDER_IDS.indexOf(descriptor.id) >= 0) return false;
      if (typeof registry.supports === 'function' && !registry.supports(descriptor.id, 'search')) return false;
      var status = String(descriptorState(descriptor).status || '');
      return !HIDDEN_STATUSES[status];
    }

    function getTabs() {
      var descriptors = registry.listDescriptors().filter(isSearchable);
      var byId = {};
      descriptors.forEach(function (descriptor) { byId[descriptor.id] = descriptor; });
      var tabs = [
        Object.freeze({ id: 'all', providerId: 'all', labelKey: 'providers.searchAll' }),
        Object.freeze({ id: 'local', providerId: 'local', labelKey: 'providers.local.name' }),
      ];
      PRESENTATION_ORDER.forEach(function (id) {
        var descriptor = byId[id];
        if (!descriptor || id === 'local') return;
        tabs.push(Object.freeze({
          id: id,
          providerId: id,
          labelKey: descriptor.displayNameKey || ('providers.' + id + '.name'),
          state: descriptorState(descriptor),
        }));
      });
      // Services the host app adds (the Mac app's Apple Music) come right after Local while signed in.
      var external = global.MineRadioExternalSearchProviders || {};
      Object.keys(external).forEach(function (id) {
        var provider = external[id];
        if (!provider || typeof provider.search !== 'function') return;
        try { if (typeof provider.isAvailable === 'function' && !provider.isAvailable()) return; } catch (_) { return; }
        if (tabs.some(function (tab) { return tab.id === id; })) return;
        tabs.splice(2, 0, Object.freeze({ id: id, providerId: id, labelKey: 'providers.' + id + '.name', external: true }));
      });
      descriptors.forEach(function (descriptor) {
        if (descriptor.id === 'local' || PRESENTATION_ORDER.indexOf(descriptor.id) >= 0) return;
        tabs.push(Object.freeze({
          id: descriptor.id,
          providerId: descriptor.id,
          labelKey: descriptor.displayNameKey || ('providers.' + descriptor.id + '.name'),
          state: descriptorState(descriptor),
        }));
      });
      return Object.freeze(tabs);
    }

    function available(id) {
      return getTabs().some(function (tab) { return tab.id === id; });
    }

    function storedSelection() {
      try { return String(storage && storage.getItem(storageKey) || ''); } catch (_) { return ''; }
    }

    var selection = storedSelection();
    if (!available(selection)) {
      selection = 'all';
      try { if (storage && typeof storage.removeItem === 'function') storage.removeItem(storageKey); } catch (_) {}
    }

    function getSelection() {
      if (!available(selection)) selection = 'all';
      return selection;
    }

    function select(id) {
      var next = String(id || '');
      if (!available(next)) return false;
      if (selection !== next) generation += 1;
      selection = next;
      try { if (storage) storage.setItem(storageKey, next); } catch (_) {}
      return true;
    }

    function search(query, searchOptions) {
      searchOptions = searchOptions || {};
      var providerId = String(searchOptions.providerId || getSelection());
      if (!available(providerId)) providerId = 'all';
      var requestGeneration = ++generation;
      return guard(searchOperation(String(query == null ? '' : query), Object.assign({}, searchOptions, {
        providerId: providerId,
      })), requestGeneration);
    }

    function guard(operation, requestGeneration) {
      return Promise.resolve(operation).then(function (result) {
        if (requestGeneration !== generation) throw Object.assign(new Error('Search was superseded'), { code: 'SEARCH_CANCELLED' });
        return result;
      });
    }

    function nextPage(section) {
      section = section || {};
      var items = Array.isArray(section.items) ? section.items : [];
      return Object.freeze({
        offset: Number.isFinite(section.nextOffset) ? section.nextOffset : Math.max(0, Number(section.offset) || 0) + items.length,
        cursor: String(section.cursor || ''),
      });
    }

    function loadMore(query, section) {
      var providerId = String(section && section.providerId || '');
      if (!providerId || providerId === 'all' || providerId === 'local' && !available('local')) {
        return Promise.reject(new Error('A searchable provider section is required'));
      }
      if (!available(providerId)) return Promise.reject(new Error('The provider is no longer searchable'));
      return guard(searchOperation(String(query == null ? '' : query), {
        providerId: providerId,
        page: nextPage(section),
      }), generation);
    }

    function retry(query, section) {
      return loadMore(query, { providerId: section && section.providerId, nextOffset: 0, cursor: '', items: [] });
    }

    function mergeSection(previous, incoming) {
      var seen = new Set();
      var items = (previous.items || []).concat(incoming.items || []).filter(function (item) {
        var id = trackActionId(item);
        if (!id || seen.has(id)) return false;
        seen.add(id);
        return true;
      });
      return Object.freeze(Object.assign({}, incoming, { items: Object.freeze(items) }));
    }

    function trackActionId(record) {
      record = record || {};
      var providerId = String(record.providerId || record.provider || record.source || 'local');
      var id = String(record.id || record.providerTrackId || record.localFileId || '');
      if (!id) return '';
      return id.indexOf(providerId + ':') === 0 ? id : providerId + ':' + id;
    }

    return Object.freeze({
      getTabs: getTabs,
      getSelection: getSelection,
      select: select,
      search: search,
      loadMore: loadMore,
      retry: retry,
      cancel: function () { generation += 1; },
      mergeSection: mergeSection,
      nextPage: nextPage,
      trackActionId: trackActionId,
    });
  }

  global.MineRadioMainProviderSearch = Object.freeze({
    create: create,
    presentationOrder: PRESENTATION_ORDER,
    storageKey: DEFAULT_STORAGE_KEY,
  });
})(window);
