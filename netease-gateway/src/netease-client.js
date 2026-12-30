import { normalizeCapabilities } from './capabilities.js';
import { gatewayError } from './errors.js';

const OPERATIONS = Object.freeze({
  startAuth: 'authentication',
  checkAuth: 'authentication',
  getSession: 'authentication',
  inspectOfficialContract: 'authentication',
  getProfile: 'profile',
  getPlaylists: 'playlists',
  getPlaylist: 'playlistDetails',
  getLikedSongs: 'likedSongs',
  search: 'search',
  getTrack: 'trackMetadata',
  getLyrics: 'lyrics',
  getPlayback: 'playback',
  logout: 'authentication',
});

/**
 * Server-only boundary for a future verified official NetEase API transport.
 * It deliberately contains no endpoint URLs and performs no networking itself.
 */
export function createNeteaseClient(options = {}) {
  const transport = options.transport && typeof options.transport === 'object' ? options.transport : {};
  const declared = normalizeCapabilities(options.capabilities);
  const effective = {};
  for (const [operation, capability] of Object.entries(OPERATIONS)) {
    if (declared[capability] && typeof transport[operation] === 'function') effective[capability] = true;
  }
  if (declared.artwork && typeof transport.getTrack === 'function') effective.artwork = true;
  if (declared.audioQuality && typeof transport.getPlayback === 'function') effective.audioQuality = true;
  if (declared.recommendations && typeof transport.getRecommendations === 'function') effective.recommendations = true;
  const capabilities = normalizeCapabilities(effective);

  async function invoke(operation, input = {}) {
    const capability = OPERATIONS[operation];
    if (!capabilities[capability] || typeof transport[operation] !== 'function') {
      throw gatewayError('CAPABILITY_UNAVAILABLE', 501, `NetEase ${capability} is not available`);
    }
    return transport[operation](input);
  }

  const client = { getCapabilities: () => capabilities };
  for (const operation of Object.keys(OPERATIONS)) client[operation] = (input) => invoke(operation, input);
  return Object.freeze(client);
}
