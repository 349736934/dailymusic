import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { del as blobDel, get as blobGet, head as blobHead, list as blobList, put as blobPut } from '@vercel/blob';
import { createGateway } from './app.js';
import { loadConfig } from './config.js';
import { createNcmCliBlobState } from './ncm-cli-blob-state.js';
import { createNcmCliRunner } from './ncm-cli-runner.js';
import { createNcmCliState } from './ncm-cli-state.js';
import { createNcmCliTransport } from './ncm-cli-transport.js';
import { createNeteaseClient } from './netease-client.js';

const MAX_ADAPTER_BODY_BYTES = 16 * 1024;
const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_NCM_CLI_EXECUTABLE = path.resolve(MODULE_DIR, '../node_modules/@music163/ncm-cli/dist/index.js');
const DEFAULT_VERCEL_STATE_ROOT = path.join(os.tmpdir(), 'daily-music-ncm-cli-vercel');
const DEFAULT_BLOB_ADAPTER = Object.freeze({ del: blobDel, get: blobGet, head: blobHead, list: blobList, put: blobPut });

export function resolveDefaultNcmCliExecutable() {
  return DEFAULT_NCM_CLI_EXECUTABLE;
}

export function resolveDefaultNcmCliIdentity(options = {}) {
  const packageRoot = path.resolve(MODULE_DIR, '../node_modules/@music163/ncm-cli');
  const manifest = JSON.parse(fs.readFileSync(path.join(packageRoot, 'package.json'), 'utf8'));
  const declaredBin = path.resolve(packageRoot, String(manifest.bin?.['ncm-cli'] || ''));
  const lookup = String(options.pathValue ?? process.env.PATH ?? '').split(path.delimiter)
    .filter(Boolean).map((entry) => path.resolve(entry, 'ncm-cli')).find((entry) => {
      try { return fs.statSync(entry).isFile(); } catch { return false; }
    });
  return Object.freeze({
    packageName: manifest.name === '@music163/ncm-cli' ? manifest.name : 'unknown',
    packageVersion: /^\d+\.\d+\.\d+$/.test(manifest.version) ? manifest.version : 'unknown',
    packageBinMatch: declaredBin === DEFAULT_NCM_CLI_EXECUTABLE,
    invocation: 'absolute-package-bin',
    nodeVersion: process.version,
    pathLookupFound: !!lookup,
    pathLookupMatchesPackageBin: !!lookup && fs.realpathSync(lookup) === fs.realpathSync(DEFAULT_NCM_CLI_EXECUTABLE),
  });
}

export function deriveNcmCliDeviceId(secretValue, installationTokenValue) {
  const secret = String(secretValue || '');
  const installationToken = String(installationTokenValue || '');
  if (Buffer.byteLength(secret) < 32 || Buffer.byteLength(secret) > 4096) {
    throw new TypeError('The NetEase device secret is invalid');
  }
  if (!/^[A-Za-z0-9_-]{43}$/.test(installationToken)) {
    throw new TypeError('The NetEase installation token is invalid');
  }
  const digest = crypto.createHmac('sha256', secret)
    .update('daily-music:netease-device:v1\0', 'utf8')
    .update(installationToken, 'ascii')
    .digest('hex');
  return `ncmcli_${digest.slice(0, 24)}`;
}

async function requestBody(request) {
  if (request.method === 'GET' || request.method === 'HEAD') return undefined;
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > MAX_ADAPTER_BODY_BYTES) throw new Error('REQUEST_TOO_LARGE');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function requestHeaders(incoming) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(incoming.headers)) {
    if (Array.isArray(value)) value.forEach((item) => headers.append(name, item));
    else if (value != null) headers.set(name, value);
  }
  return headers;
}

async function sendResponse(outgoing, response) {
  outgoing.statusCode = response.status;
  for (const [name, value] of response.headers) outgoing.setHeader(name, value);
  const body = Buffer.from(await response.arrayBuffer());
  outgoing.end(body);
}

