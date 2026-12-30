'use strict';

// What must be true of every release: versions agree, permissions and network access are minimal,
// everything in the package has a licence, and the documents describe what the package does.

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const build = require('../scripts/build-chrome-extension');
const release = require('../scripts/package-chrome-release');

const root = path.resolve(__dirname, '..');
const packaged = path.join(root, 'chrome-extension');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const manifest = JSON.parse(read('chrome-extension/manifest.json'));
const version = JSON.parse(read('package.json')).version;

function walk(folder, base = folder) {
  return fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(folder, entry.name);
    return entry.isDirectory() ? walk(full, base) : [path.relative(base, full).split(path.sep).join('/')];
  });
}
const files = walk(packaged);
const text = (html) => html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]*>/g, ' ').replace(/&[a-z]+;/g, ' ').replace(/\s+/g, ' ');

test('every place that states the version agrees', () => {
  assert.equal(manifest.version, version);
  assert.equal(JSON.parse(read('chrome-extension-src/manifest.json')).version, version);
  assert.equal(JSON.parse(read('package-lock.json')).version, version);
  assert.match(read('chrome-extension-src/CHANGELOG.md'), new RegExp(`^# Changelog\\n+## ${version.replaceAll('.', '\\.')} `));
  for (const file of ['chrome-extension-src/google-sync/sync-schema.js', 'chrome-extension-src/google-sync/sync-merge.js']) assert.ok(read(file).includes(`appVersion: '${version}'`), file);
  for (const file of ['chrome-extension-src/privacy.html', 'chrome-extension-src/NOTICE.md', 'README.md', 'BUILDING.md']) assert.ok(read(file).includes(version), file);
  assert.ok(read('chrome-extension/provider-config.js').includes(version));
  assert.ok(read('chrome-extension/google-sync-config.js').includes(version));
  assert.equal(path.basename(release.extensionArchive), `Daily-Music-${version}-chrome-web-store.zip`);
  for (const file of ['chrome-extension-src/credits.js', 'chrome-extension-src/NOTICE.md']) {
    assert.ok(read(file).includes(`https://github.com/349736934/dailymusic/tree/chrome-v${version}`), `${file} must link to the source of this version`);
  }
});

test('the package asks for one permission and no website access', () => {
  assert.deepEqual(manifest.permissions, ['identity']);
  for (const key of ['host_permissions', 'optional_permissions', 'optional_host_permissions', 'content_scripts', 'externally_connectable', 'web_accessible_resources', 'key', 'update_url']) {
    assert.equal(manifest[key], undefined, key);
  }
  assert.deepEqual(manifest.oauth2.scopes, ['https://www.googleapis.com/auth/drive.appdata']);
  assert.equal(manifest.content_security_policy.extension_pages, "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'; frame-src 'self' https://349736934.github.io");
});

