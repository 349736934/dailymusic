'use strict';

(function initializeMineRadioProviderModels(global) {
  var LEGACY_CAPABILITY_KEYS = [
    'authentication',
    'profile',
    'search',
    'playlists',
    'playlistDetails',
    'likedSongs',
    'recommendations',
    'relatedTracks',
    'lyrics',
    'translatedLyrics',
    'artwork',
    'trackMetadata',
    'albumMetadata',
    'artistMetadata',
    'playback',
    'audioQuality'
  ];
  var MODERN_CAPABILITY_KEYS = [
    'canLogin',
    'canSearch',
    'canLoadProfile',
    'canLoadLibrary',
    'canLoadPlaylists',
    'canLoadLikedSongs',
    'canLoadRecommendations',
    'canLoadRelatedTracks',
    'canLoadLyrics',
    'canResolvePlayback',
    'canControlRemotePlayback',
    'requiresPremium',
    'requiresServer',
    'supportsQrLogin',
    'supportsOAuth'
  ];
  var CAPABILITY_KEYS = LEGACY_CAPABILITY_KEYS.concat(MODERN_CAPABILITY_KEYS);
  var CAPABILITY_ALIASES = Object.freeze({
    authentication: 'canLogin',
    profile: 'canLoadProfile',
    search: 'canSearch',
    playlists: 'canLoadPlaylists',
    likedSongs: 'canLoadLikedSongs',
    recommendations: 'canLoadRecommendations',
    relatedTracks: 'canLoadRelatedTracks',
    lyrics: 'canLoadLyrics',
    playback: 'canResolvePlayback'
  });
  var PLAYBACK_MODES = Object.freeze([
    'local-object-url',
    'authorized-url',
    'provider-sdk',
    'remote-control',
    'unavailable'
  ]);
  var ENTITLEMENT_STATUSES = Object.freeze([
    'unknown',
    'not_required',
    'verified',
    'premium_required',
    'vip_required',
    'region_unavailable',
    'unavailable'
  ]);
  var SENSITIVE_METADATA_KEY = /token|cookie|secret|password|authorization|verifier|private.?key|session|credential/i;

  function hasOwn(value, key) {
    return Object.prototype.hasOwnProperty.call(value, key);
  }

  function cleanProviderId(value) {
    var id = String(value == null ? '' : value).trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(id)) throw new TypeError('Invalid MusicProvider id');
    return id;
  }

  function cleanId(value) {
    var id = String(value == null ? '' : value).trim();
    if (!id || id.length > 256) throw new TypeError('Provider record id is required');
    return id;
  }

  function sourceId(providerId, value) {
    var id = cleanId(value);
    var prefix = providerId + ':';
    return id.indexOf(prefix) === 0 ? cleanId(id.slice(prefix.length)) : id;
  }

  function providerRef(providerId, value) {
    var provider = cleanProviderId(providerId);
    return provider + ':' + sourceId(provider, value);
  }

  function finiteNumber(value, fallback) {
    var number = Number(value);
    return Number.isFinite(number) && number >= 0 ? number : (fallback || 0);
  }

  function optionalConfidence(value) {
    if (value == null || value === '') return null;
    var number = Number(value);
    return Number.isFinite(number) && number >= 0 && number <= 1 ? number : null;
  }

  function text(value) {
    return String(value == null ? '' : value);
  }

  function artistText(raw) {
    if (typeof raw.artist === 'string') return raw.artist;
    var artists = Array.isArray(raw.artists) ? raw.artists : (Array.isArray(raw.ar) ? raw.ar : []);
    return artists.map(function (artist) { return text(artist && (artist.name || artist.displayName) || artist); }).filter(Boolean).join(' / ');
  }

  function albumText(raw) {
    var album = raw.album != null ? raw.album : raw.al;
    return typeof album === 'object' && album ? text(album.name != null ? album.name : album.title) : text(album);
  }

  function freezeSafeMetadata(value, depth, seen) {
    if (value == null || typeof value !== 'object') return value;
    if (depth > 6 || seen.indexOf(value) >= 0) return null;
    seen.push(value);
    var result;
    if (Array.isArray(value)) {
      result = value.slice(0, 200).map(function (item) {
        return freezeSafeMetadata(item, depth + 1, seen);
      });
    } else {
      result = {};
      Object.keys(value).forEach(function (key) {
        if (SENSITIVE_METADATA_KEY.test(key)) return;
        var item = value[key];
        if (typeof item === 'function' || typeof item === 'symbol' || typeof item === 'undefined') return;
        result[key] = freezeSafeMetadata(item, depth + 1, seen);
      });
    }
    seen.pop();
    return Object.freeze(result);
  }

  function freezeMetadata(value) {
    if (!value || typeof value !== 'object') return Object.freeze({});
    return freezeSafeMetadata(value, 0, []);
  }

  function safeRecordBase(raw) {
    var result = {};
    Object.keys(raw || {}).forEach(function (key) {
      if (!SENSITIVE_METADATA_KEY.test(key)) result[key] = raw[key];
    });
    return result;
  }

  function rawArtistId(raw) {
    return raw && (raw.providerArtistId != null ? raw.providerArtistId : raw.id);
  }

  function normalizeArtist(providerId, raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    var provider = cleanProviderId(providerId || raw.providerId || raw.provider || raw.source);
    var artistId = sourceId(provider, rawArtistId(raw));
    var artwork = text(raw.artworkUrl || raw.cover || raw.picUrl || raw.imageUrl);
    return Object.assign(safeRecordBase(raw), {
      id: providerRef(provider, artistId),
      providerId: provider,
      providerArtistId: artistId,
      provider: provider,
      name: text(raw.name != null ? raw.name : raw.displayName),
      artworkUrl: artwork,
      cover: artwork,
      sourceMetadata: freezeMetadata(raw.sourceMetadata)
    });
  }

  function normalizeArtists(providerId, rawArtists) {
    if (!Array.isArray(rawArtists)) return Object.freeze([]);
    var items = [];
    rawArtists.forEach(function (raw) {
      if (!raw || typeof raw !== 'object' || rawArtistId(raw) == null || !text(rawArtistId(raw)).trim()) return;
      items.push(Object.freeze(normalizeArtist(providerId, raw)));
    });
    return Object.freeze(items);
  }

  function rawAlbumId(raw) {
    return raw && (raw.providerAlbumId != null ? raw.providerAlbumId : raw.id);
  }

  function normalizeAlbum(providerId, raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    var provider = cleanProviderId(providerId || raw.providerId || raw.provider || raw.source);
    var albumId = sourceId(provider, rawAlbumId(raw));
    var title = text(raw.title != null ? raw.title : raw.name);
    var artwork = text(raw.artworkUrl || raw.cover || raw.picUrl || raw.imageUrl);
    return Object.assign(safeRecordBase(raw), {
      id: providerRef(provider, albumId),
      providerId: provider,
      providerAlbumId: albumId,
      provider: provider,
      title: title,
      name: title,
      artists: normalizeArtists(provider, raw.artists || raw.ar),
      artworkUrl: artwork,
      cover: artwork,
      releaseDate: text(raw.releaseDate || raw.release_date),
      sourceMetadata: freezeMetadata(raw.sourceMetadata)
    });
  }

  function albumRecord(providerId, raw) {
    var candidate = raw && (raw.album != null ? raw.album : raw.al);
    if (!candidate || typeof candidate !== 'object' || rawAlbumId(candidate) == null || !text(rawAlbumId(candidate)).trim()) return null;
    return Object.freeze(normalizeAlbum(providerId, candidate));
  }

  function normalizeTrack(providerId, raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    var provider = cleanProviderId(providerId || raw.providerId || raw.provider || raw.source);
    var rawId = raw.providerTrackId != null ? raw.providerTrackId : (raw.id != null ? raw.id : raw.localFileId);
    var trackId = sourceId(provider, rawId);
    var artwork = text(raw.artworkUrl || raw.cover || raw.picUrl || raw.albumCover);
    var title = text(raw.name != null ? raw.name : raw.title);
    var lyric = text(raw.lyric);
    var playable = raw.playable === true;
    return Object.assign(safeRecordBase(raw), {
      id: providerRef(provider, trackId),
      providerId: provider,
      providerTrackId: trackId,
      provider: provider,
      source: provider,
      title: title,
      name: title,
      artists: normalizeArtists(provider, raw.artists || raw.ar),
      artist: artistText(raw),
      albumRecord: albumRecord(provider, raw),
      album: albumText(raw),
      duration: finiteNumber(raw.duration, 0),
      durationMs: finiteNumber(raw.durationMs, 0),
      cover: artwork,
      artworkUrl: artwork,
      lyric: lyric,
      lyricsAvailable: raw.lyricsAvailable === true || lyric.length > 0,
      playbackAvailable: raw.playbackAvailable === true || playable,
      metadataAvailable: raw.metadataAvailable === true,
      playable: playable,
      explicit: typeof raw.explicit === 'boolean' ? raw.explicit : null,
      isrc: text(raw.isrc).trim(),
      restriction: text(raw.restriction || raw.restrictionCode),
      sourceMetadata: freezeMetadata(raw.sourceMetadata)
    });
  }

  function normalizePlaylist(providerId, raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    var provider = cleanProviderId(providerId || raw.providerId || raw.provider || raw.source);
    var rawId = raw.providerPlaylistId != null ? raw.providerPlaylistId : raw.id;
    var playlistId = sourceId(provider, rawId);
    return Object.assign(safeRecordBase(raw), {
      id: providerRef(provider, playlistId),
      providerId: provider,
      providerPlaylistId: playlistId,
      provider: provider,
      name: text(raw.name != null ? raw.name : raw.title),
      description: text(raw.description),
      cover: text(raw.cover || raw.coverImgUrl || raw.picUrl || raw.artworkUrl),
      artworkUrl: text(raw.artworkUrl || raw.cover || raw.coverImgUrl || raw.picUrl),
      trackCount: Math.max(0, Math.floor(finiteNumber(raw.trackCount != null ? raw.trackCount : raw.count, 0))),
      owner: raw.owner == null ? null : raw.owner,
      editable: raw.editable === true,
      sourceMetadata: freezeMetadata(raw.sourceMetadata)
    });
  }

  function normalizeAccount(providerId, raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    var provider = cleanProviderId(providerId || raw.providerId || raw.provider);
    return Object.assign(safeRecordBase(raw), {
      providerId: provider,
      id: text(raw.id != null ? raw.id : raw.userId),
      displayName: text(raw.displayName != null ? raw.displayName : (raw.nickname != null ? raw.nickname : raw.name)),
      avatarUrl: text(raw.avatarUrl || raw.avatar || raw.avatarUrlLarge),
      authenticated: raw.authenticated === true,
      entitlement: raw.entitlement ? normalizeEntitlement(raw.entitlement) : null,
      sourceMetadata: freezeMetadata(raw.sourceMetadata)
    });
  }

  function normalizeLyrics(providerId, raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    var provider = cleanProviderId(providerId || raw.providerId || raw.provider);
    var rawTrackId = raw.providerTrackId != null ? raw.providerTrackId : (raw.trackId != null ? raw.trackId : raw.id);
    var body = text(raw.text != null ? raw.text : (raw.lyric != null ? raw.lyric : raw.content));
    return Object.freeze({
      providerId: provider,
      trackId: providerRef(provider, rawTrackId),
      providerTrackId: sourceId(provider, rawTrackId),
      text: body,
      lyric: body,
      format: text(raw.format || (raw.synchronized ? 'lrc' : 'plain')).toLowerCase(),
      provenance: text(raw.provenance || 'provider'),
      synchronized: raw.synchronized === true,
      confidence: optionalConfidence(raw.confidence),
      sourceMetadata: freezeMetadata(raw.sourceMetadata)
    });
  }

  function normalizeEntitlement(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    var status = text(raw.status).trim().toLowerCase();
    if (ENTITLEMENT_STATUSES.indexOf(status) < 0) status = 'unknown';
    return Object.freeze({
      status: status,
      verified: raw.verified === true,
      requiresPremium: raw.requiresPremium === true,
      requiresVip: raw.requiresVip === true,
      regionUnavailable: raw.regionUnavailable === true,
      product: text(raw.product),
      country: text(raw.country),
      sourceMetadata: freezeMetadata(raw.sourceMetadata)
    });
  }

  function normalizeCapabilities(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    var result = {};
    LEGACY_CAPABILITY_KEYS.forEach(function (key) {
      var alias = CAPABILITY_ALIASES[key];
      result[key] = !!(hasOwn(raw, key) ? raw[key] : (alias && raw[alias]));
    });
    MODERN_CAPABILITY_KEYS.forEach(function (key) {
      var legacy = '';
      Object.keys(CAPABILITY_ALIASES).some(function (candidate) {
        if (CAPABILITY_ALIASES[candidate] !== key) return false;
        legacy = candidate;
        return true;
      });
      result[key] = !!(hasOwn(raw, key) ? raw[key] : (legacy && raw[legacy]));
    });
    return Object.freeze(result);
  }

  function normalizedPageNumber(value) {
    return Math.max(0, Math.floor(finiteNumber(value, 0)));
  }

  function normalizeSearchPage(providerId, raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    var provider = cleanProviderId(providerId || raw.providerId || raw.provider);
    var kind = text(raw.kind || raw.type || 'track').trim().toLowerCase();
    if (['track', 'playlist', 'album', 'artist'].indexOf(kind) < 0) kind = 'track';
    var normalizer = kind === 'playlist' ? normalizePlaylist : kind === 'album' ? normalizeAlbum : kind === 'artist' ? normalizeArtist : normalizeTrack;
    var items = (Array.isArray(raw.items) ? raw.items : []).map(function (item) { return normalizer(provider, item); });
    return Object.freeze({
      providerId: provider,
      kind: kind,
      items: Object.freeze(items),
      offset: normalizedPageNumber(raw.offset),
      cursor: text(raw.cursor),
      total: raw.total == null ? null : normalizedPageNumber(raw.total),
      hasMore: raw.hasMore === true,
      error: raw.error || null
    });
  }

  function normalizePlaybackSource(providerId, raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    var provider = cleanProviderId(providerId || raw.providerId || raw.provider);
    var mode = text(raw.mode || 'unavailable').trim().toLowerCase();
    if (PLAYBACK_MODES.indexOf(mode) < 0) throw new TypeError('Invalid playback source mode');
    var rawTrackId = raw.providerTrackId != null ? raw.providerTrackId : (raw.trackId != null ? raw.trackId : raw.id);
    var mediaUrl = mode === 'authorized-url' ? text(raw.mediaUrl || raw.url) : '';
    var localUrl = mode === 'local-object-url' ? text(raw.localUrl || raw.url) : '';
    if (mode === 'authorized-url' && !mediaUrl) throw new TypeError('Authorized playback source requires a media URL');
    if (mode === 'local-object-url' && !localUrl) throw new TypeError('Local playback source requires an object URL');
    return Object.freeze({
      providerId: provider,
      trackId: providerRef(provider, rawTrackId),
      providerTrackId: sourceId(provider, rawTrackId),
      mode: mode,
      available: mode !== 'unavailable',
      bytePreflightAllowed: mode === 'authorized-url' && raw.bytePreflightAllowed === true,
      mediaUrl: mediaUrl,
      localUrl: localUrl,
      sdkReference: mode === 'provider-sdk' ? text(raw.sdkReference) : '',
      deviceId: mode === 'remote-control' ? text(raw.deviceId) : '',
      reason: text(raw.reason || raw.restriction),
      expiresAt: finiteNumber(raw.expiresAt, 0),
      entitlement: normalizeEntitlement(raw.entitlement),
      sourceMetadata: freezeMetadata(raw.sourceMetadata)
    });
  }

  function normalizeErrorCode(value) {
    var code = text(value || 'PROVIDER_ERROR').trim().toUpperCase();
    return /^[A-Z][A-Z0-9_]{1,63}$/.test(code) ? code : 'PROVIDER_ERROR';
  }

  function normalizeProviderError(providerId, operation, raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    var provider = cleanProviderId(providerId || raw.providerId || raw.provider);
    var error = new Error('The music provider request failed.');
    error.name = 'MusicProviderError';
    error.code = normalizeErrorCode(raw.code);
    error.providerId = provider;
    error.operation = text(operation || raw.operation).slice(0, 64);
    error.retryable = raw.retryable === true;
    error.retryAfter = finiteNumber(raw.retryAfter, 0);
    return error;
  }

  function capabilityError(providerId, capability) {
    var provider = cleanProviderId(providerId);
    var name = text(capability);
    if (CAPABILITY_KEYS.indexOf(name) < 0) throw new TypeError('Unknown MusicProvider capability: ' + name);
    var error = new Error('MusicProvider ' + provider + ' does not support ' + name);
    error.name = 'MusicProviderCapabilityError';
    error.code = 'CAPABILITY_UNAVAILABLE';
    error.providerId = provider;
    error.capability = name;
    error.retryable = false;
    return error;
  }

  global.MineRadioProviderModels = Object.freeze({
    capabilityKeys: Object.freeze(CAPABILITY_KEYS.slice()),
    playbackModes: PLAYBACK_MODES,
    entitlementStatuses: ENTITLEMENT_STATUSES,
    providerRef: providerRef,
    normalizeArtist: normalizeArtist,
    normalizeAlbum: normalizeAlbum,
    normalizeTrack: normalizeTrack,
    normalizePlaylist: normalizePlaylist,
    normalizeAccount: normalizeAccount,
    normalizeLyrics: normalizeLyrics,
    normalizeEntitlement: normalizeEntitlement,
    normalizeSearchPage: normalizeSearchPage,
    normalizePlaybackSource: normalizePlaybackSource,
    normalizeProviderError: normalizeProviderError,
    normalizeCapabilities: normalizeCapabilities,
    capabilityError: capabilityError
  });
})(window);
