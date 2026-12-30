'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');

const appRoot = path.resolve(__dirname, '..');
const captionRoot = path.join(appRoot, 'chrome-extension-src', 'captions');
const modelRoot = path.join(captionRoot, 'model');
const manifestPath = path.join(captionRoot, 'model-manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

function validateManifest() {
  if (!/^[a-f0-9]{40}$/.test(manifest.revision || '')) throw new Error('Caption model revision must be an immutable commit');
  if (!Array.isArray(manifest.files) || !manifest.files.length) throw new Error('Caption model manifest has no files');
  const seen = new Set();
  for (const item of manifest.files) {
    if (!item || typeof item.path !== 'string' || path.isAbsolute(item.path) || item.path.includes('..')) {
      throw new Error('Caption model manifest contains an unsafe path');
    }
    if (seen.has(item.path)) throw new Error(`Duplicate caption model file: ${item.path}`);
    if (!/^[a-f0-9]{64}$/.test(item.sha256 || '')) throw new Error(`Invalid caption model checksum: ${item.path}`);
    if (!Number.isSafeInteger(item.bytes) || item.bytes <= 0) throw new Error(`Invalid caption model size: ${item.path}`);
    seen.add(item.path);
  }
}

async function inspectFile(filePath) {
  const hash = crypto.createHash('sha256');
  let bytes = 0;
  await pipeline(
    fs.createReadStream(filePath),
    new Transform({
      transform(chunk, encoding, callback) {
        bytes += chunk.length;
        hash.update(chunk);
        callback(null, chunk);
      },
    }),
    new Transform({ transform(chunk, encoding, callback) { callback(); } }),
  );
  return { bytes, sha256: hash.digest('hex') };
}

async function download(item) {
  const destination = path.join(modelRoot, item.path);
  if (fs.existsSync(destination)) {
    const existing = await inspectFile(destination);
    if (existing.bytes === item.bytes && existing.sha256 === item.sha256) {
      process.stdout.write(`Verified ${item.path}\n`);
      return;
    }
  }

  fs.mkdirSync(path.dirname(destination), { recursive: true });
  const temporary = `${destination}.download-${process.pid}`;
  const encodedPath = item.path.split('/').map(encodeURIComponent).join('/');
  const url = `https://huggingface.co/${manifest.modelId}/resolve/${manifest.revision}/${encodedPath}`;
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok || !response.body) throw new Error(`Caption model download failed (${response.status}): ${item.path}`);

  const hash = crypto.createHash('sha256');
  let bytes = 0;
  const verifier = new Transform({
    transform(chunk, encoding, callback) {
      bytes += chunk.length;
      hash.update(chunk);
      callback(null, chunk);
    },
  });
  try {
    await pipeline(Readable.fromWeb(response.body), verifier, fs.createWriteStream(temporary, { flags: 'wx' }));
    const digest = hash.digest('hex');
    if (bytes !== item.bytes) throw new Error(`Caption model size mismatch: ${item.path}`);
    if (digest !== item.sha256) throw new Error(`Caption model checksum mismatch: ${item.path}`);
    fs.renameSync(temporary, destination);
    process.stdout.write(`Downloaded ${item.path} (${bytes} bytes)\n`);
  } catch (error) {
    fs.rmSync(temporary, { force: true });
    throw error;
  }
}

async function main() {
  validateManifest();
  for (const item of manifest.files) await download(item);
}

main().catch((error) => {
  process.stderr.write(`${error && error.stack || error}\n`);
  process.exitCode = 1;
});