export function startNodeServer(options = {}) {
  const host = options.host || '127.0.0.1';
  const port = Number.isSafeInteger(Number(options.port)) ? Number(options.port) : 8787;
  if (typeof options.handle !== 'function') throw new TypeError('A Fetch-compatible handle function is required');

  const server = http.createServer(async (incoming, outgoing) => {
    try {
      const body = await requestBody(incoming);
      const request = new Request(`http://gateway.local${incoming.url || '/'}`, {
        method: incoming.method,
        headers: requestHeaders(incoming),
        body,
      });
      await sendResponse(outgoing, await options.handle(request));
    } catch {
      outgoing.statusCode = 500;
      outgoing.setHeader('content-type', 'application/json; charset=utf-8');
      outgoing.setHeader('cache-control', 'no-store');
      outgoing.end(JSON.stringify({ ok: false, error: { code: 'INTERNAL_ERROR', message: 'The gateway could not complete the request', retryable: false } }));
    }
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      resolve(server);
    });
  });
}

export function createProductionGateway(env = process.env, options = {}) {
  const executable = path.resolve(String(options.executable || DEFAULT_NCM_CLI_EXECUTABLE));
  const runtimeName = String(env.NETEASE_CLI_RUNTIME || '');
  const serverless = !!String(env.VERCEL || env.VERCEL_ENV || '').trim();
  const persistentRequested = runtimeName === 'persistent' && !serverless;
  const blobCredentialAvailable = !!String(env.BLOB_READ_WRITE_TOKEN || '').trim()
    || (serverless && !!String(env.BLOB_STORE_ID || '').trim());
  const blob = options.blob || DEFAULT_BLOB_ADAPTER;
  const blobAdapterAvailable = options.blobAvailable !== false
    && blob && ['get', 'head', 'put', 'del', 'list'].every((name) => typeof blob[name] === 'function');
  const blobRequested = runtimeName === 'vercel-blob' && serverless && blobCredentialAvailable && blobAdapterAvailable;
  const executableAvailable = fs.existsSync(executable) && fs.statSync(executable).isFile();
  const runtimeAvailable = executableAvailable && (persistentRequested || blobRequested);
  const officialCapabilities = { authentication: runtimeAvailable };
  const config = loadConfig(env, {
    mode: env.NODE_ENV === 'development' ? 'development' : 'production',
    officialCapabilities,
    runtimeAvailable,
  });
  let transport = {};
  if (config.authEnabled) {
    const secrets = config.readServerSecrets();
    const runtime = config.readRuntimeConfig();
    const stateRoot = runtime.runtime === 'vercel-blob'
      ? path.resolve(String(options.stateRoot || DEFAULT_VERCEL_STATE_ROOT))
      : runtime.stateDir;
    const state = runtime.runtime === 'vercel-blob'
      ? createNcmCliBlobState({ root: stateRoot, secret: secrets.sessionSecret, blob })
      : createNcmCliState({ root: stateRoot });
    const runner = createNcmCliRunner({ executable, stateRoot });
    transport = createNcmCliTransport({
      runner,
      state,
      appId: secrets.appId,
      privateKey: secrets.privateKey,
      runtimeIdentity: executable === DEFAULT_NCM_CLI_EXECUTABLE ? resolveDefaultNcmCliIdentity() : null,
      deviceIdForInstallation: (installationToken) => deriveNcmCliDeviceId(secrets.sessionSecret, installationToken),
    });
  }
  const client = createNeteaseClient({ capabilities: officialCapabilities, transport });
  return createGateway({ config, client });
}

async function main() {
  const gateway = createProductionGateway(process.env);
  const server = await startNodeServer({
    host: process.env.HOST || '127.0.0.1',
    port: Number(process.env.PORT || 8787),
    handle: gateway.handle,
  });
  const address = server.address();
  process.stdout.write(`MineRadio NetEase gateway listening on ${address.address}:${address.port}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    process.stderr.write(`MineRadio NetEase gateway failed to start: ${error?.code || 'STARTUP_ERROR'}\n`);
    process.exitCode = 1;
  });
}
