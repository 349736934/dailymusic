import { normalizeCapabilities } from './capabilities.js';
import { gatewayError } from './errors.js';

function sourceId(value) {
  return String(value ?? '').replace(/^netease:/, '');
}

function accountModel(raw = {}) {
  return Object.freeze({
    providerId: 'netease',
    id: String(raw.id ?? raw.userId ?? ''),
    displayName: String(raw.displayName ?? raw.nickname ?? raw.name ?? ''),
    avatarUrl: String(raw.avatarUrl ?? raw.avatar ?? ''),
    authenticated: true,
  });
}

function trackModel(raw = {}) {
  const providerTrackId = sourceId(raw.id);
  return Object.freeze({
    id: `netease:${providerTrackId}`,
    providerId: 'netease',
    providerTrackId,
    provider: 'netease',
    source: 'netease',
    name: String(raw.name ?? raw.title ?? ''),
    artist: String(raw.artist ?? ''),
    album: String(raw.album ?? ''),
    duration: Math.max(0, Number(raw.duration) || 0),
    cover: String(raw.artworkUrl ?? raw.cover ?? ''),
    artworkUrl: String(raw.artworkUrl ?? raw.cover ?? ''),
    lyric: String(raw.lyric ?? ''),
    playable: raw.playable === true,
    restriction: String(raw.restriction ?? ''),
    sourceMetadata: Object.freeze({}),
  });
}

function playlistModel(raw = {}) {
  const providerPlaylistId = sourceId(raw.id);
  return Object.freeze({
    id: `netease:${providerPlaylistId}`,
    providerId: 'netease',
    providerPlaylistId,
    provider: 'netease',
    name: String(raw.name ?? raw.title ?? ''),
    description: String(raw.description ?? ''),
    cover: String(raw.cover ?? raw.coverImgUrl ?? ''),
    trackCount: Array.isArray(raw.trackIds) ? raw.trackIds.length : Math.max(0, Number(raw.trackCount) || 0),
    owner: raw.owner ?? null,
    editable: raw.editable === true,
    sourceMetadata: Object.freeze({}),
  });
}

function page(items, limit = 50, offset = 0) {
  const total = items.length;
  const selected = items.slice(offset, offset + limit);
  const nextOffset = offset + selected.length;
  return Object.freeze({ items: selected, total, nextOffset, hasMore: nextOffset < total });
}

function qrDataUrl(id) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"><rect width="160" height="160" fill="white"/><text x="12" y="84" font-size="12">MineRadio ${id}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function createMockNeteaseClient(options = {}) {
  const clock = typeof options.clock === 'function' ? options.clock : Date.now;
  const authSequence = Array.isArray(options.authSequence) && options.authSequence.length
    ? options.authSequence.slice() : ['authorized'];
  const account = accountModel(options.account || { id: 'mock-user', displayName: 'Mock NetEase User', avatarUrl: '' });
  const authorizationUrl = String(options.authorizationUrl || '');
  const tracks = (options.tracks || []).map(trackModel);
  const playlistsRaw = (options.playlists || []).map((item) => ({ ...item, trackIds: (item.trackIds || []).map(sourceId) }));
  const playlists = playlistsRaw.map(playlistModel);
  const transactions = new Map();
  let transactionNumber = 0;
  const capabilities = normalizeCapabilities({
    authentication: true,
    profile: true,
    search: true,
    playlists: true,
    playlistDetails: true,
    likedSongs: true,
    lyrics: true,
    artwork: true,
    trackMetadata: true,
    playback: true,
  });

  function findTrack(id) {
    const clean = sourceId(id);
    const track = tracks.find((item) => item.providerTrackId === clean);
    if (!track) throw gatewayError('TRACK_NOT_FOUND', 404, 'The track was not found');
    return track;
  }

  function assertAuthorization(value) {
    if (!value || typeof value !== 'object') throw gatewayError('AUTHENTICATION_REQUIRED', 401, 'Sign in to NetEase first');
  }

  return Object.freeze({
    getCapabilities: () => capabilities,
    async startAuth() {
      transactionNumber += 1;
      const authorizationId = `auth-${transactionNumber}`;
      transactions.set(authorizationId, 0);
      return {
        authorizationId,
        ...(authorizationUrl ? { authorizationUrl } : {}),
        qrImageDataUrl: qrDataUrl(authorizationId),
        expiresAt: clock() + 10 * 60_000,
      };
    },
    async checkAuth({ authorizationId }) {
      if (!transactions.has(authorizationId)) throw gatewayError('AUTHORIZATION_NOT_FOUND', 404, 'The authorization request was not found');
      const index = transactions.get(authorizationId);
      const status = authSequence[Math.min(index, authSequence.length - 1)];
      transactions.set(authorizationId, index + 1);
      if (status !== 'authorized') return { status };
      return {
        status: 'authorized',
        account,
        authorization: { accessToken: 'mock-access-token', expiresAt: clock() + 24 * 60 * 60_000 },
      };
    },
    async getSession({ authorization }) {
      assertAuthorization(authorization);
      return { authenticated: true, account };
    },
    async inspectOfficialContract({ authorization }) {
      assertAuthorization(authorization);
      return { commandNames: ['search', 'playlist'], lines: ['search song', 'playlist list'] };
    },
    async getProfile({ authorization }) {
      assertAuthorization(authorization);
      return account;
    },
    async getPlaylists({ authorization, limit = 50, offset = 0 }) {
      assertAuthorization(authorization);
      return page(playlists, limit, offset);
    },
    async getPlaylist({ authorization, playlistId }) {
      assertAuthorization(authorization);
      const clean = sourceId(playlistId);
      const raw = playlistsRaw.find((item) => sourceId(item.id) === clean);
      if (!raw) throw gatewayError('PLAYLIST_NOT_FOUND', 404, 'The playlist was not found');
      const playlist = playlists.find((item) => item.providerPlaylistId === clean);
      const selectedTracks = raw.trackIds.map(findTrack);
      return { playlist, tracks: selectedTracks, total: selectedTracks.length, nextOffset: selectedTracks.length, hasMore: false };
    },
    async getLikedSongs({ authorization, limit = 50, offset = 0 }) {
      assertAuthorization(authorization);
      return page(tracks, limit, offset);
    },
    async search({ authorization, query, type = 'song', limit = 20, offset = 0 }) {
      assertAuthorization(authorization);
      const needle = String(query).toLocaleLowerCase();
      const source = type === 'playlist' ? playlists : tracks;
      const matches = source.filter((item) => JSON.stringify(item).toLocaleLowerCase().includes(needle));
      return { ...page(matches, limit, offset), type };
    },
    async getTrack({ authorization, trackId }) {
      assertAuthorization(authorization);
      return findTrack(trackId);
    },
    async getLyrics({ authorization, trackId }) {
      assertAuthorization(authorization);
      const track = findTrack(trackId);
      return { trackId: track.id, lyric: track.lyric, translatedLyric: '' };
    },
    async getPlayback({ authorization, trackId }) {
      assertAuthorization(authorization);
      const track = findTrack(trackId);
      if (!track.playable) throw gatewayError('TRACK_UNAVAILABLE', 403, 'This track is not available for playback');
      return { trackId: track.id, mediaUrl: `https://media.example/${track.providerTrackId}.mp3`, expiresAt: clock() + 5 * 60_000 };
    },
    async logout({ authorization }) {
      assertAuthorization(authorization);
      return { authenticated: false };
    },
  });
}
