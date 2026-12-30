'use strict';

(function registerMineRadioQQMusicProvider(global) {
  var registry = global.MineRadioMusicProviders;
  var models = global.MineRadioProviderModels;
  if (!registry || !models) throw new Error('MineRadio QQ provider dependencies did not initialize');

  var capabilities = models.normalizeCapabilities({});
  var state = Object.freeze({
    initialized: true,
    status: 'blocked_by_provider',
    authenticated: false,
    networkEnabled: false,
    requiresAuthentication: false,
    hasLocalLibrary: false,
    hasLocalTracks: false,
  });

  function unavailable(capability) {
    return Promise.reject(models.capabilityError('qq', capability));
  }

  var provider = Object.freeze({
    id: 'qq',
    displayNameKey: 'providers.qq.name',
    initialize: function () { return Promise.resolve(state); },
    search: function () { return Promise.resolve([]); },
    getLibrary: function () { return Promise.resolve({ count: 0, tracks: [] }); },
    getPlaylists: function () { return Promise.resolve([]); },
    getTrack: function () { return Promise.resolve(null); },
    play: function () { return unavailable('playback'); },
    getArtwork: function () { return Promise.resolve(''); },
    getProfile: function () { return unavailable('profile'); },
    login: function () { return unavailable('authentication'); },
    logout: function () { return unavailable('authentication'); },
    getCapabilities: function () { return capabilities; },
    getState: function () { return state; },
  });

  global.QQMusicProvider = provider;
  registry.register(provider);
})(window);
