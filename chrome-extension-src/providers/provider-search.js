'use strict';

(function initializeMineRadioProviderSearch(global) {
  function create(options) {
    options = options || {};
    var registry = options.registry;
    var models = options.models || global.MineRadioProviderModels;
    var timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 8000;
    if (!registry || !models) throw new Error('MineRadio provider search dependencies did not initialize');

    function providerState(id, descriptor) {
      if (descriptor && descriptor.state) return descriptor.state;
      if (typeof registry.getProviderState === 'function') return registry.getProviderState(id) || {};
      var provider = registry.get(id);
      return provider && typeof provider.getState === 'function' ? provider.getState() || {} : {};
    }

    function errorFor(id, operation, raw) {
      return models.normalizeProviderError(id, operation, raw || { code: 'PROVIDER_UNAVAILABLE' });
    }

    function timeout(promise, id) {
      return new Promise(function (resolve, reject) {
        var settled = false;
        var timer = setTimeout(function () {
          if (settled) return;
          settled = true;
          reject(errorFor(id, 'search', { code: 'NETWORK_TIMEOUT', retryable: true }));
        }, timeoutMs);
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

    function searchDescriptor(descriptor, query, pageOptions) {
      var id = String(descriptor.id || '');
      var provider = registry.get(id);
      var state = providerState(id, descriptor);
      var accountId = String(state.account && state.account.id || '');
      var attemptId = String(state.authAttemptId || '');
      if (id !== 'local' && ((state.requiresAuthentication && !state.authenticated) || ['signed_out', 'unconfigured', 'unavailable', 'permission_required'].indexOf(state.status) >= 0)) {
        var code = state.status === 'permission_required' ? 'PERMISSION_REQUIRED' : (state.status === 'signed_out' || state.requiresAuthentication) ? 'AUTHENTICATION_REQUIRED' : 'PROVIDER_UNAVAILABLE';
        return Promise.resolve(Object.freeze({ providerId: id, kind: 'track', items: Object.freeze([]), offset: 0, cursor: '', total: null, hasMore: false, error: errorFor(id, 'search', { code: code }) }));
      }
      return timeout(Promise.resolve().then(function () {
        return provider.search(query, pageOptions || {});
      }), id).then(function (raw) {
        var current = providerState(id);
        if (id !== 'local' && (current.status === 'signed_out' || (current.requiresAuthentication && !current.authenticated)
          || String(current.account && current.account.id || '') !== accountId || String(current.authAttemptId || '') !== attemptId)) {
          throw errorFor(id, 'search', { code: 'AUTHENTICATION_REQUIRED' });
        }
        var source = Array.isArray(raw) ? { items: raw, offset: pageOptions && pageOptions.offset } : raw;
        var page = models.normalizeSearchPage(id, source || {});
        var seen = new Set();
        var items = page.items.filter(function (item) {
          if (seen.has(item.id)) return false;
          seen.add(item.id);
          return true;
        });
        return Object.freeze(Object.assign({}, page, { items: Object.freeze(items), nextOffset: page.offset + page.items.length }));
      }).catch(function (rawError) {
        return Object.freeze({ providerId: id, kind: 'track', items: Object.freeze([]), offset: 0, cursor: '', total: null, hasMore: false, error: errorFor(id, 'search', rawError) });
      });
    }

    function descriptorsFor(providerId) {
      var requested = String(providerId || 'all');
      var descriptors = typeof registry.listDescriptors === 'function' ? registry.listDescriptors() : [];
      if (requested !== 'all') {
        var provider = registry.get(requested);
        if (!provider || !registry.supports(requested, 'search')) throw models.capabilityError(requested, 'search');
        var selected = descriptors.find(function (item) { return item.id === requested; });
        return [selected || { id: requested, state: provider.getState ? provider.getState() : {} }];
      }
      return descriptors.filter(function (descriptor) {
        return !!registry.get(descriptor.id) && registry.supports(descriptor.id, 'search');
      }).sort(function (left, right) {
        if (left.id === 'local') return -1;
        if (right.id === 'local') return 1;
        return 0;
      });
    }

    async function search(query, searchOptions) {
      searchOptions = searchOptions || {};
      var text = String(query == null ? '' : query);
      var descriptors = descriptorsFor(searchOptions.providerId || 'all');
      var pages = searchOptions.pages && typeof searchOptions.pages === 'object' ? searchOptions.pages : {};
      var sections = await Promise.all(descriptors.map(function (descriptor) {
        var page = pages[descriptor.id] || searchOptions.page || {};
        return searchDescriptor(descriptor, text, page);
      }));
      var items = [];
      sections.forEach(function (section) {
        if (!section.error) section.items.forEach(function (item) { items.push(item); });
      });
      return Object.freeze({
        query: text,
        providerId: String(searchOptions.providerId || 'all'),
        sections: Object.freeze(sections),
        items: Object.freeze(items),
      });
    }

    return Object.freeze({ search: search });
  }

  global.MineRadioProviderSearch = Object.freeze({ create: create });
})(window);
