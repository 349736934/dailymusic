import fs from 'node:fs';
import path from 'node:path';
import { gatewayError } from './errors.js';
import { createNcmCliState } from './ncm-cli-state.js';
import { readNcmCliHome, sealNcmCliSnapshot, unsealNcmCliSnapshot, writeNcmCliHome } from './ncm-cli-snapshot.js';

const PREFIX = 'daily-music/netease-sessions/';
const RUNTIME_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_BLOB_BYTES = 1024 * 1024;
const MAX_LIFETIME_MS = 24 * 60 * 60_000;

function invalidState(message = 'The NetEase CLI state store returned invalid data') {
  return gatewayError('CLI_STATE_INVALID', 502, message);
}

function blobDiagnostic(error) {
  const name = String(error?.name || '');
  const known = new Set([
    'BlobAccessError',
    'BlobNotFoundError',
    'BlobPreconditionFailedError',
    'BlobServiceNotAvailable',
    'BlobServiceRateLimited',
    'BlobStoreNotFoundError',
    'BlobStoreSuspendedError',
    'BlobUnknownError',
  ]);
  if (known.has(name)) return name;
  if (name === 'BlobError' || name === 'TypeError' || name === 'Error') return name;
  return 'UNKNOWN';
}

function blobReason(error) {
  const message = String(error?.message || '');
  if (/ifmatch|precondition|etag/i.test(message)) return 'PRECONDITION';
  if (/oidc/i.test(message)) return 'OIDC';
  if (/forbidden|unauthori[sz]ed|access denied|permission/i.test(message)) return 'ACCESS';
  if (/fetch|network|socket|connect|timeout|timed out/i.test(message)) return 'NETWORK';
  if (/token/i.test(message)) return 'TOKEN';
  return 'UNCLASSIFIED';
}

function unavailable(cause, operation = '') {
  const error = gatewayError('CLI_STATE_UNAVAILABLE', 503, 'The private NetEase CLI state store is unavailable', true);
  error.operation = ['get', 'head', 'put', 'delete', 'list'].includes(operation) ? operation : 'unknown';
  error.diagnostic = blobDiagnostic(cause);
  error.reason = blobReason(cause);
  const status = Number(cause?.status ?? cause?.statusCode);
  error.upstreamStatus = Number.isInteger(status) && status >= 100 && status <= 599 ? status : 0;
  return error;
}

function validSecret(value) {
  const secret = String(value || '');
  const bytes = Buffer.byteLength(secret);
  if (bytes < 32 || bytes > 4096) {
    throw gatewayError('CLI_CONFIG_INVALID', 500, 'The NetEase CLI state secret is invalid');
  }
  return secret;
}

function validBlob(value) {
  if (!value || ['get', 'head', 'put', 'del', 'list'].some((name) => typeof value[name] !== 'function')) {
    throw gatewayError('CLI_CONFIG_INVALID', 500, 'A private Blob state adapter is required');
  }
  return value;
}

function pathnameFor(runtimeId) {
  const id = String(runtimeId || '').toLowerCase();
  if (!RUNTIME_ID.test(id)) throw gatewayError('CLI_RUNTIME_INVALID', 400, 'The NetEase CLI runtime ID is invalid');
  return `${PREFIX}${id}.bin`;
}

function runtimeIdFromPathname(value) {
  const match = String(value || '').match(/^daily-music\/netease-sessions\/([0-9a-f-]+)\.bin$/i);
  if (!match || !RUNTIME_ID.test(match[1])) return '';
  return match[1].toLowerCase();
}

async function boundedStream(stream) {
  if (!stream || typeof stream[Symbol.asyncIterator] !== 'function') throw invalidState();
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) {
    const buffer = Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_BLOB_BYTES) throw invalidState('The private NetEase CLI state is too large');
    chunks.push(buffer);
  }
  if (!size) throw invalidState();
  return Buffer.concat(chunks);
}

function safeEtag(value) {
  const etag = String(value || '');
  if (!etag || etag.length > 256 || /[\u0000-\u001f\u007f]/.test(etag)) throw invalidState();
  return etag;
}

function etagStyle(value) {
  const etag = String(value || '');
  if (/^W\/".*"$/.test(etag)) return 'WEAK';
  if (/^".*"$/.test(etag)) return 'QUOTED';
  return etag ? 'PLAIN' : 'MISSING';
}

