'use strict';

// Builds the extension, then writes two archives to release/:
//   Daily-Music-<version>-chrome-web-store.zip   the package to upload (manifest.json at its root)
//   Daily-Music-Complete-Source.zip              this project, without dependencies or private files

const childProcess = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { extensionVersion } = require('./build-chrome-extension');

const root = path.resolve(__dirname, '..');
const extensionRoot = path.join(root, 'chrome-extension');
const releaseRoot = path.join(root, 'release');
const extensionArchive = path.join(releaseRoot, `Daily-Music-${extensionVersion}-chrome-web-store.zip`);
const sourceArchive = path.join(releaseRoot, 'Daily-Music-Complete-Source.zip');
const sourceFolder = 'Daily-Music-Complete-Source';
const fixedTimestamp = new Date('2000-01-01T00:00:00.000Z');

const excludedFolders = new Set(['.git', '.worktrees', '.vercel', '.cache', '.config', 'node_modules', 'coverage', 'tmp', 'output']);
const excludedRootFolders = new Set(['chrome-extension', 'release', 'dist']);
const excludedFiles = /^(?:\.DS_Store|Thumbs\.db|\.npmrc|\.netrc|\.env(?!\.example$).*|AuthKey_.*|apple-music-token\.js|.*(?:cookie|credentials|spotify-token).*\.json|\.[a-z-]*(?:cookie|token).*)$|\.(?:pem|p8|p12|key|crx|zip|log|tmp|mobileprovision)$/i;

function sourceInventory(folder = root) {
  return fs.readdirSync(folder, { withFileTypes: true })
    .sort((left, right) => left.name.localeCompare(right.name, 'en'))
    .flatMap((entry) => {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) {
        if (excludedFolders.has(entry.name) || (folder === root && excludedRootFolders.has(entry.name))) return [];
        return sourceInventory(full);
      }
      if (!entry.isFile() || excludedFiles.test(entry.name)) return [];
      return [path.relative(root, full).split(path.sep).join('/')];
    });
}

function walk(folder, base = folder) {
  return fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(folder, entry.name);
    return entry.isDirectory() ? walk(full, base) : [path.relative(base, full)];
  }).sort((left, right) => left.localeCompare(right, 'en'));
}

function zipFiles(from, files, archive, prefix = '') {
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'daily-music-release-'));
  try {
    for (const file of files) {
      const target = path.join(stage, prefix, file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(path.join(from, file), target);
      fs.utimesSync(target, fixedTimestamp, fixedTimestamp);
    }
    fs.rmSync(archive, { force: true });
    childProcess.execFileSync('zip', ['-X', '-D', '-q', '-@', archive], {
      cwd: stage,
      input: files.map((file) => path.join(prefix, file)).join('\n'),
    });
    childProcess.execFileSync('unzip', ['-tq', archive], { stdio: 'pipe' });
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
  const bytes = fs.readFileSync(archive);
  return { path: path.relative(root, archive), files: files.length, bytes: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex') };
}

// The SHA-256 of every packaged file, so anyone can check that this source builds the published package.
function recordChecksums(extension) {
  const files = Object.fromEntries(walk(extensionRoot).map((file) => [file.split(path.sep).join('/'), crypto.createHash('sha256').update(fs.readFileSync(path.join(extensionRoot, file))).digest('hex')]));
  const record = { version: extensionVersion, package: { name: path.basename(extensionArchive), bytes: extension.bytes, sha256: extension.sha256 }, knownDifferences: {}, files };
  fs.writeFileSync(path.join(root, 'release-checksums', `${extensionVersion}.json`), `${JSON.stringify(record, null, 2)}\n`);
}

function packageChromeRelease() {
  childProcess.execFileSync(process.execPath, [path.join(__dirname, 'build-chrome-extension.js')], { cwd: root, stdio: 'inherit' });
  fs.mkdirSync(releaseRoot, { recursive: true });
  const extension = zipFiles(extensionRoot, walk(extensionRoot), extensionArchive);
  recordChecksums(extension); // before the source archive, which includes the record
  const result = {
    version: extensionVersion,
    extension,
    source: zipFiles(root, sourceInventory(), sourceArchive, sourceFolder),
  };
  console.log(JSON.stringify(result, null, 2));
  return result;
}

if (require.main === module) packageChromeRelease();

module.exports = { extensionArchive, gitSourceInventory: sourceInventory, packageChromeRelease, sourceArchive, sourceInventory };
