import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { gatewayError } from './errors.js';

const RUNTIME_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAGIC = Buffer.from('DMNCM01\0', 'ascii');
const SALT_BYTES = 16;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const MAX_FILES = 64;
const MAX_FILE_BYTES = 256 * 1024;
const MAX_TOTAL_BYTES = 512 * 1024;
const MAX_SNAPSHOT_BYTES = 1024 * 1024;
const MAX_LIFETIME_MS = 24 * 60 * 60_000;
const DOMAIN = 'daily-music:netease-cli-state:v1';

function invalid() {
  return gatewayError('CLI_SNAPSHOT_INVALID', 502, 'The encrypted NetEase CLI state is invalid');
}

function checkedRuntimeId(value) {
  const runtimeId = String(value || '').toLowerCase();
  if (!RUNTIME_ID.test(runtimeId)) throw invalid();
  return runtimeId;
}

function checkedSecret(value) {
  const secret = String(value || '');
  if (Buffer.byteLength(secret) < 32 || Buffer.byteLength(secret) > 4096) throw invalid();
  return secret;
}

function checkedRelativePath(value) {
  const candidate = String(value || '');
  if (!candidate || candidate.length > 256 || candidate.includes('\\') || /[\u0000-\u001f\u007f]/.test(candidate)) {
    throw invalid();
  }
  if (path.posix.isAbsolute(candidate) || path.posix.normalize(candidate) !== candidate) throw invalid();
  const segments = candidate.split('/');
  if (segments.some((segment) => !segment || segment === '.' || segment === '..')) throw invalid();
  const allowed = candidate === '.netease_mcp_device.json' || candidate.startsWith('.config/ncm-cli/');
  if (!allowed) throw invalid();
  if (candidate.startsWith('.config/ncm-cli/')) {
    const child = candidate.slice('.config/ncm-cli/'.length);
    if (!child || /(^|\/)logs?(\/|$)/i.test(child) || /(^|\/)diag(?:nostic)?s?(\/|$)/i.test(child) || /\.log(?:\.|$)/i.test(child)) {
      throw invalid();
    }
  }
  return candidate;
}

function validatedFiles(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_FILES) throw invalid();
  const seen = new Set();
  let totalBytes = 0;
  const files = value.map((entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw invalid();
    const filePath = checkedRelativePath(entry.path);
    if (seen.has(filePath)) throw invalid();
    seen.add(filePath);
    const data = Buffer.isBuffer(entry.data) ? Buffer.from(entry.data) : null;
    if (!data || data.length > MAX_FILE_BYTES) throw invalid();
    totalBytes += data.length;
    if (totalBytes > MAX_TOTAL_BYTES) throw invalid();
    return Object.freeze({ path: filePath, data });
  });
  files.sort((left, right) => left.path.localeCompare(right.path, 'en'));
  return Object.freeze(files);
}

function deriveKey(secret, runtimeId, salt) {
  return Buffer.from(crypto.hkdfSync(
    'sha256',
    Buffer.from(secret, 'utf8'),
    salt,
    Buffer.from(`${DOMAIN}:${runtimeId}`, 'utf8'),
    32,
  ));
}

function associatedData(runtimeId) {
  return Buffer.concat([MAGIC, Buffer.from(runtimeId, 'ascii')]);
}

function safeDirectory(root) {
  const raw = String(root || '');
  if (!path.isAbsolute(raw)) throw invalid();
  const resolved = path.resolve(raw);
  if (resolved === path.parse(resolved).root) throw invalid();
  return resolved;
}

function readTree(root, relative, output) {
  const directory = path.join(root, ...relative.split('/'));
  const directoryStat = fs.lstatSync(directory);
  if (!directoryStat.isDirectory() || directoryStat.isSymbolicLink()) throw invalid();
  const entries = fs.readdirSync(directory, { withFileTypes: true })
    .sort((left, right) => left.name.localeCompare(right.name, 'en'));
  for (const entry of entries) {
    const childRelative = `${relative}/${entry.name}`;
    const childPath = path.join(root, ...childRelative.split('/'));
    const stat = fs.lstatSync(childPath);
    if (stat.isSymbolicLink()) throw invalid();
    if (stat.isDirectory()) {
      if (/(^|\/)logs?(\/|$)/i.test(childRelative) || /(^|\/)diag(?:nostic)?s?(\/|$)/i.test(childRelative)) continue;
      readTree(root, childRelative, output);
      continue;
    }
    if (!stat.isFile()) throw invalid();
    if (/\.log(?:\.|$)/i.test(entry.name)) continue;
    output.push({ path: childRelative, data: fs.readFileSync(childPath) });
  }
}

export function readNcmCliHome(runtimePath) {
  const root = safeDirectory(runtimePath);
  const rootStat = fs.lstatSync(root);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) throw invalid();
  const files = [];
  const configPath = path.join(root, '.config', 'ncm-cli');
  if (fs.existsSync(configPath)) readTree(root, '.config/ncm-cli', files);
  const devicePath = path.join(root, '.netease_mcp_device.json');
  if (fs.existsSync(devicePath)) {
    const stat = fs.lstatSync(devicePath);
    if (!stat.isFile() || stat.isSymbolicLink()) throw invalid();
    files.push({ path: '.netease_mcp_device.json', data: fs.readFileSync(devicePath) });
  }
  return validatedFiles(files);
}

