'use strict';

// Compares chrome-extension/ (made by `npm run build:chrome`) with the SHA-256 of every file in the
// package published for this version. Any difference that is not explained in the record fails.

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const extensionRoot = path.join(root, 'chrome-extension');

function walk(folder, base = folder) {
  return fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(folder, entry.name);
    return entry.isDirectory() ? walk(full, base) : [path.relative(base, full).split(path.sep).join('/')];
  });
}

function verify() {
  const { version } = JSON.parse(fs.readFileSync(path.join(extensionRoot, 'manifest.json'), 'utf8'));
  const record = JSON.parse(fs.readFileSync(path.join(root, 'release-checksums', `${version}.json`), 'utf8'));
  const built = new Set(walk(extensionRoot));
  const problems = [];
  const explained = [];
  let identical = 0;
  for (const [file, expected] of Object.entries(record.files)) {
    if (!built.delete(file)) { problems.push(`missing: ${file}`); continue; }
    const actual = crypto.createHash('sha256').update(fs.readFileSync(path.join(extensionRoot, file))).digest('hex');
    const known = record.knownDifferences[file];
    if (actual === expected) identical += 1;
    else if (known && known.rebuiltSha256 === actual) explained.push(`${file}: ${known.reason}`);
    else problems.push(`different: ${file}`);
  }
  for (const file of built) problems.push(`unexpected: ${file}`);
  console.log(`${identical} of ${Object.keys(record.files).length} files are byte-identical to ${record.package.name}`);
  explained.forEach((line) => console.log(`explained difference: ${line}`));
  problems.forEach((line) => console.error(line));
  return problems.length === 0;
}

if (require.main === module && !verify()) process.exitCode = 1;

module.exports = { verify };
