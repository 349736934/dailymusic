(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.MineRadioLyricsMatch = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var ACCEPT_THRESHOLD = 0.78;

  function normalizeText(value) {
    return String(value == null ? '' : value)
      .normalize('NFKC')
      .toLocaleLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[\p{P}\p{S}_]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function bigrams(value) {
    var compact = normalizeText(value).replace(/\s+/g, '');
    if (compact.length < 2) return compact ? [compact] : [];
    var output = [];
    for (var index = 0; index < compact.length - 1; index += 1) output.push(compact.slice(index, index + 2));
    return output;
  }

  function dice(left, right) {
    var a = bigrams(left);
    var b = bigrams(right);
    if (!a.length || !b.length) return 0;
    var counts = new Map();
    a.forEach(function (item) { counts.set(item, (counts.get(item) || 0) + 1); });
    var overlap = 0;
    b.forEach(function (item) {
      var count = counts.get(item) || 0;
      if (count > 0) { overlap += 1; counts.set(item, count - 1); }
    });
    return (2 * overlap) / (a.length + b.length);
  }

  function tokenScore(left, right) {
    var a = new Set(normalizeText(left).split(' ').filter(Boolean));
    var b = new Set(normalizeText(right).split(' ').filter(Boolean));
    if (!a.size || !b.size) return 0;
    var overlap = 0;
    a.forEach(function (item) { if (b.has(item)) overlap += 1; });
    return overlap / (a.size + b.size - overlap);
  }

  function similarity(left, right) {
    var a = normalizeText(left);
    var b = normalizeText(right);
    if (!a || !b) return 0;
    if (a === b) return 1;
    if (a.replace(/\s/g, '') === b.replace(/\s/g, '')) return 0.98;
    return Math.max(dice(a, b), tokenScore(a, b));
  }

  function normalizeIsrc(value) {
    return String(value || '').toLocaleUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20);
  }

  function scoreCandidate(track, candidate) {
    track = track || {};
    candidate = candidate || {};
    var trackIsrc = normalizeIsrc(track.isrc || track.ISRC);
    var candidateIsrc = normalizeIsrc(candidate.isrc || candidate.ISRC);
    if (trackIsrc && candidateIsrc && trackIsrc !== candidateIsrc) {
      return { accepted: false, score: 0, reason: 'isrc-conflict' };
    }
    var sourceDuration = Number(track.duration) || 0;
    var candidateDuration = Number(candidate.duration) || 0;
    var durationDelta = sourceDuration && candidateDuration ? Math.abs(sourceDuration - candidateDuration) : 0;
    var durationTolerance = Math.max(12, sourceDuration * 0.08);
    if (durationDelta > durationTolerance) {
      return { accepted: false, score: 0, reason: 'duration-mismatch', durationDelta: durationDelta };
    }
    var title = similarity(track.name || track.title, candidate.name || candidate.title);
    var artist = similarity(track.artist || track.singer || track.artists, candidate.artist || candidate.singer || candidate.artists);
    var album = similarity(track.album, candidate.album);
    var duration = sourceDuration && candidateDuration ? Math.max(0, 1 - durationDelta / durationTolerance) : 0.75;
    var exactIsrc = !!trackIsrc && trackIsrc === candidateIsrc;
    var score = title * 0.46 + artist * 0.34 + album * 0.08 + duration * 0.12;
    if (exactIsrc) score = Math.max(score, 0.94);
    score = Math.max(0, Math.min(1, score));
    var requiredMetadata = title >= 0.82 && artist >= 0.76;
    var accepted = (exactIsrc && title >= 0.55) || (requiredMetadata && score >= ACCEPT_THRESHOLD);
    return {
      accepted: accepted,
      score: score,
      reason: accepted ? '' : 'insufficient-confidence',
      titleScore: title,
      artistScore: artist,
      albumScore: album,
      durationScore: duration,
      exactIsrc: exactIsrc
    };
  }

  function pickBestCandidate(track, candidates) {
    var best = null;
    (Array.isArray(candidates) ? candidates : []).forEach(function (candidate) {
      var assessment = scoreCandidate(track, candidate);
      if (!assessment.accepted) return;
      if (!best || assessment.score > best.score) best = Object.assign({ candidate: candidate }, assessment);
    });
    return best;
  }

  return Object.freeze({
    ACCEPT_THRESHOLD: ACCEPT_THRESHOLD,
    normalizeText: normalizeText,
    similarity: similarity,
    scoreCandidate: scoreCandidate,
    pickBestCandidate: pickBestCandidate
  });
});
