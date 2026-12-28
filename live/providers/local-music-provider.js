'use strict';

(function registerMineRadioLocalMusicProvider(global) {
  var registry = global.MineRadioMusicProviders;
  var models = global.MineRadioProviderModels;
  var platform = global.MineradioLocal;
  if (!registry) throw new Error('MineRadio MusicProvider registry did not initialize');
  if (!models) throw new Error('MineRadio provider models did not initialize');
  if (!platform) throw new Error('MineRadio local browser platform did not initialize');

  var state = {
    initialized: false,
    trackCount: 0,
    playlistCount: 0,
  };

  async function initialize() {
    var snapshots = await Promise.all([platform.listTracks(false), platform.listPlaylists()]);
    state.trackCount = Number(snapshots[0] && snapshots[0].count) || 0;
    state.playlistCount = Array.isArray(snapshots[1]) ? snapshots[1].length : 0;
    state.initialized = true;
    return getState();
  }

  async function getLibrary() {
    var snapshot = await platform.listTracks(false);
    state.trackCount = Number(snapshot && snapshot.count) || 0;
    return Object.assign({}, snapshot, {
      count: state.trackCount,
      tracks: (snapshot && snapshot.tracks || []).map(normalizeLocalTrack)
    });
  }

  async function getPlaylists() {
    var playlists = await platform.listPlaylists();
    state.playlistCount = Array.isArray(playlists) ? playlists.length : 0;
    return playlists.map(function (playlist) { return models.normalizePlaylist('local', playlist); });
  }

  async function search(query) {
    var needle = String(query || '').trim().toLocaleLowerCase();
    if (!needle) return [];
    var snapshot = await getLibrary();
    return (snapshot && snapshot.tracks || []).filter(function (track) {
      return [track && track.name, track && track.artist, track && track.album,
        track && track.albumArtist, track && track.localPath,
        Array.isArray(track && track.genre) ? track.genre.join(' ') : '']
        .join(' ').toLocaleLowerCase().indexOf(needle) >= 0;
    });
  }

  function getTrack(id) {
    return Promise.resolve(platform.getTrack(String(id && (id.localFileId || id.providerTrackId || id.id) || id || '').replace(/^local:/, '')))
      .then(function (track) { return track ? normalizeLocalTrack(track) : null; });
  }

  function play(track) {
    return getTrack(track);
  }

  function getArtwork(track) {
    return Promise.resolve(String(track && (track.picUrl || track.cover) || ''));
  }

  function getPlaylist(id) {
    return Promise.resolve(platform.getPlaylist(String(id && (id.providerPlaylistId || id.id) || id || '').replace(/^local:/, '')))
      .then(function (playlist) { return playlist ? models.normalizePlaylist('local', playlist) : null; });
  }

  function getLyrics(track) {
    return getTrack(track).then(function (resolved) { return resolved ? String(resolved.lyric || '') : ''; });
  }

  function getCapabilities() {
    return models.normalizeCapabilities({
      search: true,
      canLoadLibrary: true,
      playlists: true,
      playlistDetails: true,
      lyrics: true,
      artwork: true,
      trackMetadata: true,
      playback: true
    });
  }

  function normalizeLocalTrack(track) {
    var normalized = models.normalizeTrack('local', Object.assign({}, track, {
      providerTrackId: track && (track.localFileId || track.providerTrackId || track.id),
      playable: !!(track && track.localUrl && !track.localMissing)
    }));
    if (!normalized.localFileId) normalized.localFileId = normalized.providerTrackId;
    return normalized;
  }

  function getState() {
    return Object.freeze({
      authenticated: false,
      requiresAuthentication: false,
      hasLocalLibrary: true,
      hasLocalTracks: state.trackCount > 0,
      initialized: state.initialized,
      status: state.initialized ? 'ready' : 'initializing',
      trackCount: state.trackCount,
      playlistCount: state.playlistCount,
    });
  }

  var provider = Object.freeze({
    id: 'local',
    displayNameKey: 'providers.local.name',
    initialize: initialize,
    search: search,
    getLibrary: getLibrary,
    getPlaylists: getPlaylists,
    getTrack: getTrack,
    play: play,
    getArtwork: getArtwork,
    getPlaylist: getPlaylist,
    getLyrics: getLyrics,
    getCapabilities: getCapabilities,
    getState: getState,
  });

  global.LocalMusicProvider = provider;
  registry.register(provider);
  registry.activate('local');
})(window);
