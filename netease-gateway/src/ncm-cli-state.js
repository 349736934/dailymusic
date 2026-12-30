import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { gatewayError } from './errors.js';

const RUNTIME_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function validRoot(value) {
  const raw = String(value || '');
  if (!path.isAbsolute(raw)) throw gatewayError('CLI_CONFIG_INVALID', 500, 'The NetEase CLI state root must be absolute');
  const resolved = path.resolve(raw);
  if (resolved === path.parse(resolved).root) throw gatewayError('CLI_CONFIG_INVALID', 500, 'The NetEase CLI state root cannot be a filesystem root');
  return resolved;
}

export function createNcmCliState(options = {}) {
  const root = validRoot(options.root);
  const randomUUID = typeof options.randomUUID === 'function' ? options.randomUUID : crypto.randomUUID;
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const rootStat = fs.lstatSync(root);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) {
    throw gatewayError('CLI_CONFIG_INVALID', 500, 'The NetEase CLI state root must be a real directory');
  }
  fs.chmodSync(root, 0o700);

  function resolve(runtimeId) {
    const id = String(runtimeId || '');
    if (!RUNTIME_ID.test(id)) throw gatewayError('CLI_RUNTIME_INVALID', 400, 'The NetEase CLI runtime ID is invalid');
    const candidate = path.resolve(root, id);
    if (path.dirname(candidate) !== root) throw gatewayError('CLI_RUNTIME_INVALID', 400, 'The NetEase CLI runtime ID is invalid');
    return candidate;
  }

  function exists(runtimeId) {
    const candidate = resolve(runtimeId);
    try {
      const stat = fs.lstatSync(candidate);
      return stat.isDirectory() && !stat.isSymbolicLink();
    } catch (error) {
      if (error?.code === 'ENOENT') return false;
      throw error;
    }
  }

  function create() {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const runtimeId = String(randomUUID()).toLowerCase();
      const candidate = resolve(runtimeId);
      try {
        fs.mkdirSync(candidate, { mode: 0o700 });
        fs.chmodSync(candidate, 0o700);
        return Object.freeze({ runtimeId, path: candidate });
      } catch (error) {
        if (error?.code !== 'EEXIST') throw error;
      }
    }
    throw gatewayError('CLI_RUNTIME_UNAVAILABLE', 503, 'A NetEase CLI runtime could not be allocated', true);
  }

  function remove(runtimeId) {
    const candidate = resolve(runtimeId);
    if (!exists(runtimeId)) return false;
    fs.rmSync(candidate, { recursive: true, force: false });
    return true;
  }

  function pruneExpired(maxAgeMs, now = Date.now()) {
    const age = Number(maxAgeMs);
    const current = Number(now);
    if (!Number.isFinite(age) || age <= 0 || !Number.isFinite(current)) {
      throw gatewayError('CLI_CONFIG_INVALID', 500, 'The NetEase CLI retention window is invalid');
    }
    const removed = [];
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory() || !RUNTIME_ID.test(entry.name)) continue;
      const candidate = resolve(entry.name);
      const stat = fs.lstatSync(candidate);
      if (stat.isSymbolicLink() || current - stat.mtimeMs < age) continue;
      fs.rmSync(candidate, { recursive: true, force: false });
      removed.push(entry.name);
    }
    return removed.sort();
  }

  async function prepare(runtimeId) {
    return exists(runtimeId);
  }

  async function checkpoint(runtimeId, options = {}) {
    const id = String(runtimeId || '').toLowerCase();
    resolve(id);
    if (!exists(id)) throw gatewayError('CLI_STATE_INVALID', 500, 'The NetEase CLI state directory is unavailable');
    const expiresAt = Number(options.expiresAt);
    if (!Number.isSafeInteger(expiresAt) || expiresAt <= 0) {
      throw gatewayError('CLI_STATE_INVALID', 500, 'The NetEase CLI state lifetime is invalid');
    }
    return Object.freeze({ runtimeId: id, expiresAt });
  }

  return Object.freeze({ checkpoint, create, exists, prepare, pruneExpired, remove, resolve });
}
