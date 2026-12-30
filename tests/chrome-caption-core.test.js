const assert = require('node:assert/strict');
const test = require('node:test');

const core = require('../chrome-extension-src/local-caption-core.js');

test('normalizes overlapping duplicate captions into distinct timed segments', () => {
  const segments = core.normalizeSegments([
    { timestamp: [0, 1.2], text: '  Hello   ' },
    { timestamp: [0.8, 1.4], text: 'hello' },
    { timestamp: [1.5, 3], text: '世界' },
    { timestamp: [9, 10], text: 'past duration' },
    { timestamp: [3, 4], text: '   ' },
  ], 4);

  assert.deepEqual(segments, [
    { start: 0, end: 1.2, text: 'Hello' },
    { start: 1.5, end: 3, text: '世界' },
  ]);
});

test('merges progressive caption batches without repeating overlapping text', () => {
  const merged = core.mergeSegments(
    [{ start: 0, end: 1, text: 'MineRadio' }],
    [
      { start: 0.4, end: 1.2, text: 'mineradio' },
      { start: 1.5, end: 2.5, text: 'displays captions' },
    ],
  );

  assert.deepEqual(merged, [
    { start: 0, end: 1, text: 'MineRadio' },
    { start: 1.5, end: 2.5, text: 'displays captions' },
  ]);
});

test('renders millisecond timestamps as standard LRC', () => {
  assert.equal(core.segmentsToLrc([
    { start: 0, end: 1.2, text: 'Hello' },
    { start: 61.005, end: 62, text: '世界' },
  ]), '[00:00.000]Hello\n[01:01.005]世界');
});

test('invalidates cached captions when the file or model identity changes', () => {
  const track = {
    relativePath: 'Music/example.mp3',
    size: 12345,
    lastModified: 67890,
  };
  const record = {
    schemaVersion: 1,
    fingerprint: core.captionFingerprint(track),
    modelVersion: 'whisper-tiny@revision-a',
  };

  assert.equal(core.isCompatibleRecord(record, track, 'whisper-tiny@revision-a'), true);
  assert.equal(core.isCompatibleRecord(record, { ...track, size: 12346 }, 'whisper-tiny@revision-a'), false);
  assert.equal(core.isCompatibleRecord(record, track, 'whisper-tiny@revision-b'), false);
});

test('a phrase the model is stuck on is shortened, and a normal chorus is not', () => {
  const words = (text) => core.normalizeSegments([{ timestamp: [0, 5], text }], 10)[0].text;
  assert.equal(words('我們今天'.repeat(50)), '我們今天'.repeat(3));
  assert.equal(words('la la la la la hey'), 'la la la la la hey');
  assert.equal(words('na na na na, na na na na, hey hey, goodbye'), 'na na na na, na na na na, hey hey, goodbye');
});

test('what the model writes for a song without a voice is not shown as lyrics', () => {
  const lrc = (...lines) => core.segmentsToLrc(lines.map((text, i) => ({ start: i, end: i + 1, text })));
  for (const lines of [['Thank you.', 'Thank you.'], ['[Music]'], ['you'], ['谢谢观看'], ['字幕由 Amara.org 社群提供'], ['Thanks for watching!']]) assert.equal(lrc(...lines), '', lines.join());
  assert.match(lrc('Thank you.', 'for the days'), /Thank you\./);
  assert.match(lrc('谢谢你的爱'), /谢谢你的爱/);
});
