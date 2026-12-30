// Live spectrum: turns the analyser's data into eight bands and a kick signal for the visuals and
// the camera, and draws the small spectrum panel in the visual settings.
//
// Original Daily Music code (GPL-3.0-only). Method: every band is measured in decibel-like units
// against its own recent range, so quiet and loud songs move the visuals alike. A kick is a rise in
// the watched low range that stands out from the last second of rises (mean + spread).
var SONIC_AUDIO_BASE_BINS = 512;
var SPECTRUM_BANDS = [
  ['subBass', 28, 60], ['bass', 60, 125], ['lowMid', 125, 280], ['mid', 280, 800],
  ['highMid', 800, 2200], ['presence', 2200, 5000], ['brilliance', 5000, 10000], ['air', 10000, 16500]
];
// Low ranges the automatic mode chooses from, as shares of a bass drum's usual sound.
var SPECTRUM_KICK_RANGES = [
  { name: 'Sub', from: 30, to: 70 }, { name: 'Low', from: 45, to: 100 },
  { name: 'Drum', from: 60, to: 130 }, { name: 'High', from: 90, to: 180 }
];
var SPECTRUM_HISTORY = 48;

function newSpectrumTrack() {
  return { level: 0, last: 0, rises: new Float32Array(SPECTRUM_HISTORY), at: 0, filled: 0, punch: 0 };
}

var sonicAudioMonitorState = {
  raw: new Uint8Array(SONIC_AUDIO_BASE_BINS),
  frame: null,
  panelOpen: false,
  raf: 0,
  lastDrawAt: 0,
  lastOnsetAt: 0,
  sampleRate: 44100,
  bands: SPECTRUM_BANDS.map(function () { return { low: 0.12, high: 0.5, value: 0 }; }),
  tracks: SPECTRUM_KICK_RANGES.map(newSpectrumTrack),
  manual: newSpectrumTrack(),
  chosen: 1,
  chooseIn: 0,
  rest: 0,
  kick: 0,
  pulse: 0,
  clock: 0
};

function spectrumLimit(value, low, high) {
  value = Number(value);
  return !(value > low) ? low : value > high ? high : value;
}
function spectrumApproach(from, to, perSecond, dt) { return to + (from - to) * Math.exp(-perSecond * dt); }

// Loudness of a frequency range, 0..1. Peaks count more than the average, as in hearing.
function spectrumRangeLevel(data, hzPerBin, fromHz, toHz) {
  var first = Math.max(1, Math.floor(fromHz / hzPerBin)), end = Math.min(data.length, Math.max(first + 1, Math.ceil(toHz / hzPerBin)));
  var sum = 0, peak = 0;
  for (var i = first; i < end; i++) { sum += data[i]; if (data[i] > peak) peak = data[i]; }
  return end > first ? (sum / (end - first) * 0.6 + peak * 0.4) / 255 : 0;
}

// Adds one measurement and says how far this rise stands out from the recent ones.
function spectrumRise(track, level, dt) {
  var rise = Math.max(0, level - track.last) * Math.min(2, 0.0167 / Math.max(0.004, dt));
  track.last = level;
  track.level = level;
  var mean = 0, spread = 0, n = Math.max(1, track.filled), i;
  for (i = 0; i < track.filled; i++) mean += track.rises[i];
  mean /= n;
  for (i = 0; i < track.filled; i++) spread += Math.abs(track.rises[i] - mean);
  spread /= n;
  track.rises[track.at] = rise;
  track.at = (track.at + 1) % SPECTRUM_HISTORY;
  track.filled = Math.min(SPECTRUM_HISTORY, track.filled + 1);
  // Clear, separate hits score high; a constant hum or a wash of sound does not.
  track.punch = spectrumApproach(track.punch, rise > mean + spread * 3 ? rise * 12 : 0, 0.8, dt);
  return { rise: rise, mean: mean, spread: spread };
}

