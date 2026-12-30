(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./lyrics-resolver.js'), require('./lyrics-aligner.js'), require('./lyrics-match.js'), require('./lrclib-client.js'), require('./text-decode.js'));
  } else if (root) {
    var api = factory(root.MineRadioLyricsResolverModule, root.MineRadioLyricsAligner, root.MineRadioLyricsMatch, root.MineRadioLrclib, root.MineRadioTextDecode);
    root.MineRadioLyricsRuntimeModule = api;
    if (root.desktopWindow && root.MineRadioMusicProviders) {
      root.MineRadioLyricsRuntime = api.create({ local: root.desktopWindow, registry: root.MineRadioMusicProviders,
        // Apple's Chinese names for a song it lists in English, asked for only when the names it gave find nothing.
        appleNames: function (track) { var apple = root.DailyMusicAppleMusic; return apple && apple.localizedNames ? apple.localizedNames(track) : []; } });
    }
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (defaultResolverModule, defaultAligner, defaultMatch, defaultLrclib, defaultDecode) {
  'use strict';

  var TIMED_TAG = /\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/;

  function create(options) {
    options = options || {};
    var local = options.local || {};
    var registry = options.registry;
    var resolverModule = options.resolverModule || defaultResolverModule;
    var aligner = options.aligner || defaultAligner;
    var match = options.match || defaultMatch;
    if (!registry || !resolverModule || !aligner || !match) throw new Error('LYRICS_RUNTIME_DEPENDENCY_REQUIRED');
    var generations = new Map();
    if (typeof registry.subscribe === 'function') registry.subscribe(function (event) {
      if (event && event.type === 'state' && event.providerId) generations.set(event.providerId, (generations.get(event.providerId) || 0) + 1);
    });

    function providerState(id) {
      var owner = registry.get(id);
      return typeof registry.getProviderState === 'function' ? registry.getProviderState(id) || {}
        : owner && typeof owner.getState === 'function' ? owner.getState() || {} : {};
    }

    function authorized(id) {
      var state = providerState(id);
      return !!registry.get(id) && registry.supports(id, 'lyrics')
        && (!state.requiresAuthentication || state.authenticated === true);
    }

    function ownerScope(id) {
      var state = providerState(id);
      return [state.authenticated === true, state.authAttemptId || '', state.account && state.account.id || '', generations.get(id) || 0].join('|');
    }

    function providerId(track) {
      return String(track && (track.providerId || track.provider || track.source) || (track && track.localFileId ? 'local' : ''));
    }

    function cacheKey(track) {
      if (track && track.localFileId) return String(track.localFileId).replace(/^local:/, '');
      return [providerId(track), String(track && (track.providerTrackId || track.id) || '')].join(':');
    }

    function resultFromLyric(raw, source, provider) {
      raw = raw && typeof raw === 'object' ? raw : { lyric: raw };
      var lyric = String(raw.lyric || raw.text || raw.lrc || '');
      if (!lyric) return null;
      return {
        source: source,
        providerId: provider,
        kind: TIMED_TAG.test(lyric) ? 'timed' : 'plain',
        lyric: lyric,
        confidence: Number(raw.confidence == null ? 1 : raw.confidence),
        cachePolicy: raw.cachePolicy || 'local-only',
        createdAt: Number(raw.createdAt) || Date.now(),
        modelVersion: String(raw.modelVersion || '')
      };
    }

    // Real words without times: shown straight away, spread across the song, until something times them better.
    function showEarly(track, context, plain, source) {
      var early = lrclibModule && lrclibModule.spreadPlain ? lrclibModule.spreadPlain(plain, track && track.duration) : '';
      if (!early || !context || context.wordsShown || typeof context.onCaptionProgress !== 'function') return;
      context.wordsShown = true;
      context.onCaptionProgress({ lyric: early, lyricSource: 'estimated:' + source, status: 'generating', localFileId: track.localFileId, generation: context.generation });
    }
    // Some files carry an advert or a link where the lyrics should be.
    function onlyAnAdvert(text) {
      var lines = text.split(/\r?\n/).filter(function (line) { return line.trim(); });
      return !TIMED_TAG.test(text) && lines.length <= 3 && /https?:|www\.|\.(?:com|net|org|cn)\b/i.test(text);
    }

    var localSourceProvider = {
      id: 'local-source',
      priority: 10,
      canResolve: function (track) {
        var isLocal = providerId(track) === 'local';
        var userSource = track && (track.lyricSource === 'sidecar' || track.lyricSource === 'embedded');
        return ((isLocal || userSource) && !!String(track && track.lyric || ''))
          || !!(isLocal && track && track.localFileId && typeof local.readLocalMusicLyric === 'function');
      },
      resolve: async function (track, context) {
        // Words spread by guesswork the last time it played: try for a better match again.
        var guessed = /^estimated:/.test(String(track && track.lyricSource || ''));
        var lyric = guessed ? '' : String(track && track.lyric || '');
        var source = String(track && track.lyricSource || 'embedded');
        if (!lyric && typeof local.readLocalMusicLyric === 'function') {
          var stored = await local.readLocalMusicLyric(track.localFileId);
          if (stored && stored.ok === true) {
            lyric = String(stored.lyric || '');
            source = String(stored.lyricSource || source);
          }
        }
        if (source !== 'sidecar' && source !== 'embedded') source = 'embedded';
        if (onlyAnAdvert(lyric)) return null;
        var result = resultFromLyric(lyric, source, 'local');
        if (result && result.kind === 'plain') showEarly(track, context, result.lyric, source);
        return result;
      }
    };

    var cacheProvider = {
      id: 'verified-cache',
      priority: 30,
      // Remote responses are session-scoped and are freshly authorized per request.
      // Persisted lyrics belong only to the Local-file resolver and never to sync.
      canResolve: function (track) { return providerId(track) === 'local' && typeof local.readLyricCache === 'function'; },
      resolve: async function (track) {
        var envelope = await local.readLyricCache(cacheKey(track));
        var payload = envelope && (envelope.payload || envelope.data);
        if (!envelope || envelope.ok !== true || !payload || payload.schemaVersion !== 1) return null;
        if (track && track.fingerprint && payload.fingerprint !== track.fingerprint) return null;
        // Captions made from the audio are a stand-in: look for the real lyrics first when allowed.
        // If there are none, the saved captions are used again without being remade.
        if (/caption/i.test(String(payload.source || '')) && await lrclibEnabled()) return null;
        var result = resultFromLyric(payload, 'verified-cache', String(payload.providerId || 'cache'));
        if (!result || result.kind !== 'timed') return null;
        return Object.assign(result, { confidence: Number(payload.confidence) || 1, createdAt: Number(payload.createdAt) || Date.now() });
      }
    };

    var onlineProvider = {
      id: 'authorized-online',
      priority: 40,
      canResolve: function (track, context) {
        if (context && context.allowOnline === false) return false;
        var id = providerId(track);
        if (id === 'qishui') return false;
        if (id && id !== 'local') return authorized(id);
        var netease = registry.get('netease');
        var state = netease && typeof netease.getState === 'function' ? netease.getState() : {};
        return !!netease && state.authenticated === true && registry.supports('netease', 'search') && registry.supports('netease', 'lyrics');
      },
      resolve: async function (track) {
        var id = providerId(track);
        if (id && id !== 'local') {
          var owner = registry.get(id);
          if (!owner || id === 'qishui' || !authorized(id)) return null;
          var scope = ownerScope(id);
          var raw = await owner.getLyrics(track);
          if (!authorized(id) || ownerScope(id) !== scope) return null;
          return resultFromLyric(raw, id + '-official', id);
        }
        var netease = registry.get('netease');
        var neteaseScope = ownerScope('netease');
        var query = [track && (track.name || track.title), track && track.artist].filter(Boolean).join(' ').trim();
        if (!query) return null;
        var page = await netease.search(query, { type: 'song', limit: 8, offset: 0 });
        if (!authorized('netease') || ownerScope('netease') !== neteaseScope) return null;
        var candidates = page && (page.items || page.tracks || page.songs) || [];
        var selected = match.pickBestCandidate(track, candidates);
        if (!selected) return null;
        var neteaseLyric = await netease.getLyrics(selected.candidate);
        if (!authorized('netease') || ownerScope('netease') !== neteaseScope) return null;
        return resultFromLyric(neteaseLyric, 'netease-official', 'netease');
      }
    };

    // LRCLIB lookup, once the person has agreed to online lyrics.
    var lrclibModule = options.lrclib || defaultLrclib;
    var lrclibClient = options.lrclibClient || (lrclibModule && typeof lrclibModule.create === 'function' ? lrclibModule.create() : null);
    var lrclibEnabled = options.lrclibEnabled || (lrclibModule && lrclibModule.isEnabled) || function () { return false; };
    var decoder = options.textDecode || defaultDecode;
    function readable(text) { return decoder ? decoder.repair(text) : String(text || ''); }
    function isApple(track) { return !!(track && (track.type === 'apple-music' || track.appleMusicId)); }
    var LOCAL_ARTIST_PLACEHOLDER = /^(?:本地文件|本地音乐|local file|local music)$/i;
    var lrclibProvider = {
      id: 'lrclib-online',
      priority: 45,
      canResolve: async function (track, context) {
        if (!lrclibClient || (context && context.allowOnline === false)) return false;
        if (providerId(track) === 'qishui') return false;
        if (!String(track && (track.title || track.name) || '').trim()) return false;
        return !!(await lrclibEnabled());
      },
      resolve: async function (track, context) {
        var artist = String(track && track.artist || '').trim();
        if (LOCAL_ARTIST_PLACEHOLDER.test(artist)) artist = '';
        var answer = await lrclibClient.lookup({
          title: readable(track.title || track.name),
          artist: readable(artist),
          album: readable(track.album || ''),
          duration: Number(track.duration) || 0
        }, isApple(track) ? { alternateNames: function () { return options.appleNames ? options.appleNames(track) : []; } } : undefined);
        if (!answer) return null;
        // Listed as an instrumental: listening for a voice would only make words up.
        if (answer.instrumental && !answer.synced && !answer.plain && context) context.allowCaptions = false;
        if (answer.synced) return resultFromLyric({ lyric: answer.synced, confidence: 0.9 }, 'lrclib', 'lrclib');
        if (answer.plain) {
          showEarly(track, context, answer.plain, 'lrclib');
          return resultFromLyric({ lyric: answer.plain, confidence: 0.7 }, 'lrclib', 'lrclib');
        }
        return null;
      }
    };

    var captionProvider = {
      id: 'on-device-caption',
      priority: 60,
      canResolve: function (track, context) {
        return context.allowCaptions !== false && !!(track && track.localFileId) && typeof local.requestLocalMusicCaptions === 'function';
      },
      resolve: async function (track, context) {
        var unsubscribe = null;
        if (!context.wordsShown && typeof context.onCaptionProgress === 'function' && typeof local.onLocalMusicCaptionProgress === 'function') {
          unsubscribe = local.onLocalMusicCaptionProgress(context.onCaptionProgress);
        }
        try {
          var result = await local.requestLocalMusicCaptions(track.localFileId, { generation: context.generation });
          if (!result || !result.lyric) return null;
          return {
            source: 'on-device-caption',
            providerId: 'local',
            kind: 'caption',
            lyric: String(result.lyric),
            segments: Array.isArray(result.segments) ? result.segments : [],
            confidence: Number(result.confidence == null ? 0.8 : result.confidence),
            cachePolicy: 'local-only',
            modelVersion: String(result.modelVersion || ''),
            createdAt: Number(result.createdAt) || Date.now()
          };
        } finally {
          if (typeof unsubscribe === 'function') unsubscribe();
        }
      }
    };

    var resolver = resolverModule.create({ providers: [localSourceProvider, cacheProvider, onlineProvider, lrclibProvider, captionProvider], aligner: aligner });
    // Daily Music can't hear Apple Music, so its songs are only looked up by name, and only with online lyrics on.
    var appleResolver = resolverModule.create({ providers: [lrclibProvider], aligner: aligner });

    // Words with no timing (and no captions to line them up with) are spread across the song so they
    // still scroll. Not cached, so a better match can replace them.
    function spreadUntimed(result, track) {
      if (!result || result.kind !== 'plain' || ['lrclib', 'local'].indexOf(result.providerId) < 0 || !lrclibModule || typeof lrclibModule.spreadPlain !== 'function') return result;
      var spread = lrclibModule.spreadPlain(result.lyric, track && track.duration);
      return spread ? Object.assign({}, result, { kind: 'timed', source: 'estimated:' + result.source, lyric: spread, confidence: 0.5, cachePolicy: 'none' }) : result;
    }

    async function resolve(track, context) {
      if (isApple(track)) {
        if (track.appleStation) return { kind: 'fallback' }; // Radio has no song position to follow.
        return spreadUntimed(await appleResolver.resolve(track, Object.assign({}, context)), track);
      }
      var onlineId = providerId(track) === 'local' ? 'netease' : providerId(track);
      var requestScope = ownerScope(onlineId);
      var result = await resolver.resolve(track, context || {});
      if (result && result.providerId === onlineId && ownerScope(onlineId) !== requestScope) {
        return resolver.resolve(track, Object.assign({}, context || {}, { allowOnline: false }));
      }
      result = spreadUntimed(result, track);
      if (
        providerId(track) === 'local'
        &&
        result && result.kind === 'timed' && result.cachePolicy !== 'none'
        && ['sidecar', 'embedded', 'verified-cache'].indexOf(result.source) < 0
        && typeof local.writeLyricCache === 'function'
      ) {
        var payload = Object.assign({}, result, { schemaVersion: 1, fingerprint: String(track && track.fingerprint || '') });
        try { await local.writeLyricCache(cacheKey(track), payload); } catch (_) {}
      }
      return result;
    }

    return Object.freeze({
      resolveLocalTrack: function (track, context) { return resolve(track, Object.assign({ allowCaptions: true }, context || {})); },
      resolveRemoteTrack: function (track, context) { return resolve(track, Object.assign({ allowCaptions: false }, context || {})); },
      getProviderIds: function () { return resolver.providers.map(function (item) { return item.id; }); }
    });
  }

  return Object.freeze({ create: create });
});
