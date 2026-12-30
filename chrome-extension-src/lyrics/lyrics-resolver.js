(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./lyrics-provider.js'), require('./lyrics-aligner.js'));
  else if (root) root.MineRadioLyricsResolverModule = factory(root.MineRadioLyricsProvider, root.MineRadioLyricsAligner);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (providerModule, defaultAligner) {
  'use strict';

  if (!providerModule || !defaultAligner) throw new Error('LYRICS_RESOLVER_DEPENDENCY_REQUIRED');
  var TIMED_TAG = /\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/;

  function create(options) {
    options = options || {};
    var aligner = options.aligner || defaultAligner;
    var now = typeof options.now === 'function' ? options.now : Date.now;
    var providers = (options.providers || []).map(providerModule.normalize).sort(function (a, b) { return a.priority - b.priority || a.id.localeCompare(b.id); });

    function normalizeResult(raw, provider, track) {
      if (!raw || typeof raw !== 'object') return null;
      var lyric = String(raw.lyric || raw.text || '');
      if (!lyric) return null;
      var kind = raw.kind || (TIMED_TAG.test(lyric) ? 'timed' : 'plain');
      if (kind === 'timed' && !TIMED_TAG.test(lyric)) kind = 'plain';
      return {
        schemaVersion: 1,
        source: String(raw.source || provider.id),
        providerId: String(raw.providerId || provider.id),
        kind: String(kind),
        lyric: lyric,
        segments: Array.isArray(raw.segments) ? raw.segments.slice() : [],
        confidence: Math.max(0, Math.min(1, Number(raw.confidence == null ? 1 : raw.confidence) || 0)),
        fingerprint: String(raw.fingerprint || track && track.fingerprint || ''),
        createdAt: Math.max(0, Number(raw.createdAt) || now()),
        cachePolicy: String(raw.cachePolicy || 'local-only'),
        modelVersion: String(raw.modelVersion || '')
      };
    }

    async function resolve(track, context) {
      context = context || {};
      var plain = null;
      for (var index = 0; index < providers.length; index += 1) {
        var provider = providers[index];
        var eligible = false;
        try { eligible = await provider.canResolve(track, context); } catch (_) { eligible = false; }
        if (!eligible) continue;
        var result;
        try { result = normalizeResult(await provider.resolve(track, context), provider, track); } catch (_) { result = null; }
        if (!result) continue;
        if (result.kind === 'timed' && result.confidence >= 0.5) return result;
        if (result.kind === 'plain' && (!plain || result.confidence > plain.confidence)) plain = result;
        if (result.kind === 'caption') {
          if (plain && result.segments.length) {
            var aligned = aligner.alignPlainLyrics(plain.lyric, result.segments);
            if (aligned.accepted) {
              return Object.assign({}, plain, {
                source: 'aligned:' + plain.source,
                providerId: plain.providerId,
                kind: 'timed',
                lyric: aligned.lyric,
                segments: aligned.lines,
                confidence: aligned.confidence,
                createdAt: now(),
                cachePolicy: 'local-only',
                modelVersion: result.modelVersion
              });
            }
          }
          if (TIMED_TAG.test(result.lyric)) return Object.assign({}, result, { kind: 'timed' });
        }
      }
      if (plain) return plain;
      var fallback = String(track && (track.name || track.title) || '');
      return {
        schemaVersion: 1,
        source: 'title-fallback',
        providerId: 'fallback',
        kind: 'fallback',
        lyric: fallback,
        segments: [],
        confidence: 0,
        fingerprint: String(track && track.fingerprint || ''),
        createdAt: now(),
        cachePolicy: 'none',
        modelVersion: ''
      };
    }

    return Object.freeze({ resolve: resolve, providers: providers.slice() });
  }

  return Object.freeze({ create: create });
});
