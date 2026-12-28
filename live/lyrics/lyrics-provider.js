(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.MineRadioLyricsProvider = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function normalize(provider) {
    if (!provider || typeof provider !== 'object') throw new Error('LYRICS_PROVIDER_INVALID');
    var id = String(provider.id || '');
    if (!/^[a-z0-9][a-z0-9._-]{1,63}$/.test(id)) throw new Error('LYRICS_PROVIDER_ID_INVALID');
    if (id.indexOf('qishui') >= 0) throw new Error('QISHUI_ZERO_NETWORK');
    if (typeof provider.canResolve !== 'function' || typeof provider.resolve !== 'function') throw new Error('LYRICS_PROVIDER_INTERFACE_INCOMPLETE');
    return Object.freeze({
      id: id,
      priority: Math.max(0, Math.min(100, Number(provider.priority) || 100)),
      canResolve: provider.canResolve.bind(provider),
      resolve: provider.resolve.bind(provider)
    });
  }

  return Object.freeze({ normalize: normalize });
});