test('no script is loaded from the internet or built from text', () => {
  for (const file of files.filter((name) => /\.html$/.test(name))) {
    const html = fs.readFileSync(path.join(packaged, file), 'utf8');
    assert.doesNotMatch(html, /<(?:script|link)[^>]+(?:src|href)=["']?(?:https?:)?\/\//i, file);
    assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>\s*\S/i, file);
    assert.doesNotMatch(html, /\son[a-z]+\s*=\s*["']/i, file);
  }
  for (const file of files.filter((name) => /\.m?js$/.test(name))) {
    const source = fs.readFileSync(path.join(packaged, file), 'utf8');
    assert.doesNotMatch(source, /\bnew\s+Function\s*\(|\beval\s*\(/, file);
    assert.doesNotMatch(source, /importScripts\(\s*['"`]https?:|import\(\s*['"`]https?:/, file);
    assert.doesNotMatch(source, /cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com/, file);
  }
});

test('the package has no source maps, private files or credentials', () => {
  assert.deepEqual(files.filter((name) => /\.(?:map|pem|p8|p12|key|crx|zip|log|env)$|(?:^|\/)(?:\.|node_modules\/)|AuthKey|apple-music-token/i.test(name)), []);
  const secrets = /-----BEGIN [A-Z ]*PRIVATE KEY-----|client_secret["']?\s*[:=]\s*["'][^"']{8,}|\bGOCSPX-[\w-]{20,}|\bAIza[\w-]{30,}|\bya29\.[\w-]{20,}|\bgh[pousr]_\w{30,}|\beyJhbGciOi[\w-]+\.[\w-]+\.[\w-]+/;
  for (const file of files.filter((name) => /\.(?:m?js|json|html|css|md|txt)$/.test(name))) {
    assert.doesNotMatch(fs.readFileSync(path.join(packaged, file), 'utf8'), secrets, file);
  }
  assert.deepEqual(release.sourceInventory().filter((name) => /\.(?:pem|p8|p12|key|env|log|zip)$|(?:^|\/)(?:\.git|node_modules)\/|AuthKey|apple-music-token\.js$/i.test(name)), []);
});

test('parts whose licences did not fit are gone from the package and the source', () => {
  const gone = /sonic-(?:topography|workshop)-preset|vendor\/sonic-workshop|gsap|skull-decimation|mineradio-bridge/i;
  assert.deepEqual(files.filter((name) => gone.test(name)), []);
  assert.deepEqual(release.sourceInventory().filter((name) => gone.test(name)), []);
  for (const file of files.filter((name) => /\.(?:m?js|html|css)$/.test(name))) {
    const source = fs.readFileSync(path.join(packaged, file), 'utf8');
    assert.doesNotMatch(source, /\bgsap\.|GreenSock|_gsScope|yin-yizhen|Non-Commercial Learning/i, file);
    assert.doesNotMatch(source, /Wallpaper Engine[^\n]{0,40}CmzYa|MineradioSonic(?:Topography|Workshop)/, file);
  }
});

test('every bundled npm part and vendored file is listed with its licence text', () => {
  const list = read('THIRD_PARTY_LICENSES.md');
  const texts = Array.from(list.matchAll(/\]\((third-party-licenses\/[^)]+)\)/g), (match) => match[1]);
  assert.ok(texts.length >= 20);
  for (const file of new Set(texts)) {
    assert.ok(read(file).length > 200, file);
    assert.ok(files.includes(file), `${file} is not in the package`);
  }
  assert.deepEqual(fs.readdirSync(path.join(root, 'third-party-licenses')).filter((name) => !list.includes(name)), [], 'licence texts nobody uses');
  // Every npm package that ends up in the two bundles, as esbuild sees them.
  const { metafile } = require('esbuild').buildSync({
    entryPoints: ['chrome-extension-src/metadata-entry.js', 'chrome-extension-src/captions/worker-entry.js'],
    absWorkingDir: root, bundle: true, write: false, metafile: true, outdir: 'unused', platform: 'browser', format: 'iife', logLevel: 'silent',
  });
  const used = new Set(Object.values(metafile.outputs).flatMap((output) => Object.entries(output.inputs).filter(([, input]) => input.bytesInOutput > 0).map(([name]) => name)
    .filter((name) => name.includes('node_modules/')).map((name) => /^(?:@[^/]+\/)?[^/]+/.exec(name.split('node_modules/').pop())[0])));
  assert.ok(used.has('music-metadata') && used.has('@huggingface/transformers'));
  for (const name of used) assert.ok(list.includes(`[${name}]`), `${name} is bundled but not listed`);
  for (const file of Object.keys(metafile.inputs).filter((name) => name.includes('node_modules/'))) {
    const folder = /^.*node_modules\/(?:@[^/]+\/)?[^/]+/.exec(file)[0];
    const { name, version: installed } = JSON.parse(read(`${folder}/package.json`));
    if (name && used.has(name) && !name.startsWith('onnxruntime')) assert.ok(list.includes(`[${name}]`) && list.split('\n').some((line) => line.includes(`[${name}]`) && line.includes(`| ${installed} |`)), `${name} ${installed} is not the version listed`);
  }
  assert.deepEqual(files.filter((name) => name.startsWith('app/vendor/')).sort(), ['app/vendor/music-tempo.LICENCE', 'app/vendor/music-tempo.min.js', 'app/vendor/three.r128.min.js']);
  assert.match(read('chrome-extension/LICENSE'), /GNU GENERAL PUBLIC LICENSE\s+Version 3/);
});

test('the skull is made by the script that claims to make it', () => {
  // The whole model takes a minute to generate, so this checks its points against the solids they come from.
  const { upperSkull, lowerJaw } = require('../scripts/make-skull-points');
  const bytes = fs.readFileSync(path.join(root, 'public/assets/requiem-skull-points.bin'));
  const points = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  assert.equal(points.length % 5, 0);
  for (let i = 0; i < points.length; i += 5 * 97) {
    const solid = points[i + 3] >= 1.5 ? lowerJaw : upperSkull;
    assert.ok(Math.abs(solid(points[i], points[i + 1], points[i + 2])) < 0.006, `point ${i / 5} is not on the model`);
  }
});

test('services this edition does not offer stay switched off', () => {
  const sandbox = {};
  require('node:vm').runInNewContext(read('chrome-extension/provider-config.js'), sandbox);
  const { providers } = sandbox.MineRadioProviderConfig;
  for (const id of ['netease', 'spotify', 'qq', 'qishui']) {
    assert.ok(!providers[id].gatewayUrl && !providers[id].gatewayConfigured, `${id} has a server address`);
    assert.ok(!providers[id].optionalOriginPattern, id);
  }
  const shell = read('chrome-extension/apple/chrome-shell.js');
  for (const id of ['qishui', 'qq', 'kugou', 'spotify', 'netease']) assert.match(shell, new RegExp(`MineRadioAccountHiddenProviderIds = \\[[^\\]]*'${id}'`));
});

test('the privacy policy in the package says what the code does', () => {
  const policy = text(read('chrome-extension-src/privacy.html'));
  assert.equal(read('chrome-extension/privacy.html'), read('chrome-extension-src/privacy.html'));
  for (const statement of [
    /drive\.appdata/, /Limited Use/, /uploads automatically/, /about every ten minutes/, /asks you to agree/,
    /Signing out stops backup straight away in every Daily Music tab/, /remembers on your computer that you signed out/,
    /Delete hidden app data/, /MusicKit/, /349736934\.github\.io/, /LRCLIB/, /title, artist, album and length/,
    /not recorded, downloaded, backed up, or analyzed/, /a beat Daily Music makes up on your computer/, /Apple Music songs you play or have next in the queue are sent to LRCLIB/, /Made on your computer by a speech model included in the extension/,
    /no analytics, ads or tracking/, /does not sell data/, /not directed at children under 13/, /A349736934a@gmail\.com/,
  ]) assert.match(policy, statement);
  assert.match(policy, /only code loaded from the internet is Apple.s player and the page that holds it/);
  for (const word of ['identity permission', 'Google sign-in token', 'playback position', 'daily listening totals', 'custom backgrounds']) assert.ok(policy.includes(word), word);
});

test('all addresses the code can contact are the ones the policy names', () => {
  const allowed = new Set(['www.googleapis.com', 'lrclib.net', '349736934.github.io']);
  const contacted = new Set();
  for (const file of files.filter((name) => /\.js$/.test(name) && !/^(?:caption-|metadata|app\/vendor|original-runtime|local-only-adapter)/.test(name))) {
    const source = fs.readFileSync(path.join(packaged, file), 'utf8');
    for (const match of source.matchAll(/(?:fetch|fetchFn|request|open)\(\s*[`'"]https:\/\/([\w.-]+)/g)) contacted.add(match[1]);
    for (const match of source.matchAll(/(?:API|URL|BASE|ORIGIN|ENDPOINT|HOST|FILES|UPLOAD)\w*\s*=\s*[`'"]https:\/\/([\w.-]+)/g)) contacted.add(match[1]);
  }
  for (const host of contacted) assert.ok(allowed.has(host), `${host} is contacted but not declared`);
  assert.ok(contacted.has('lrclib.net'));
});

test('the source tree builds the package that is recorded for this version', (t) => {
  const file = path.join(root, 'release-checksums', `${version}.json`);
  if (!fs.existsSync(file)) return t.diagnostic('no record yet: package:chrome writes it');
  const record = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(Object.keys(record.files).sort(), files.slice().sort());
  for (const [name, expected] of Object.entries(record.files)) {
    assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(packaged, name))).digest('hex'), expected, name);
  }
  assert.equal(build.extensionVersion, version);
});
