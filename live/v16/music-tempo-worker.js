'use strict';

// Finds a song's tempo off the main thread. Uses only the bundled library.
importScripts('../app/vendor/music-tempo.min.js');

self.onmessage = function (event) {
  var data = event.data || {};
  try {
    var MusicTempoClass = self.MusicTempo || (typeof MusicTempo !== 'undefined' ? MusicTempo : null);
    if (!MusicTempoClass) throw new Error('MusicTempo unavailable');
    var result = new MusicTempoClass(new Float32Array(data.mono), {
      bufferSize: 2048,
      hopSize: Math.max(128, Math.round(data.sampleRate * 0.010)),
      timeStep: 0.010,
      minBeatInterval: 0.36,
      maxBeatInterval: 0.95,
      expiryTime: 8
    });
    self.postMessage({ ok: true, tempo: result.tempo || 0, beats: result.beats || [] });
  } catch (error) {
    self.postMessage({ ok: false, error: (error && error.message) || String(error) });
  }
};
