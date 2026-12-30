'use strict';

(function registerMineRadioKugouMusicProvider(global) {
  var registry = global.MineRadioMusicProviders;
  var models = global.MineRadioProviderModels;
  if (!registry || !models) throw new Error('MineRadio Kugou provider dependencies did not initialize');

  var capabilities = models.normalizeCapabilities({});
  var state = Object.freeze({
    initialized: true,
    status: 'blocked_by_provider',
    authenticated: false,
    networkEnabled: false,
    requiresAuthentication: false,
    hasLocalLibrary: false,
    hasLocalTracks: false
  });

  var provider = Object.freeze({
    id: 'kugou',
    displayNameKey: 'providers.kugou.name',
    initialize: function () { return Promise.resolve(state); },
    search: function () { return Promise.resolve([]); },
    getLibrary: function () { return Promise.resolve({ count: 0, tracks: [] }); },
    getPlaylists: function () { return Promise.resolve([]); },
    getTrack: function () { return Promise.resolve(null); },
    play: function () { return Promise.reject(models.capabilityError('kugou', 'playback')); },
    getArtwork: function () { return Promise.resolve(''); },
    getCapabilities: function () { return capabilities; },
    getState: function () { return state; }
  });

  global.KugouMusicProvider = registry.register(provider);
})(window);
