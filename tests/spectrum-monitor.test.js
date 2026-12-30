'use strict';
// The live spectrum: finds kicks at the right moments, ignores steady sound, and follows quiet songs.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function monitor() {
  const context = vm.createContext({ performance });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/js/modules/03-beat/06-sonic-audio-monitor.js'), 'utf8'), context);
  return context;
}
const HZ = 44100 / 2 / 1024;
function spectrum(parts, volume = 1) {
  const data = new Uint8Array(1024);
  for (const [from, to, level] of parts) for (let bin = Math.max(1, Math.round(from / HZ)); bin <= to / HZ; bin += 1) data[bin] = Math.max(data[bin], Math.round(level * volume * 255));
  return data;
}
// Drums at `bpm` with a held chord underneath, 60 frames a second.
function play(context, { bpm = 120, seconds = 10, volume = 1, fx = {}, drum = [55, 120] }) {
  const hits = []; let frame;
  for (let i = 0; i < seconds * 60; i += 1) {
    const inBeat = (i / 60) % (60 / bpm);
    frame = context.stepSonicAudioMonitor(spectrum([[300, 3000, 0.45], [6000, 12000, 0.2], [...drum, 0.25 + 0.65 * Math.exp(-inBeat * 14)]], volume), 1 / 60, { fx, sampleRate: 44100, playing: true });
    if (frame.kickOnset) hits.push(i / 60);
  }
  return { hits, frame };
}

test('a steady beat gives one kick per beat, in time', () => {
  for (const bpm of [90, 120, 150]) {
    const { hits } = play(monitor(), { bpm });
    const late = hits.filter((time) => time > 1);
    const expected = 9 * bpm / 60;
    assert.ok(Math.abs(late.length - expected) <= 1.5, `${bpm} bpm: ${late.length} of ${expected}`);
    late.forEach((time) => { const phase = (time * bpm / 60) % 1; assert.ok(phase < 0.12 || phase > 0.95, `${bpm} bpm at ${time}`); });
  }
});

test('held notes and silence give no kicks', () => {
  const context = monitor();
  let kicks = 0;
  for (let i = 0; i < 600; i += 1) kicks += context.stepSonicAudioMonitor(spectrum([[40, 400, 0.7]]), 1 / 60, { playing: true }).kickOnset;
  assert.ok(kicks <= 1, String(kicks));
  for (let i = 0; i < 200; i += 1) kicks += context.stepSonicAudioMonitor(null, 1 / 60, { playing: false }).kickOnset;
  const { frame } = context.getSonicAudioMonitorSnapshot();
  assert.ok(kicks <= 1 && frame.energy === 0 && frame.bass < 0.01 && frame.kickEnvelope === 0);
});

test('a quiet song moves the visuals too', () => {
  const { hits, frame } = play(monitor(), { volume: 0.45 });
  assert.ok(hits.length > 15, String(hits.length));
  for (const key of ['subBass', 'bass', 'lowMid', 'mid', 'highMid', 'presence', 'brilliance', 'air', 'energy', 'kickEnvelope', 'triggerPulse']) assert.ok(frame[key] >= 0 && frame[key] <= 1, `${key} ${frame[key]}`);
});

test('the range sliders choose what triggers when automatic mode is off', () => {
  const fx = { sonicAudioAutoTrack: false, sonicAudioBandStart: 93, sonicAudioBandEnd: 140 }; // 4–6 kHz
  assert.ok(play(monitor(), { fx, drum: [55, 120] }).hits.length <= 1);
  assert.ok(play(monitor(), { fx, drum: [4200, 5800] }).hits.length > 15);
});

test('damaged settings are repaired', () => {
  const context = monitor();
  const fx = { sonicAudioBandStart: 900, sonicAudioBandEnd: 'x', sonicAudioSensitivity: -5, sonicAudioThreshold: 400, sonicAudioPulseStrength: null };
  context.sonicAudioNormalizeFx(fx);
  assert.deepEqual([fx.sonicAudioBandStart, fx.sonicAudioBandEnd, fx.sonicAudioSensitivity, fx.sonicAudioThreshold, fx.sonicAudioPulseStrength], [510, 511, 0, 100, 62]);
});
