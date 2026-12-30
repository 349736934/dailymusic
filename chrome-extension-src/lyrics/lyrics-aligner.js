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
      return !!trimmed && !/^\[[^\]]*\]$/.test(trimmed); // [ti:…] tags and [Chorus] headings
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

  // Speech recognition cuts its text wherever it likes, so lyrics are matched word by word (or character
  // by character in Chinese and Japanese), not line by line. Times inside a segment are shared out evenly.
  function tokens(text) {
    return match.normalizeText(text).match(/[\u3040-\u30ff\u3400-\u9fff]|[^\s\u3040-\u30ff\u3400-\u9fff]+/g) || [];
  }
  var MAX_CELLS = 9000000;

  function alignPlainLyrics(text, rawSegments) {
    var original = String(text == null ? '' : text);
    if (TIMED_TAG.test(original)) return { accepted: false, reason: 'already-timed', lyric: original, lines: [], confidence: 0 };
    function rejected(reason, confidence, matchCount) {
      return { accepted: false, reason: reason, lyric: original, lines: [], confidence: confidence || 0, matchCount: matchCount || 0 };
    }
    var lines = plainLines(original);
    var segments = normalizeSegments(rawSegments);
    if (!lines.length || !segments.length) return rejected('insufficient-evidence');

    var written = [], heard = [];
    lines.forEach(function (line, lineIndex) { tokens(line).forEach(function (word, place) { written.push({ word: word, line: lineIndex, place: place }); }); });
    segments.forEach(function (segment, segmentIndex) {
      var list = tokens(segment.text), next = segments[segmentIndex + 1];
      var end = segment.end > segment.start ? segment.end : next ? next.start : segment.start + list.length * 0.35;
      list.forEach(function (word, place) { heard.push({ word: word, t: segment.start + (end - segment.start) * place / list.length, step: (end - segment.start) / list.length }); });
    });
    var rows = written.length, columns = heard.length;
    if (!rows || !columns || rows * columns > MAX_CELLS) return rejected('insufficient-evidence');

    // Longest common run of words, in order. Words after a match score a little more than strays.
    var width = columns + 1, best = new Float32Array((rows + 1) * width);
    for (var i = rows - 1; i >= 0; i -= 1) {
      for (var j = columns - 1; j >= 0; j -= 1) {
        var skip = Math.max(best[(i + 1) * width + j], best[i * width + j + 1]);
        if (written[i].word === heard[j].word) {
          var together = i + 1 < rows && j + 1 < columns && written[i + 1].word === heard[j + 1].word ? 0.2 : 0;
          skip = Math.max(skip, best[(i + 1) * width + j + 1] + 1 + together);
        }
        best[i * width + j] = skip;
      }
    }
    var perLine = lines.map(function () { return { count: 0, matched: 0, first: null, end: 0 }; });
    written.forEach(function (item) { perLine[item.line].count += 1; });
    var matched = 0;
    for (var a = 0, b = 0; a < rows && b < columns;) {
      var here = best[a * width + b];
      var joined = a + 1 < rows && b + 1 < columns && written[a + 1].word === heard[b + 1].word ? 0.2 : 0;
      if (written[a].word === heard[b].word && Math.abs(here - (best[(a + 1) * width + b + 1] + 1 + joined)) < 0.01) {
        var record = perLine[written[a].line];
        record.matched += 1; matched += 1;
        if (!record.first) record.first = { place: written[a].place, t: heard[b].t, step: heard[b].step };
        record.end = heard[b].t + heard[b].step;
        a += 1; b += 1;
      } else if (best[(a + 1) * width + b] >= best[a * width + b + 1]) a += 1;
      else b += 1;
    }

    // Lines that were clearly heard hold the timing; the words between them are placed in proportion.
    var anchors = [];
    perLine.forEach(function (record, lineIndex) {
      if (!record.first || record.matched < Math.max(1, record.count * 0.4)) return;
      var start = Math.max(0, record.first.t - record.first.place * Math.min(0.6, record.first.step));
      var previous = anchors[anchors.length - 1];
      if (previous && start <= previous.start) return;
      anchors.push({ line: lineIndex, start: start, end: Math.max(start + 0.3, record.end) });
    });
    var coverage = matched / rows, held = anchors.length / lines.length;
    var confidence = Math.min(1, 0.55 * Math.min(1, coverage / 0.8) + 0.45 * Math.min(1, held / 0.8));
    if (coverage < 0.4 || held < 0.4 || confidence < ACCEPT_THRESHOLD) return rejected('low-confidence', confidence, anchors.length);

    var weights = lines.map(function (line) { return tokens(line).length + 1; });
    var starts = new Array(lines.length), ends = new Array(lines.length);
    anchors.forEach(function (anchor) { starts[anchor.line] = anchor.start; ends[anchor.line] = anchor.end; });
    var spoken = anchors.reduce(function (sum, anchor) { return sum + (anchor.end - anchor.start) / weights[anchor.line]; }, 0) / anchors.length;
    var first = anchors[0], back = first.start;
    for (var f = first.line - 1; f >= 0; f -= 1) { back = Math.max(0, back - spoken * weights[f]); starts[f] = back; ends[f] = back + spoken * weights[f]; }
    for (var k = 0; k < anchors.length; k += 1) {
      var from = anchors[k], to = anchors[k + 1], cursor = from.end, until = to ? to.start : Infinity, needed = 0, n;
      var lastLine = to ? to.line : lines.length;
      for (n = from.line + 1; n < lastLine; n += 1) needed += spoken * weights[n];
      if (!needed) continue;
      if (cursor >= until) cursor = from.start + (until - from.start) * weights[from.line] / (weights[from.line] + needed / spoken);
      var scale = Math.min(1, (until - cursor) / needed);
      for (n = from.line + 1; n < lastLine; n += 1) { starts[n] = cursor; cursor += spoken * weights[n] * scale; ends[n] = cursor; }
    }
    // Lines before the first heard one can't all start at zero.
    for (var z = first.line - 1; z >= 0; z -= 1) if (starts[z] === 0) { for (var y = 0; y <= z; y += 1) starts[y] = starts[z + 1] * y / (z + 1); break; }
    var output = lines.map(function (line, index) { return { start: starts[index], end: ends[index], text: line }; });
    return {
      accepted: true,
      reason: '',
      lyric: output.map(function (line) { return formatTimestamp(line.start) + line.text; }).join('\n'),
      lines: output,
      confidence: confidence,
      matchCount: anchors.length
    };
  }

  return Object.freeze({ ACCEPT_THRESHOLD: ACCEPT_THRESHOLD, alignPlainLyrics: alignPlainLyrics, formatTimestamp: formatTimestamp });
});
