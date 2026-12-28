(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./lyrics-match.js'));
  else if (root) root.MineRadioLyricsAligner = factory(root.MineRadioLyricsMatch);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (match) {
  'use strict';

  if (!match) throw new Error('LYRICS_MATCH_REQUIRED');
  var ACCEPT_THRESHOLD = 0.68;
  var TIMED_TAG = /\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/;

  function formatTimestamp(seconds) {
    var milliseconds = Math.max(0, Math.round((Number(seconds) || 0) * 1000));
    var minutes = Math.floor(milliseconds / 60000);
    var remainder = milliseconds % 60000;
    return '[' + String(minutes).padStart(2, '0') + ':' + String(Math.floor(remainder / 1000)).padStart(2, '0') + '.' + String(remainder % 1000).padStart(3, '0') + ']';
  }

  function plainLines(text) {
    return String(text == null ? '' : text).split(/\r?\n/).filter(function (line) {
      var trimmed = line.trim();
      return !!trimmed && !/^\[(?:ar|ti|al|by|offset):/i.test(trimmed);
    });
  }

  function normalizeSegments(raw) {
    return (Array.isArray(raw) ? raw : []).map(function (segment) {
      return {
        start: Math.max(0, Number(segment && segment.start != null ? segment.start : segment && segment.timestamp && segment.timestamp[0]) || 0),
        end: Math.max(0, Number(segment && segment.end != null ? segment.end : segment && segment.timestamp && segment.timestamp[1]) || 0),
        text: String(segment && segment.text || '')
      };
    }).filter(function (segment) { return !!match.normalizeText(segment.text); }).sort(function (a, b) { return a.start - b.start; });
  }

  function maxUnmatchedSpan(lineCount, matches) {
    var indexes = new Set(matches.map(function (item) { return item.lineIndex; }));
    var longest = 0;
    var current = 0;
    for (var index = 0; index < lineCount; index += 1) {
      if (indexes.has(index)) current = 0;
      else { current += 1; longest = Math.max(longest, current); }
    }
    return longest;
  }

  function alignPlainLyrics(text, rawSegments) {
    var original = String(text == null ? '' : text);
    if (TIMED_TAG.test(original)) return { accepted: false, reason: 'already-timed', lyric: original, lines: [], confidence: 0 };
    var lines = plainLines(original);
    var segments = normalizeSegments(rawSegments);
    if (!lines.length || !segments.length) return { accepted: false, reason: 'insufficient-evidence', lyric: original, lines: [], confidence: 0 };

    var rows = lines.length + 1;
    var columns = segments.length + 1;
    var dp = Array.from({ length: rows }, function () { return Array(columns).fill(-Infinity); });
    var trace = Array.from({ length: rows }, function () { return Array(columns).fill(null); });
    dp[0][0] = 0;
    for (var i = 0; i <= lines.length; i += 1) {
      for (var j = 0; j <= segments.length; j += 1) {
        var current = dp[i][j];
        if (!Number.isFinite(current)) continue;
        if (i < lines.length && current - 0.55 > dp[i + 1][j]) {
          dp[i + 1][j] = current - 0.55;
          trace[i + 1][j] = { i: i, j: j, kind: 'skip-line' };
        }
        if (j < segments.length && current - 0.12 > dp[i][j + 1]) {
          dp[i][j + 1] = current - 0.12;
          trace[i][j + 1] = { i: i, j: j, kind: 'skip-segment' };
        }
        if (i < lines.length && j < segments.length) {
          var similarity = match.similarity(lines[i], segments[j].text);
          var value = current + similarity * 1.2 - 0.2;
          if (value > dp[i + 1][j + 1]) {
            dp[i + 1][j + 1] = value;
            trace[i + 1][j + 1] = { i: i, j: j, kind: 'match', similarity: similarity };
          }
        }
      }
    }

    var matches = [];
    var row = lines.length;
    var column = segments.length;
    while (row > 0 || column > 0) {
      var step = trace[row][column];
      if (!step) break;
      if (step.kind === 'match' && step.similarity >= 0.5) {
        matches.push({ lineIndex: step.i, segmentIndex: step.j, similarity: step.similarity });
      }
      row = step.i;
      column = step.j;
    }
    matches.reverse();
    var requiredMatches = Math.min(lines.length, Math.max(1, Math.ceil(lines.length * 0.6)));
    var average = matches.length ? matches.reduce(function (sum, item) { return sum + item.similarity; }, 0) / matches.length : 0;
    var coverage = matches.length / lines.length;
    var confidence = average * (0.55 + coverage * 0.45);
    var unmatchedSpan = maxUnmatchedSpan(lines.length, matches);
    var allowedSpan = Math.max(1, Math.floor(lines.length * 0.35));
    var monotonic = matches.every(function (item, index) {
      return index === 0 || segments[item.segmentIndex].start >= segments[matches[index - 1].segmentIndex].start;
    });
    var accepted = matches.length >= requiredMatches && confidence >= ACCEPT_THRESHOLD && unmatchedSpan <= allowedSpan && monotonic;
    if (!accepted) {
      return { accepted: false, reason: 'low-confidence', lyric: original, lines: [], confidence: confidence, matchCount: matches.length };
    }
    var output = matches.map(function (item) {
      return { start: segments[item.segmentIndex].start, end: segments[item.segmentIndex].end, text: lines[item.lineIndex] };
    });
    return {
      accepted: true,
      reason: '',
      lyric: output.map(function (line) { return formatTimestamp(line.start) + line.text; }).join('\n'),
      lines: output,
      confidence: confidence,
      matchCount: matches.length
    };
  }

  return Object.freeze({ ACCEPT_THRESHOLD: ACCEPT_THRESHOLD, alignPlainLyrics: alignPlainLyrics, formatTimestamp: formatTimestamp });
});
