import assert from 'node:assert/strict';
import test from 'node:test';
import { CAPABILITY_KEYS, normalizeCapabilities } from '../src/capabilities.js';

test('official gateway capabilities include explicit album, artist, and translated lyric boundaries', () => {
  for (const key of ['albumMetadata', 'artistMetadata', 'translatedLyrics']) {
    assert.equal(CAPABILITY_KEYS.includes(key), true, key);
  }
  const disabled = normalizeCapabilities({});
  assert.equal(disabled.albumMetadata, false);
  assert.equal(disabled.artistMetadata, false);
  assert.equal(disabled.translatedLyrics, false);
  const enabled = normalizeCapabilities({ albumMetadata: true, artistMetadata: true, translatedLyrics: true });
  assert.equal(enabled.albumMetadata, true);
  assert.equal(enabled.artistMetadata, true);
  assert.equal(enabled.translatedLyrics, true);
});
