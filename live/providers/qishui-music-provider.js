'use strict';

(function registerMineRadioQishuiMusicProvider(global) {
  var registry = global.MineRadioMusicProviders;
  var models = global.MineRadioProviderModels;
  if (!registry || !models) throw new Error('MineRadio Qishui provider dependencies did not initialize');
  // A build that has an official Qishui gateway (the Mac app, when one is configured)
  // supplies a transport; it then gets the officially authorized provider instead.
  var official = global.MineRadioQishuiOfficialProvider;
  var transport = global.MineRadioQishuiOfficialTransport;
  if (official && transport && global.MineRadioProviderAuthState) {
    var authorized = official.create({ transport: transport, models: models, authState: global.MineRadioProviderAuthState });
    global.QishuiMusicProvider = authorized;
    registry.register(authorized);
    return;
  }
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
  function unavailable(capability) { return Promise.reject(models.capabilityError('qishui', capability)); }
  var provider = Object.freeze({
    id: 'qishui',
    displayNameKey: 'providers.qishui.name',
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
    getLyrics: function () { return unavailable('lyrics'); },
    getCapabilities: function () { return capabilities; },
    getState: function () { return state; },
  });
  global.QishuiMusicProvider = provider;
  registry.register(provider);
})(window);
