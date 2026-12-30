'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const match = require('../chrome-extension-src/lyrics/lyrics-match.js');

test('lyric matching normalizes punctuation and Unicode only for comparison', () => {
  const original = { name: 'Ｂｅｔｔｅｒ—Days (Live)', artist: 'A.R.T.', album: '用户 专辑' };
  assert.equal(match.normalizeText(original.name), 'better days live');
  assert.equal(original.name, 'Ｂｅｔｔｅｒ—Days (Live)');
  const result = match.scoreCandidate(original, { name: 'Better Days Live', artist: 'A R T', album: '用户专辑' });
  assert.equal(result.accepted, true);
});

test('conflicting ISRC or excessive duration mismatch rejects an online lyric candidate', () => {
  assert.equal(match.scoreCandidate(
    { name: 'Song', artist: 'Artist', isrc: 'USAAA0000001', duration: 180 },
    { name: 'Song', artist: 'Artist', isrc: 'USAAA0000002', duration: 180 },
  ).reason, 'isrc-conflict');
  assert.equal(match.scoreCandidate(
    { name: 'Song', artist: 'Artist', duration: 180 },
    { name: 'Song', artist: 'Artist', duration: 235 },
  ).reason, 'duration-mismatch');
});

test('metadata-only matches require both strong title and artist evidence', () => {
  assert.equal(match.scoreCandidate(
    { name: 'Original Song', artist: 'Correct Artist', duration: 200 },
    { name: 'Original Song', artist: 'Someone Else', duration: 201 },
  ).accepted, false);
  const selected = match.pickBestCandidate(
    { name: 'Original Song', artist: 'Correct Artist', duration: 200 },
    [
      { id: 'bad', name: 'Original Song', artist: 'Someone Else', duration: 200 },
      { id: 'good', name: 'Original Song', artist: 'Correct Artist', duration: 202 },
    ],
  );
  assert.equal(selected.candidate.id, 'good');
  assert.ok(selected.score >= match.ACCEPT_THRESHOLD);
});