function comparableEtag(value) {
  return String(value || '').replace(/^W\//, '').replace(/^"(.*)"$/, '$1');
}

export function createNcmCliBlobState(options = {}) {
  const state = createNcmCliState({ root: options.root, randomUUID: options.randomUUID });
  const blob = validBlob(options.blob);
  const secret = validSecret(options.secret);
  const clock = typeof options.clock === 'function' ? options.clock : Date.now;
  const etags = new Map();

  function currentTime() {
    const now = Number(clock());
    if (!Number.isSafeInteger(now) || now < 0) throw gatewayError('CLI_CONFIG_INVALID', 500, 'The NetEase CLI state clock is invalid');
    return now;
  }

  async function create() {
    return state.create();
  }

  async function readBlob(runtimeId) {
    let result;
    let metadata;
    let snapshot;
    const pathname = pathnameFor(runtimeId);
    try {
      result = await blob.get(pathname, { access: 'private', useCache: false });
      if (!result || result.statusCode === 404) return null;
      if (result.statusCode !== 200) throw unavailable(null, 'get');
      snapshot = await boundedStream(result.stream);
    } catch (error) {
      if (error?.code) throw error;
      throw unavailable(error, 'get');
    }
    try {
      metadata = await blob.head(pathname);
    } catch (error) {
      throw unavailable(error, 'head');
    }
    const contentEtag = safeEtag(result.blob?.etag);
    const metadataEtag = safeEtag(metadata?.etag);
    if (comparableEtag(contentEtag) !== comparableEtag(metadataEtag)) {
      throw gatewayError('CLI_STATE_CONFLICT', 409, 'The NetEase CLI state changed during this request', true);
    }
    return {
      snapshot,
      etag: metadataEtag,
    };
  }

  async function prepare(runtimeId) {
    const candidate = state.resolve(runtimeId);
    if (state.exists(runtimeId)) state.remove(runtimeId);
    let stored;
    try {
      stored = await readBlob(runtimeId);
      if (!stored) return false;
      const opened = unsealNcmCliSnapshot({ snapshot: stored.snapshot, runtimeId, secret });
      if (opened.expiresAt <= currentTime()) {
        await blob.del(pathnameFor(runtimeId));
        etags.delete(String(runtimeId).toLowerCase());
        return false;
      }
      fs.mkdirSync(candidate, { mode: 0o700 });
      writeNcmCliHome(candidate, opened.files);
      etags.set(String(runtimeId).toLowerCase(), stored.etag);
      return true;
    } catch (error) {
      if (state.exists(runtimeId)) state.remove(runtimeId);
      if (error?.code) throw error;
      throw invalidState();
    }
  }

  async function exists(runtimeId) {
    state.resolve(runtimeId);
    if (state.exists(runtimeId)) return true;
    return prepare(runtimeId);
  }

  async function checkpoint(runtimeId, checkpointOptions = {}) {
    const id = String(runtimeId || '').toLowerCase();
    const candidate = state.resolve(id);
    if (!state.exists(id)) throw invalidState('The NetEase CLI state directory is unavailable');
    const now = currentTime();
    const expiresAt = Number(checkpointOptions.expiresAt);
    if (!Number.isSafeInteger(expiresAt) || expiresAt <= now || expiresAt - now > MAX_LIFETIME_MS) {
      throw gatewayError('CLI_STATE_INVALID', 500, 'The NetEase CLI state lifetime is invalid');
    }
    const snapshot = sealNcmCliSnapshot({
      files: readNcmCliHome(candidate),
      runtimeId: id,
      secret,
      clock: () => now,
      expiresAt,
    });
    const currentEtag = etags.get(id);
    const putOptions = {
      access: 'private',
      addRandomSuffix: false,
      allowOverwrite: true,
      cacheControlMaxAge: 60,
      contentType: 'application/octet-stream',
      ...(currentEtag ? { ifMatch: currentEtag } : {}),
    };
    try {
      const stored = await blob.put(pathnameFor(id), snapshot, putOptions);
      etags.set(id, safeEtag(stored?.etag));
      return Object.freeze({ runtimeId: id, expiresAt });
    } catch (error) {
      if (error?.name === 'BlobPreconditionFailedError' || Number(error?.status || error?.statusCode) === 412) {
        const conflict = gatewayError('CLI_STATE_CONFLICT', 409, 'The NetEase CLI state changed during this request', true);
        conflict.etagStyle = etagStyle(currentEtag);
        throw conflict;
      }
      if (error?.code === 'CLI_STATE_INVALID') throw error;
      const unavailableError = unavailable(error, 'put');
      unavailableError.etagStyle = etagStyle(currentEtag);
      throw unavailableError;
    }
  }

  async function remove(runtimeId) {
    const id = String(runtimeId || '').toLowerCase();
    state.resolve(id);
    const local = state.exists(id);
    let remote = false;
    try {
      const result = await blob.get(pathnameFor(id), { access: 'private', useCache: false });
      remote = !!result && result.statusCode === 200;
      if (result && result.statusCode !== 200 && result.statusCode !== 404) throw unavailable(null, 'get');
      if (remote) await blob.del(pathnameFor(id));
    } catch (error) {
      if (error?.code) throw error;
      throw unavailable(error, 'delete');
    } finally {
      if (state.exists(id)) state.remove(id);
      etags.delete(id);
    }
    return local || remote;
  }

  async function pruneExpired(maxAgeMs, now = currentTime()) {
    const age = Number(maxAgeMs);
    const current = Number(now);
    if (!Number.isFinite(age) || age <= 0 || !Number.isFinite(current)) {
      throw gatewayError('CLI_CONFIG_INVALID', 500, 'The NetEase CLI retention window is invalid');
    }
    let result;
    try {
      result = await blob.list({ prefix: PREFIX, limit: 100 });
    } catch (error) {
      throw unavailable(error, 'list');
    }
    if (!result || !Array.isArray(result.blobs) || result.blobs.length > 100) throw invalidState();
    const removed = [];
    for (const item of result.blobs) {
      const runtimeId = runtimeIdFromPathname(item?.pathname);
      const uploadedAt = new Date(item?.uploadedAt).getTime();
      if (!runtimeId || !Number.isFinite(uploadedAt) || current - uploadedAt < age) continue;
      await blob.del(pathnameFor(runtimeId));
      if (state.exists(runtimeId)) state.remove(runtimeId);
      etags.delete(runtimeId);
      removed.push(runtimeId);
    }
    return removed.sort();
  }

  return Object.freeze({ checkpoint, create, exists, prepare, pruneExpired, remove, resolve: state.resolve });
}