function normalizeSonicAudioSettings(sourceFx) {
  var f = sourceFx || (typeof fx !== 'undefined' ? fx : {}) || {};
  function whole(key, fallback, low, high) { return Math.round(spectrumLimit(f[key] == null ? fallback : f[key], low, high)); }
  var start = whole('sonicAudioBandStart', 1, 0, SONIC_AUDIO_BASE_BINS - 2);
  return {
    enabled: f.sonicAudioMonitorEnabled !== false,
    autoTrack: f.sonicAudioAutoTrack !== false,
    sensitivity: whole('sonicAudioSensitivity', 100, 0, 100),
    bandStart: start,
    bandEnd: Math.max(start + 1, whole('sonicAudioBandEnd', 4, 2, SONIC_AUDIO_BASE_BINS)),
    threshold: whole('sonicAudioThreshold', 32, 0, 100),
    pulseStrength: whole('sonicAudioPulseStrength', 62, 0, 100)
  };
}

function sonicAudioNormalizeFx(sourceFx) {
  var f = sourceFx || (typeof fx !== 'undefined' ? fx : null);
  if (!f) return;
  var clean = normalizeSonicAudioSettings(f);
  f.sonicAudioMonitorEnabled = clean.enabled;
  f.sonicAudioAutoTrack = clean.autoTrack;
  f.sonicAudioSensitivity = clean.sensitivity;
  f.sonicAudioBandStart = clean.bandStart;
  f.sonicAudioBandEnd = clean.bandEnd;
  f.sonicAudioThreshold = clean.threshold;
  f.sonicAudioPulseStrength = clean.pulseStrength;
}

