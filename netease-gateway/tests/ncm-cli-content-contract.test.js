import assert from 'node:assert/strict';
import test from 'node:test';
import { parseOfficialContentContract } from '../src/ncm-cli-content-contract.js';

test('exact observed usage enables only matching official content operations', () => {
  const contract = parseOfficialContentContract({
    commandsText: [
      'search  Search official content',
      'playlist  Manage account playlists',
      'recommend  Load official recommendations',
    ].join('\n'),
    helpTextByCommand: {
      search: 'Usage: ncm-cli search song --keyword <text> --output json',
      playlist: 'Usage: ncm-cli playlist list --limit <number> --offset <number> --output json',
      recommend: 'Usage: ncm-cli recommend daily --output json',
    },
  });

  assert.deepEqual(contract.commandNames, ['search', 'playlist', 'recommend']);
  assert.equal(contract.capabilities.search, true);
  assert.equal(contract.capabilities.playlists, true);
  assert.equal(contract.capabilities.recommendations, true);
  assert.equal(contract.capabilities.likedSongs, false);
  assert.equal(contract.capabilities.playback, false);
  assert.deepEqual(contract.operations.search.args, ['search', 'song']);
  assert.deepEqual(contract.operations.getPlaylists.args, ['playlist', 'list']);
  assert.deepEqual(contract.operations.getRecommendations.args, ['recommend', 'daily']);
});

test('missing or incomplete usage enables no content operation', () => {
  const empty = parseOfficialContentContract({ commandsText: '', helpTextByCommand: {} });
  assert.equal(Object.values(empty.capabilities).some(Boolean), false);
  assert.deepEqual(empty.operations, {});

  const claimsOnly = parseOfficialContentContract({
    commandsText: 'search\nplaylist\nplay',
    helpTextByCommand: {
      search: 'Search music and playlists',
      playlist: 'Playlist management',
      play: 'Usage: ncm-cli play --song --encrypted-id <id> --original-id <id>',
    },
  });
  assert.equal(claimsOnly.capabilities.search, false);
  assert.equal(claimsOnly.capabilities.playlists, false);
  assert.equal(claimsOnly.capabilities.playback, false);
  assert.deepEqual(claimsOnly.operations, {});
});

test('contract parsing is exact, bounded, immutable, and rejects ambiguous duplicate command lines', () => {
  assert.throws(() => parseOfficialContentContract({
    commandsText: 'search\nsearch song',
    helpTextByCommand: { search: 'Usage: ncm-cli search song --keyword <text> --output json' },
  }), (error) => error.code === 'CLI_CONTRACT_INVALID');

  assert.throws(() => parseOfficialContentContract({
    commandsText: 'search\n',
    helpTextByCommand: { search: 'x'.repeat(70_000) },
  }), (error) => error.code === 'CLI_CONTRACT_INVALID');

  const contract = parseOfficialContentContract({ commandsText: 'logout', helpTextByCommand: {} });
  assert.equal(Object.isFrozen(contract), true);
  assert.equal(Object.isFrozen(contract.operations), true);
  assert.equal(Object.isFrozen(contract.capabilities), true);
});
