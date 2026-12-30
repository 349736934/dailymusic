import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const read = (relative) => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');

test('scope ceiling excludes email, playback, streaming, follow, and write access', () => {
  const source = read('../src/oauth.js');
  assert.match(source, /user-read-private/);
  assert.match(source, /user-library-read/);
  assert.match(source, /playlist-read-private/);
  assert.match(source, /playlist-read-collaborative/);
  assert.doesNotMatch(source, /user-read-email|streaming|playback|user-follow|playlist-modify|user-library-modify/);
});

test('official endpoint contract uses February 2026 paths and contains no playback, lyrics, or deprecated writes', () => {
  const source = read('../src/spotify-client.js');
  assert.match(source, /\/v1\/me/);
  assert.match(source, /\/v1\/search/);
  assert.match(source, /\/v1\/me\/playlists/);
  assert.match(source, /\/v1\/playlists\/\$\{playlistId\}\/items/);
  assert.match(source, /\/v1\/me\/tracks/);
  assert.doesNotMatch(source, /\/tracks\?ids=|\/playlists\/\$\{playlistId\}\/tracks|method:\s*['"](?:PUT|DELETE)['"]|\/v1\/me\/library|\/v1\/me\/player|lyrics/i);
});

test('environment example and gateway tree contain no credential values', () => {
  const env = read('../.env.example');
  assert.match(env, /SPOTIFY_CLIENT_ID=replace-/);
  assert.match(env, /SESSION_SECRET=replace-/);
  assert.doesNotMatch(env, /client_secret/i);
  const packageJson = JSON.parse(read('../package.json'));
  assert.deepEqual(packageJson.dependencies, { '@vercel/blob': '2.8.0' });
});