function stepSonicAudioMonitor(rawData, dt, opts) {
  opts = opts || {};
  var state = sonicAudioMonitorState, settings = normalizeSonicAudioSettings(opts.fx);
  dt = spectrumLimit(dt || 1 / 60, 0.001, 0.12);
  state.clock += dt;
  state.kick = Math.max(0, state.kick - dt * 3.4);
  state.pulse = Math.max(0, state.pulse - dt * 2.6);
  state.rest = Math.max(0, state.rest - dt);

  var data = settings.enabled && opts.playing !== false && rawData && rawData.length ? rawData : null;
  var bands = {}, onset = false, flux = 0, energy = 0, watched = state.manual, range, compared = null;
  if (data) {
    if (state.raw.length !== data.length) state.raw = new Uint8Array(data.length);
    state.raw.set(data);
    state.sampleRate = Number(opts.sampleRate) || (opts.analyser && opts.analyser.context && opts.analyser.context.sampleRate) || state.sampleRate;
  } else for (var r = 0; r < state.raw.length; r++) state.raw[r] = state.raw[r] * 0.86;
  var hz = state.sampleRate / 2 / Math.max(1, state.raw.length), hzPerSliderStep = state.sampleRate / 2 / SONIC_AUDIO_BASE_BINS;

  SPECTRUM_BANDS.forEach(function (band, index) {
    var memory = state.bands[index], level = data ? spectrumRangeLevel(data, hz, band[1], band[2]) : 0;
    if (data) {
      // The band's quiet and loud ends follow the song: outwards quickly, inwards slowly.
      memory.high = level > memory.high ? spectrumApproach(memory.high, level, 9, dt) : spectrumApproach(memory.high, Math.max(0.24, level), 0.12, dt);
      memory.low = level < memory.low ? spectrumApproach(memory.low, level, 5, dt) : spectrumApproach(memory.low, Math.min(level, memory.high - 0.12), 0.10, dt);
    }
    var share = data ? spectrumLimit((level - memory.low) / Math.max(0.14, memory.high - memory.low), 0, 1) : 0;
    var target = share * (0.35 + 0.65 * spectrumLimit(level * 1.5, 0, 1));
    memory.value = spectrumApproach(memory.value, target, target > memory.value ? 26 : 7.5, dt);
    bands[band[0]] = memory.value;
    energy += level / SPECTRUM_BANDS.length;
  });

  if (data) {
    var results = SPECTRUM_KICK_RANGES.map(function (choice, index) {
      return spectrumRise(state.tracks[index], spectrumRangeLevel(data, hz, choice.from, choice.to), dt);
    });
    // Every two seconds, watch the low range with the clearest separate hits.
    state.chooseIn -= dt;
    if (state.chooseIn <= 0) {
      state.chooseIn = 2;
      state.tracks.forEach(function (track, index) { if (track.punch > state.tracks[state.chosen].punch * 1.25) state.chosen = index; });
    }
    if (settings.autoTrack) {
      range = SPECTRUM_KICK_RANGES[state.chosen];
      range = { name: range.name, from: range.from, to: range.to };
      watched = state.tracks[state.chosen];
      compared = results[state.chosen];
    } else {
      range = { name: 'Custom', from: settings.bandStart * hzPerSliderStep, to: settings.bandEnd * hzPerSliderStep };
      compared = spectrumRise(state.manual, spectrumRangeLevel(data, hz, range.from, range.to), dt);
    }
    var strictness = 4.2 - settings.sensitivity * 0.026, floor = 0.012 + settings.threshold * 0.0011;
    flux = spectrumLimit(compared.rise * 6, 0, 1);
    onset = watched.filled > 8 && state.rest <= 0 && compared.rise > floor && compared.rise > compared.mean + compared.spread * strictness;
    if (onset) {
      var strength = spectrumLimit(0.45 + (compared.rise - compared.mean) * 5, 0, 1);
      state.kick = Math.max(state.kick, strength);
      state.pulse = Math.max(state.pulse, strength * settings.pulseStrength / 100);
      state.rest = 0.13;
      state.lastOnsetAt = state.clock;
    }
  }

  var low = bands.subBass * 0.4 + bands.bass * 0.6, upper = bands.mid * 0.5 + bands.highMid * 0.3 + bands.presence * 0.2;
  var bright = bands.presence * 0.4 + bands.brilliance * 0.35 + bands.air * 0.25;
  range = range || { name: '', from: 0, to: 0 };
  state.frame = Object.assign(bands, {
    sonicDetailed: settings.enabled,
    active: !!data,
    treble: bright,
    energy: spectrumLimit(energy * 1.35, 0, 1),
    brightness: bright,
    beat: state.kick,
    kickFlux: flux,
    kickOnset: onset ? 1 : 0,
    kickEnvelope: state.kick,
    kickConfidence: spectrumLimit(watched.punch * 2, 0, 1),
    kickLowDominance: spectrumLimit((low - upper) * 1.4 + 0.3, 0, 1),
    triggerPulse: state.pulse,
    triggerOnset: onset ? 1 : 0,
    triggerEnergy: watched.level,
    triggerThreshold: spectrumLimit((compared ? compared.mean : 0) * 4 + settings.threshold / 100, 0, 1),
    triggerBandStart: Math.round(range.from / hzPerSliderStep),
    triggerBandEnd: Math.max(1, Math.round(range.to / hzPerSliderStep)),
    triggerHzStart: range.from,
    triggerHzEnd: range.to,
    kickWindowName: range.name
  });
  return state.frame;
}

function getSonicAudioMonitorSnapshot() {
  var state = sonicAudioMonitorState;
  return {
    frame: Object.assign({}, state.frame),
    panelOpen: state.panelOpen,
    rawLength: state.raw.length,
    baseBins: SONIC_AUDIO_BASE_BINS,
    sampleRate: state.sampleRate,
    lastOnsetAt: state.lastOnsetAt
  };
}

