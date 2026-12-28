(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.MineRadioCaptionCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function cleanText(value) {
    return String(value == null ? '' : value)
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 500);
  }

  function finiteNumber(value, fallback) {
    var number = Number(value);
    return isFinite(number) ? number : fallback;
  }

  function normalizeSegments(raw, durationSeconds) {
    var duration = Math.max(0, finiteNumber(durationSeconds, 0));
    var candidates = [];

    (Array.isArray(raw) ? raw : []).forEach(function (item) {
      if (!item) return;
      var timestamps = item.timestamp || item.timestamps || [];
      var startValue = timestamps[0] != null ? timestamps[0] : item.start;
      var endValue = timestamps[1] != null ? timestamps[1] : item.end;
      var start = Math.max(0, finiteNumber(startValue, 0));
      var end = Math.max(start + 0.1, finiteNumber(endValue, start + 2));
      var text = cleanText(item.text);

      if (!text || (duration && start > duration)) return;
      if (duration) end = Math.min(end, duration);
      if (end <= start) end = start + 0.1;
      candidates.push({ start: start, end: end, text: text });
    });

    candidates.sort(function (left, right) {
      return left.start - right.start || left.end - right.end;
    });

    return candidates.reduce(function (output, segment) {
      var previous = output[output.length - 1];
      if (
        previous &&
        previous.text.toLocaleLowerCase() === segment.text.toLocaleLowerCase() &&
        segment.start - previous.start < 2
      ) {
        return output;
      }
      output.push(segment);
      return output;
    }, []);
  }

  function mergeSegments(existing, incoming) {
    var all = [].concat(existing || [], incoming || []);
    var duration = all.reduce(function (maximum, segment) {
      return Math.max(maximum, finiteNumber(segment && segment.end, 0));
    }, 0);
    return normalizeSegments(all, duration);
  }

  function pad(value, width) {
    return String(value).padStart(width, '0');
  }

  function segmentsToLrc(segments) {
    return (Array.isArray(segments) ? segments : []).map(function (segment) {
      var milliseconds = Math.max(0, Math.round(finiteNumber(segment && segment.start, 0) * 1000));
      var minutes = Math.floor(milliseconds / 60000);
      var seconds = Math.floor((milliseconds % 60000) / 1000);
      return '[' + pad(minutes, 2) + ':' + pad(seconds, 2) + '.' + pad(milliseconds % 1000, 3) + ']' + cleanText(segment && segment.text);
    }).filter(function (line) {
      return !/\]$/.test(line);
    }).join('\n');
  }

  function captionFingerprint(track) {
    var identity = track && (track.relativePath || track.name) || '';
    return [identity, finiteNumber(track && track.size, 0), finiteNumber(track && track.lastModified, 0)].join('|');
  }

  function isCompatibleRecord(record, track, modelVersion) {
    return !!record &&
      record.schemaVersion === 1 &&
      record.modelVersion === modelVersion &&
      record.fingerprint === captionFingerprint(track);
  }

  return {
    normalizeSegments: normalizeSegments,
    mergeSegments: mergeSegments,
    segmentsToLrc: segmentsToLrc,
    captionFingerprint: captionFingerprint,
    isCompatibleRecord: isCompatibleRecord,
  };
});