export function writeNcmCliHome(runtimePath, inputFiles) {
  const root = safeDirectory(runtimePath);
  const files = validatedFiles(inputFiles);
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const rootStat = fs.lstatSync(root);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) throw invalid();
  fs.chmodSync(root, 0o700);
  for (const file of files) {
    const destination = path.resolve(root, ...file.path.split('/'));
    if (destination === root || !destination.startsWith(`${root}${path.sep}`)) throw invalid();
    const parent = path.dirname(destination);
    fs.mkdirSync(parent, { recursive: true, mode: 0o700 });
    let current = parent;
    while (current !== root) {
      const stat = fs.lstatSync(current);
      if (!stat.isDirectory() || stat.isSymbolicLink()) throw invalid();
      fs.chmodSync(current, 0o700);
      current = path.dirname(current);
    }
    fs.writeFileSync(destination, file.data, { flag: 'wx', mode: 0o600 });
    fs.chmodSync(destination, 0o600);
  }
  return Object.freeze({ files: files.length });
}

export function sealNcmCliSnapshot(options = {}) {
  try {
    const runtimeId = checkedRuntimeId(options.runtimeId);
    const secret = checkedSecret(options.secret);
    const files = validatedFiles(options.files);
    const clock = typeof options.clock === 'function' ? options.clock : Date.now;
    const randomBytes = typeof options.randomBytes === 'function' ? options.randomBytes : crypto.randomBytes;
    const createdAt = Number(clock());
    if (!Number.isSafeInteger(createdAt) || createdAt < 0) throw invalid();
    const expiresAt = Number(options.expiresAt ?? createdAt + MAX_LIFETIME_MS);
    if (!Number.isSafeInteger(expiresAt) || expiresAt <= createdAt || expiresAt - createdAt > MAX_LIFETIME_MS) throw invalid();
    const salt = Buffer.from(randomBytes(SALT_BYTES));
    const iv = Buffer.from(randomBytes(IV_BYTES));
    if (salt.length !== SALT_BYTES || iv.length !== IV_BYTES) throw invalid();
    const plaintext = Buffer.from(JSON.stringify({
      version: 1,
      createdAt,
      expiresAt,
      files: files.map((file) => ({ path: file.path, data: file.data.toString('base64') })),
    }), 'utf8');
    if (plaintext.length > MAX_SNAPSHOT_BYTES) throw invalid();
    const cipher = crypto.createCipheriv('aes-256-gcm', deriveKey(secret, runtimeId, salt), iv);
    cipher.setAAD(associatedData(runtimeId));
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const tag = cipher.getAuthTag();
    const snapshot = Buffer.concat([MAGIC, salt, iv, tag, ciphertext]);
    if (snapshot.length > MAX_SNAPSHOT_BYTES) throw invalid();
    return snapshot;
  } catch (error) {
    if (error?.code === 'CLI_SNAPSHOT_INVALID') throw error;
    throw invalid();
  }
}

export function unsealNcmCliSnapshot(options = {}) {
  try {
    const runtimeId = checkedRuntimeId(options.runtimeId);
    const secret = checkedSecret(options.secret);
    const snapshot = Buffer.isBuffer(options.snapshot) ? options.snapshot : Buffer.from(options.snapshot || []);
    const headerBytes = MAGIC.length + SALT_BYTES + IV_BYTES + TAG_BYTES;
    if (snapshot.length <= headerBytes || snapshot.length > MAX_SNAPSHOT_BYTES) throw invalid();
    if (!snapshot.subarray(0, MAGIC.length).equals(MAGIC)) throw invalid();
    let offset = MAGIC.length;
    const salt = snapshot.subarray(offset, offset += SALT_BYTES);
    const iv = snapshot.subarray(offset, offset += IV_BYTES);
    const tag = snapshot.subarray(offset, offset += TAG_BYTES);
    const ciphertext = snapshot.subarray(offset);
    const decipher = crypto.createDecipheriv('aes-256-gcm', deriveKey(secret, runtimeId, salt), iv);
    decipher.setAAD(associatedData(runtimeId));
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    if (plaintext.length > MAX_SNAPSHOT_BYTES) throw invalid();
    const payload = JSON.parse(plaintext.toString('utf8'));
    if (!payload || Array.isArray(payload) || payload.version !== 1 || !Number.isSafeInteger(payload.createdAt) || payload.createdAt < 0
      || !Number.isSafeInteger(payload.expiresAt) || payload.expiresAt <= payload.createdAt
      || payload.expiresAt - payload.createdAt > MAX_LIFETIME_MS) {
      throw invalid();
    }
    const encodedFiles = Array.isArray(payload.files) ? payload.files : [];
    const files = validatedFiles(encodedFiles.map((file) => {
      if (!file || typeof file !== 'object' || Array.isArray(file) || typeof file.data !== 'string') throw invalid();
      if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(file.data)) throw invalid();
      return { path: file.path, data: Buffer.from(file.data, 'base64') };
    }));
    return Object.freeze({ version: 1, createdAt: payload.createdAt, expiresAt: payload.expiresAt, files });
  } catch (error) {
    if (error?.code === 'CLI_SNAPSHOT_INVALID') throw error;
    throw invalid();
  }
}