// The panel: the spectrum on a logarithmic scale, the watched range, its level and the kick meter.
function drawSonicAudioMonitorPanel() {
  var state = sonicAudioMonitorState, canvas = document.getElementById('sonic-audio-monitor-canvas');
  state.raf = 0;
  if (!canvas || !state.panelOpen) return;
  state.raf = requestAnimationFrame(drawSonicAudioMonitorPanel);
  var now = performance.now();
  if (now - state.lastDrawAt < 40) return;
  state.lastDrawAt = now;
  var pen = canvas.getContext('2d');
  if (!pen) return;
  var width = canvas.width, height = canvas.height, frame = state.frame || {}, hz = state.sampleRate / 2 / state.raw.length;
  var lowest = 30, highest = 16000, columns = 64, gap = 1.5, column = width / columns;
  function placeOf(frequency) { return spectrumLimit(Math.log(Math.max(lowest, frequency) / lowest) / Math.log(highest / lowest), 0, 1) * width; }
  pen.clearRect(0, 0, width, height);
  if (frame.triggerHzEnd) {
    pen.fillStyle = 'rgba(244,210,138,0.16)';
    pen.fillRect(placeOf(frame.triggerHzStart), 0, Math.max(3, placeOf(frame.triggerHzEnd) - placeOf(frame.triggerHzStart)), height);
  }
  for (var i = 0; i < columns; i++) {
    var from = lowest * Math.pow(highest / lowest, i / columns), to = lowest * Math.pow(highest / lowest, (i + 1) / columns);
    var level = spectrumRangeLevel(state.raw, hz, from, to), tall = Math.max(1.5, level * (height - 6));
    pen.fillStyle = 'hsla(' + Math.round(38 + i / columns * 170) + ',70%,' + Math.round(58 + level * 20) + '%,0.9)';
    pen.fillRect(i * column + gap / 2, height - tall, column - gap, tall);
  }
  var line = height - spectrumLimit(frame.triggerEnergy, 0, 1) * (height - 6);
  pen.fillStyle = 'rgba(255,255,255,' + (0.35 + spectrumLimit(frame.kickEnvelope, 0, 1) * 0.65).toFixed(2) + ')';
  pen.fillRect(placeOf(frame.triggerHzStart || lowest), line - 1, Math.max(3, placeOf(frame.triggerHzEnd || lowest) - placeOf(frame.triggerHzStart || lowest)), 2);
  var meter = document.getElementById('sonic-audio-meter-fill'), label = document.getElementById('sonic-audio-monitor-label');
  if (meter) meter.style.transform = 'scaleX(' + spectrumLimit(frame.kickEnvelope, 0, 1).toFixed(3) + ')';
  if (label) label.textContent = frame.triggerHzEnd ? (typeof fx !== 'undefined' && fx.sonicAudioAutoTrack !== false ? 'AUTO ' : '') + Math.round(frame.triggerHzStart) + '–' + Math.round(frame.triggerHzEnd) + ' Hz' : '—';
}

function toggleSonicAudioMonitorPanel(force) {
  var state = sonicAudioMonitorState;
  state.panelOpen = force == null ? !state.panelOpen : !!force;
  [['sonic-audio-monitor-panel', 'open'], ['sonic-audio-monitor-toggle', 'active']].forEach(function (pair) {
    var node = document.getElementById(pair[0]);
    if (node) node.classList.toggle(pair[1], state.panelOpen);
  });
  if (state.panelOpen && !state.raf) state.raf = requestAnimationFrame(drawSonicAudioMonitorPanel);
}

function refreshSonicAudioMonitorUi() {
  sonicAudioNormalizeFx();
  if (typeof fx === 'undefined') return;
  ['sonicAudioMonitorEnabled', 'sonicAudioAutoTrack'].forEach(function (key) {
    var node = document.getElementById('t-' + key);
    if (node) node.classList.toggle('on', fx[key] !== false);
  });
}

function bindSonicAudioMonitorControls() {
  var button = document.getElementById('sonic-audio-monitor-toggle');
  if (button && !button.dataset.bound) {
    button.dataset.bound = '1';
    button.addEventListener('click', function (event) { event.preventDefault(); toggleSonicAudioMonitorPanel(); });
  }
  refreshSonicAudioMonitorUi();
}

if (typeof window !== 'undefined') {
  window.stepSonicAudioMonitor = stepSonicAudioMonitor;
  window.getSonicAudioMonitorSnapshot = getSonicAudioMonitorSnapshot;
  window.toggleSonicAudioMonitorPanel = toggleSonicAudioMonitorPanel;
  window.refreshSonicAudioMonitorUi = refreshSonicAudioMonitorUi;
  document.addEventListener('DOMContentLoaded', bindSonicAudioMonitorControls);
}
