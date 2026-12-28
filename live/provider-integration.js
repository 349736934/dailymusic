'use strict';

(function initializeMineRadioProviderIntegration(global) {
  var registry = global.MineRadioMusicProviders;
  var models = global.MineRadioProviderModels;
  if (!registry || !models) return;
  var searchController = global.MineRadioProviderSearch ? global.MineRadioProviderSearch.create({ registry: registry, models: models }) : null;
  var libraryController = global.MineRadioProviderLibrary ? global.MineRadioProviderLibrary.create({ registry: registry, models: models }) : null;
  var providerStateGenerations = new Map();
  var playbackResolutionSerial = 0;
  var activePlaybackStage = null;
  var committedMediaUrl = '';
  if (registry.subscribe) registry.subscribe(function (event) {
    if (!event || event.type !== 'state' || !event.providerId) return;
    providerStateGenerations.set(event.providerId, (providerStateGenerations.get(event.providerId) || 0) + 1);
  });
  if (libraryController && global.MineRadioProviderCatalogModule) {
    global.MineRadioProviderCatalog = global.MineRadioProviderCatalogModule.create({
      registry: registry, library: libraryController,
      translate: function (key, params) { return global.MineRadioI18n ? global.MineRadioI18n.t(key, params) : key; },
    });
  }

  function providerIdFor(record) {
    var explicit = String(record && (record.providerId || record.provider || record.source) || '');
    if (explicit) return explicit;
    var id = String(record && record.id || '');
    var separator = id.indexOf(':');
    return separator > 0 ? id.slice(0, separator) : 'local';
  }

  function normalizedTrack(record) {
    var source = record || {};
    var providerId = providerIdFor(source);
    if (providerId === 'local' && source.localUrl && source.localMissing !== true && source.playable !== false) {
      source = Object.assign({}, source, { playable: true });
    }
    return models.normalizeTrack(providerId, source);
  }

  function queueIdentity(record) {
    var source = record || {};
    var providerId = providerIdFor(source);
    var sourceId = source.providerTrackId != null ? source.providerTrackId
      : (source.id != null && source.id !== '' ? source.id
        : (source.localFileId != null && source.localFileId !== '' ? source.localFileId : source.localKey));
    if (sourceId == null || sourceId === '') return '';
    try {
      return models.providerRef(providerId, sourceId);
    } catch (_) {
      return '';
    }
  }

  function providerSourceId(providerId, value) {
    var qualified = models.providerRef(providerId, value);
    return qualified.slice(String(providerId).length + 1);
  }

  function stableSnapshotSourceId(providerId, value) {
    var sourceId = '';
    try { sourceId = providerSourceId(providerId, value); } catch (_) { return ''; }
    return /^[A-Za-z0-9][A-Za-z0-9._~-]{0,255}$/.test(sourceId) ? sourceId : '';
  }

  function stableArtistSnapshot(providerId, artist) {
    artist = artist && typeof artist === 'object' ? artist : {};
    var sourceId = stableSnapshotSourceId(providerId, artist.providerArtistId != null ? artist.providerArtistId : artist.id);
    if (!sourceId) return null;
    var result = { providerId: providerId };
    result.providerArtistId = sourceId;
    result.id = models.providerRef(providerId, sourceId);
    if (artist.name != null && String(artist.name)) result.name = String(artist.name);
    return Object.keys(result).length > 1 ? result : null;
  }

  function stableAlbumSnapshot(providerId, album) {
    album = album && typeof album === 'object' ? album : {};
    var sourceId = stableSnapshotSourceId(providerId, album.providerAlbumId != null ? album.providerAlbumId : album.id);
    if (!sourceId) return null;
    var result = { providerId: providerId };
    result.providerAlbumId = sourceId;
    result.id = models.providerRef(providerId, sourceId);
    var title = String(album.name != null ? album.name : album.title || '');
    if (title) {
      result.name = title;
      result.title = title;
    }
    return Object.keys(result).length > 1 ? result : null;
  }

  function createQueueSnapshot(record) {
    record = record && typeof record === 'object' ? record : {};
    var providerId = providerIdFor(record);
    var rawTrackId = record.providerTrackId != null ? record.providerTrackId
      : (record.id != null && record.id !== '' ? record.id : record.localFileId);
    var providerTrackId = stableSnapshotSourceId(providerId, rawTrackId);
    if (!providerTrackId) return {};
    var id = models.providerRef(providerId, providerTrackId);
    var title = String(record.name != null ? record.name : record.title || '');
    var snapshot = {
      providerId: providerId,
      providerTrackId: providerTrackId,
      id: id,
      provider: providerId,
      source: providerId,
    };
    if (['local', 'song', 'podcast'].indexOf(record.type) >= 0) snapshot.type = record.type;
    if (title) {
      snapshot.name = title;
      snapshot.title = title;
    }
    ['artist', 'album', 'radioName'].forEach(function (key) {
      if (record[key] != null && String(record[key])) snapshot[key] = String(record[key]);
    });
    ['programId', 'radioId'].forEach(function (key) {
      var value = stableSnapshotSourceId(providerId, record[key]);
      if (value) snapshot[key] = value;
    });
    if (/^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$/i.test(String(record.isrc || ''))) snapshot.isrc = String(record.isrc);
    ['duration', 'durationMs'].forEach(function (key) {
      var value = Number(record[key]);
      if (Number.isFinite(value) && value >= 0) snapshot[key] = value;
    });
    if (typeof record.explicit === 'boolean') snapshot.explicit = record.explicit;
    var artists = (Array.isArray(record.artists) ? record.artists : []).slice(0, 6).map(function (artist) {
      return stableArtistSnapshot(providerId, artist);
    }).filter(Boolean);
    if (artists.length) snapshot.artists = artists;
    var album = stableAlbumSnapshot(providerId, record.albumRecord);
    if (album) snapshot.albumRecord = album;
    if (providerId === 'local') { snapshot.localMissing = true; snapshot.localFileId = providerTrackId; }
    return snapshot;
  }

  function hydrateQueueSnapshot(queue, localTracks) {
    var localById = new Map();
    (localTracks || []).forEach(function (track) { localById.set(queueIdentity(track), track); });
    return (queue || []).map(function (record) {
      var safe = createQueueSnapshot(record);
      if (!safe.id) return null;
      if (safe.providerId !== 'local') return safe;
      // Only IndexedDB's current library may restore Local sources. Deleted tracks
      // and tombstoned folder entries are absent there; never resurrect from a queue.
      var live = localById.get(safe.id);
      return live && live.localUrl ? normalizedTrack(Object.assign({}, live, { providerId: 'local', localMissing: false })) : null;
    }).filter(Boolean);
  }

  function toast(key) {
    var api = global.MineRadioI18n;
    var message = api && typeof api.t === 'function' ? api.t(key) : key;
    if (typeof global.showToast === 'function') global.showToast(message);
  }

  function addToQueue(tracks, options) {
    options = options || {};
    var queue = Array.isArray(global.playQueue) ? global.playQueue : (global.playQueue = []);
    var existing = new Set(queue.map(queueIdentity).filter(Boolean));
    var added = [];
    (Array.isArray(tracks) ? tracks : []).forEach(function (record) {
      var track = normalizedTrack(record);
      var identity = queueIdentity(track);
      if (!identity || existing.has(identity)) return;
      existing.add(identity);
      queue.push(track);
      added.push(track);
    });
    if (added.length && typeof global.safeRenderQueuePanel === 'function') global.safeRenderQueuePanel('provider-add-queue');
    if (added.length && typeof global.scheduleShelfRebuild === 'function') global.scheduleShelfRebuild('provider-add-queue', true);
    if (options.play === true && added[0]) return playTrack(added[0]);
    return added;
  }

  function resolveForPlayback(record, options) {
    options = options || {};
    var playbackRequest = options.providerPrepared ? playbackResolutionSerial : ++playbackResolutionSerial;
    var inheritedPlaybackLease = record && record.__providerPlaybackLeaseValid;
    var track = normalizedTrack(record);
    if (typeof inheritedPlaybackLease === 'function') {
      Object.defineProperty(track, '__providerPlaybackLeaseValid', { value: inheritedPlaybackLease, enumerable: false });
    }
    var providerId = track.providerId;
    function playbackSource(value) {
      if (value && value.playbackSource) return models.normalizePlaybackSource(providerId, Object.assign({ trackId: track.providerTrackId }, value.playbackSource));
      if (providerId === 'local' && value && value.localUrl && value.playable !== false) {
        return models.normalizePlaybackSource(providerId, { trackId: track.providerTrackId, mode: 'local-object-url', localUrl: value.localUrl });
      }
      if (value && value.mediaUrl) {
        return models.normalizePlaybackSource(providerId, { trackId: track.providerTrackId, mode: 'authorized-url', mediaUrl: value.mediaUrl, expiresAt: value.expiresAt, entitlement: value.entitlement });
      }
      return models.normalizePlaybackSource(providerId, { trackId: track.providerTrackId, mode: 'unavailable', reason: value && value.restriction });
    }
    function prepared(value) {
      var source;
      try { source = playbackSource(value); } catch (_) { return null; }
      if (!source.available || (source.mode !== 'local-object-url' && source.mode !== 'authorized-url')) return null;
      var result = models.normalizeTrack(providerId, Object.assign({}, track, value, {
        playbackSource: source,
        localUrl: source.localUrl || source.mediaUrl,
        mediaUrl: source.mediaUrl,
        playable: true,
      }));
      if (value && typeof value.__providerPlaybackLeaseValid === 'function') {
        Object.defineProperty(result, '__providerPlaybackLeaseValid', { value: value.__providerPlaybackLeaseValid, enumerable: false });
      }
      return result;
    }
    if (options.providerPrepared && providerId !== 'local'
      && (!track.__providerPlaybackLeaseValid || !track.__providerPlaybackLeaseValid())) return Promise.resolve(null);
    if (providerId === 'local' || options.providerPrepared) {
      var localOrPrepared = prepared(track);
      if (localOrPrepared) return Promise.resolve(localOrPrepared);
      toast('providers.playbackUnavailable');
      return Promise.resolve(null);
    }
    var provider = registry.get(providerId);
    if (!provider || !registry.supports(providerId, 'playback')) {
      toast('providers.playbackUnavailable');
      return Promise.resolve(null);
    }
    var providerState = registry.getProviderState(providerId) || {};
    if (providerState.requiresAuthentication && !providerState.authenticated) {
      toast('providers.playbackUnavailable');
      return Promise.resolve(null);
    }
    if (options.signal && options.signal.aborted) return Promise.resolve(null);
    var playbackOwner = providerOperationScope(providerId);
    var resolve = typeof provider.resolvePlayback === 'function' ? provider.resolvePlayback : provider.play;
    return Promise.resolve(resolve.call(provider, track, options)).then(function (resolved) {
      if ((options.signal && options.signal.aborted)
        || playbackRequest !== playbackResolutionSerial
        || providerOperationScope(providerId) !== playbackOwner) return null;
      var result = prepared(resolved);
      if (!result) throw new Error('Provider returned no supported playback source');
      var committed = false;
      var leaseValid = function () {
        return (committed || playbackRequest === playbackResolutionSerial) && providerOperationScope(providerId) === playbackOwner;
      };
      leaseValid.commit = function () { if (!leaseValid()) return false; committed = true; return true; };
      Object.defineProperty(result, '__providerPlaybackLeaseValid', {
        enumerable: false,
        value: leaseValid
      });
      return result;
    }).catch(function () {
      if (playbackRequest !== playbackResolutionSerial || providerOperationScope(providerId) !== playbackOwner) return null;
      toast('providers.error');
      return null;
    });
  }

  async function prepareQueueTrack(track, options) {
    if (activePlaybackStage) await activePlaybackStage.cancel();
    return resolveForPlayback(track, options);
  }

  function releaseUnusedMediaSource() {
    if (committedMediaUrl && (!global.audio || global.audio.src !== committedMediaUrl)) {
      global.URL.revokeObjectURL(committedMediaUrl);
      committedMediaUrl = '';
    }
  }

  function invalidatePlaybackRequests() {
    playbackResolutionSerial += 1;
    if (activePlaybackStage) activePlaybackStage.cancel();
  }

  async function stagePlayback(track) {
    var media = global.audio;
    var lease = track && track.__providerPlaybackLeaseValid;
    if (!track || track.providerId === 'local' || typeof lease !== 'function' || !lease()) return null;
    // Permission to stream does not imply permission to buffer/decode a whole file.
    if (!track.playbackSource || track.playbackSource.bytePreflightAllowed !== true) return null;
    var url;
    try {
      url = new URL(track.mediaUrl);
      var ownBlob = url.protocol === 'blob:' && global.location && url.origin === global.location.origin;
      if ((!ownBlob && url.protocol !== 'https:') || url.username || url.password) return null;
    } catch (_) { return null; }
    if (typeof global.fetch !== 'function') return null;
    if (activePlaybackStage) await activePlaybackStage.cancel();
    if (!lease() || global.audio !== media) return null;
    var controller = new AbortController();
    var sourceUrl = '';
    var finished = false;
    var timer;
    var deadline = Date.now() + 15000;
    var maxBytes = 32 * 1024 * 1024;
    function valid() { return !finished && lease() && global.audio === media && !controller.signal.aborted; }
    function assertValid() { if (!valid()) throw new Error('Playback validation cancelled'); }
    function cleanup() {
      clearTimeout(timer);
      if (activePlaybackStage === handle) activePlaybackStage = null;
    }
    var handle = {
      media: media,
      get sourceUrl() { return sourceUrl; },
      commit: function () {
        if (!valid() || !sourceUrl || !global.audio || global.audio.src !== sourceUrl || global.audio.paused) return false;
        if (lease.commit && !lease.commit()) return false;
        finished = true;
        releaseUnusedMediaSource();
        committedMediaUrl = sourceUrl;
        cleanup();
        return true;
      },
      cancel: function () {
        if (finished) return;
        finished = true;
        controller.abort();
        if (sourceUrl) { global.URL.revokeObjectURL(sourceUrl); sourceUrl = ''; }
        cleanup();
      },
    };
    activePlaybackStage = handle;
    var aborted = new Promise(function (_, reject) {
      controller.signal.addEventListener('abort', function () { reject(new Error('Playback validation cancelled')); }, { once: true });
    });
    function bounded(promise) { return Promise.race([promise, aborted]); }
    function poll() {
      if (!valid() || Date.now() >= deadline) { handle.cancel(); return; }
      timer = setTimeout(poll, 40);
    }
    poll();
    try {
      var response = await bounded(global.fetch(url.href, {
        credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', redirect: 'error', signal: controller.signal,
      }));
      assertValid();
      if (!response.ok || response.redirected || response.type === 'opaque'
        || (response.url && response.url !== url.href) || !response.body
        || Number(response.headers.get('content-length')) > maxBytes) throw new Error('Media response unavailable');
      var reader = response.body.getReader();
      var chunks = [];
      var byteCount = 0;
      try {
        for (;;) {
          var chunk = await bounded(reader.read());
          assertValid();
          if (chunk.done) break;
          byteCount += chunk.value.byteLength;
          if (byteCount > maxBytes) throw new Error('Media exceeds validation budget');
          chunks.push(chunk.value);
        }
      } finally { await reader.cancel().catch(function () {}); }
      if (!byteCount) throw new Error('Media is empty');
      var blob = new Blob(chunks, { type: response.headers.get('content-type') || 'application/octet-stream' });
      chunks = null;
      var context = global.audioCtx;
      if (!context || context.state === 'closed') {
        var AudioContextCtor = global.AudioContext || global.webkitAudioContext;
        if (!AudioContextCtor) throw new Error('Media decoder unavailable');
        context = global.audioCtx = new AudioContextCtor();
      }
      var bytes = await bounded(blob.arrayBuffer());
      assertValid();
      var decoded = await bounded(context.decodeAudioData(bytes));
      assertValid();
      if (!decoded || !(decoded.duration > 0) || decoded.duration > 1800
        || decoded.numberOfChannels > 2 || decoded.sampleRate > 192000
        || decoded.length * decoded.numberOfChannels * 4 > 256 * 1024 * 1024) throw new Error('Decoded media exceeds validation budget');
      decoded = null;
      sourceUrl = global.URL.createObjectURL(blob);
      assertValid();
      // No src, pause, play, queue, lyrics, or graph mutation occurs in validation.
      return handle;
    } catch (_) {
      handle.cancel();
      return null;
    }
  }

  async function playTrack(record) {
    var resolved = await prepareQueueTrack(record);
    if (!resolved) return false;
    var queue = Array.isArray(global.playQueue) ? global.playQueue : (global.playQueue = []);
    var resolvedIdentity = queueIdentity(resolved);
    var index = queue.findIndex(function (track) { return queueIdentity(track) === resolvedIdentity; });
    if (index < 0) index = queue.length;
    if (typeof global.playQueueAt !== 'function') return false;
    return global.playQueueAt(index, { manual: true, providerPrepared: true, providerRecord: resolved });
  }

  function openPlaylist(playlist) {
    var providerId = providerIdFor(playlist);
    var provider = registry.get(providerId);
    if (!provider || !registry.supports(providerId, 'playlistDetails')) return Promise.reject(models.capabilityError(providerId, 'playlistDetails'));
    return provider.getPlaylist(playlist);
  }

  async function loadPlaylistPage(providerId, playlistId, options) {
    var id = String(providerId || '');
    var provider = registry.get(id);
    if (!provider || !registry.supports(id, 'playlistDetails')) throw models.capabilityError(id, 'playlistDetails');
    function scope() {
      var state = registry.getProviderState(id) || {};
      return [state.authenticated === true, state.authAttemptId || '', state.account && state.account.id || ''].join('|');
    }
    var state = registry.getProviderState(id) || {};
    if (state.requiresAuthentication && !state.authenticated) throw Object.assign(new Error('Authentication required'), { code: 'AUTHENTICATION_REQUIRED' });
    var owner = scope();
    var record = models.normalizePlaylist(id, { id: playlistId });
    options = options || {};
    var raw = await provider.getPlaylist(record, options);
    if (scope() !== owner) throw Object.assign(new Error('Playlist request was superseded'), { code: 'LIBRARY_CANCELLED' });
    raw = raw || {};
    var seen = new Set();
    var incoming = raw.tracks || raw.items || [];
    var tracks = incoming.map(function (track) { return models.normalizeTrack(id, track); }).filter(function (track) {
      if (seen.has(track.id)) return false;
      seen.add(track.id);
      return true;
    });
    var playlist = models.normalizePlaylist(id, Object.assign({}, record, raw.playlist || {}, { editable: false, readOnly: true, subscribed: false }));
    // The shared detail renderer expects a raw ID and always applies the provider prefix itself.
    playlist.id = playlist.providerPlaylistId;
    if (!/^(?:blob:|data:image\/|chrome-extension:)/i.test(playlist.cover)) playlist.cover = '';
    return { playlist: playlist, tracks: tracks, hasMore: raw.hasMore === true && incoming.length > 0,
      total: raw.total == null ? Math.max(playlist.trackCount, tracks.length) : raw.total,
      nextOffset: Math.max((Number(options.offset) || 0) + incoming.length, Number(raw.nextOffset) || 0), cursor: String(raw.cursor || '') };
  }

  function detailDescriptor(type, record) {
    var kind = String(type || '');
    var source = record || {};
    var providerId = providerIdFor(source);
    var album = source.albumRecord || {};
    var artist = Array.isArray(source.artists) && source.artists[0] || {};
    var value = kind === 'album'
      ? (source.providerAlbumId || album.providerAlbumId || album.id || source.albumId || source.album_id || source.spotifyAlbumId || source.albumMid || source.albummid || '')
      : (source.providerArtistId || artist.providerArtistId || artist.id || source.artistId || source.singerId || source.artistMid || source.singerMid || '');
    value = String(value || '');
    if (value.indexOf(providerId + ':') === 0) value = value.slice(providerId.length + 1);
    return { kind: kind, providerId: providerId, id: value,
      capability: kind === 'album' ? 'albumMetadata' : 'artistMetadata',
      method: kind === 'album' ? 'getAlbum' : 'getArtist' };
  }

  function canLoadDetails(type, record) {
    var detail = detailDescriptor(type, record);
    if ((detail.kind !== 'album' && detail.kind !== 'artist') || !detail.id) return false;
    var state = registry.getProviderState(detail.providerId) || {};
    return !!registry.get(detail.providerId)
      && registry.supports(detail.providerId, detail.capability)
      && (!state.requiresAuthentication || state.authenticated === true);
  }

  function providerOperationScope(id) {
    var state = registry.getProviderState(id) || {};
    return [state.authenticated === true, state.authAttemptId || '', state.account && state.account.id || '', providerStateGenerations.get(id) || 0].join('|');
  }

  function detailCancelled(id) {
    return Object.assign(new Error('Provider detail request was superseded'), { code: 'DETAIL_CANCELLED', providerId: id });
  }

  async function loadDetails(type, record, options) {
    var detail = detailDescriptor(type, record);
    if (detail.kind !== 'album' && detail.kind !== 'artist') throw new TypeError('Unknown provider detail type: ' + detail.kind);
    var provider = registry.get(detail.providerId);
    if (!provider || !registry.supports(detail.providerId, detail.capability)) throw models.capabilityError(detail.providerId, detail.capability);
    var state = registry.getProviderState(detail.providerId) || {};
    if (state.requiresAuthentication && !state.authenticated) {
      throw Object.assign(new Error('Authentication required'), { code: 'AUTHENTICATION_REQUIRED', providerId: detail.providerId });
    }
    if (!detail.id) throw Object.assign(new Error('Stable provider detail identity is required'), { code: 'DETAIL_ID_REQUIRED', providerId: detail.providerId });
    options = options || {};
    if (options.signal && options.signal.aborted) throw detailCancelled(detail.providerId);
    var owner = providerOperationScope(detail.providerId);
    var input = detail.kind === 'album'
      ? models.normalizeAlbum(detail.providerId, { id: detail.id, name: record && record.album || '' })
      : models.normalizeArtist(detail.providerId, { id: detail.id, name: record && record.artist || '' });
    var raw = await provider[detail.method](input, options);
    if ((options.signal && options.signal.aborted) || providerOperationScope(detail.providerId) !== owner) throw detailCancelled(detail.providerId);
    raw = raw && typeof raw === 'object' ? raw : {};
    var entitySource = Object.assign({ id: detail.id,
      name: detail.kind === 'album' ? record && record.album || '' : record && record.artist || '' },
      detail.kind === 'album' ? raw.album || raw : raw.artist || raw);
    var entity = detail.kind === 'album'
      ? models.normalizeAlbum(detail.providerId, entitySource)
      : models.normalizeArtist(detail.providerId, entitySource);
    var songs = (raw.songs || raw.tracks || raw.items || []).map(function (song) { return models.normalizeTrack(detail.providerId, song); });
    return Object.freeze({ kind: detail.kind, providerId: detail.providerId,
      album: detail.kind === 'album' ? entity : null, artist: detail.kind === 'artist' ? entity : null,
      songs: Object.freeze(songs), readOnly: true });
  }

  function loadLyrics(track) {
    var providerId = providerIdFor(track);
    var provider = registry.get(providerId);
    if (!provider || !registry.supports(providerId, 'lyrics')) return Promise.reject(models.capabilityError(providerId, 'lyrics'));
    return Promise.resolve(provider.getLyrics(track)).then(function (result) {
      return typeof result === 'string' ? { lyric: result } : result;
    });
  }

  function loadProviderTracks(providerId, capability, method, argument) {
    var id = String(providerId || '');
    var provider = registry.get(id);
    if (!provider || !registry.supports(id, capability)) return Promise.reject(models.capabilityError(id, capability));
    return Promise.resolve(provider[method](argument)).then(function (result) {
      var items = Array.isArray(result) ? result : (result && Array.isArray(result.items) ? result.items : []);
      return items.map(function (track) { return normalizedTrack(Object.assign({}, track, { providerId: id })); });
    });
  }

  global.MineRadioProviderIntegration = Object.freeze({
    addToQueue: addToQueue,
    openPlaylist: openPlaylist,
    loadPlaylistPage: loadPlaylistPage,
    canLoadDetails: canLoadDetails,
    loadDetails: loadDetails,
    queueIdentity: queueIdentity,
    createQueueSnapshot: createQueueSnapshot,
    hydrateQueueSnapshot: hydrateQueueSnapshot,
    playTrack: playTrack,
    resolveForPlayback: resolveForPlayback,
    prepareQueueTrack: prepareQueueTrack,
    stagePlayback: stagePlayback,
    releaseUnusedMediaSource: releaseUnusedMediaSource,
    invalidatePlaybackRequests: invalidatePlaybackRequests,
    loadLyrics: loadLyrics,
    loadRecommendations: function (providerId, options) {
      return loadProviderTracks(providerId, 'recommendations', 'getRecommendations', options || {});
    },
    loadRelatedTracks: function (track, options) {
      var providerId = providerIdFor(track);
      return loadProviderTracks(providerId, 'relatedTracks', 'getRelatedTracks', { track: track, options: options || {} });
    },
    search: function (query, options) {
      return searchController ? searchController.search(query, options) : Promise.reject(new Error('Provider search is unavailable'));
    },
    loadLibrary: function (providerId, options) {
      return libraryController ? libraryController.load(providerId, options) : Promise.reject(new Error('Provider library is unavailable'));
    },
    clearProviderView: function (providerId) {
      if (libraryController) libraryController.clearProvider(providerId);
    },
  });
})(window);
