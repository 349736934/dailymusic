import { del as blobDel, get as blobGet, put as blobPut } from '@vercel/blob';
import { createGateway } from './app.js';
import { loadConfig } from './config.js';
import { createEncryptedSessionStore, createMemorySessionBackend, createVercelBlobSessionBackend } from './sessions.js';
import { createSpotifyClient } from './spotify-client.js';

const DEFAULT_BLOB = Object.freeze({ del: blobDel, get: blobGet, put: blobPut });

function unavailableClient() {
  const unavailable = async () => { throw new Error('Spotify is not configured'); };
  return Object.freeze({ exchangeCode: unavailable, getProfile: unavailable, search: unavailable, getPlaylists: unavailable, getPlaylist: unavailable, getSavedTracks: unavailable });
}

function unavailableSessions() {
  return Object.freeze({
    async create() { throw new Error('Spotify is not configured'); },
    async read() { return null; },
    async write() { throw new Error('Spotify is not configured'); },
    async delete() {},
  });
}

export function createProductionGateway(env = process.env, options = {}) {
  const mode = env.NODE_ENV === 'development' ? 'development' : 'production';
  const serverConfigPresent = !!String(env.SPOTIFY_CLIENT_ID || '').trim();
  const storageAvailable = options.storageAvailable ?? (
    mode === 'development'
      ? true
      : !!String(env.BLOB_READ_WRITE_TOKEN || '').trim() && !!String(env.VERCEL || env.VERCEL_ENV || '').trim()
  );
  const config = loadConfig(env, { mode, storageAvailable });
  if (!serverConfigPresent || !config.providerConfigured) {
    return createGateway({ config, client: unavailableClient(), sessions: unavailableSessions() });
  }
  const server = config.readServerConfig();
  const backend = server.sessionRuntime === 'memory'
    ? createMemorySessionBackend()
    : createVercelBlobSessionBackend(options.blob || DEFAULT_BLOB);
  const sessions = createEncryptedSessionStore({ secret: server.sessionSecret, backend });
  const client = createSpotifyClient({ clientId: server.clientId, redirectUri: config.redirectUri, fetch: options.fetch });
  return createGateway({ config, client, sessions, logger: options.logger });
}
