export const CAPABILITY_KEYS = Object.freeze([
  'authentication',
  'profile',
  'search',
  'playlists',
  'playlistDetails',
  'likedSongs',
  'recommendations',
  'lyrics',
  'translatedLyrics',
  'artwork',
  'trackMetadata',
  'albumMetadata',
  'artistMetadata',
  'playback',
  'audioQuality',
]);

export function normalizeCapabilities(value, enabled = true) {
  const source = value && typeof value === 'object' ? value : {};
  return Object.freeze(Object.fromEntries(CAPABILITY_KEYS.map((key) => [key, enabled && source[key] === true])));
}
