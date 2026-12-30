'use strict';
// Runs the built extension in real Chromium. Nothing here reaches the internet: Google Drive, Apple's
// player and LRCLIB are stand-ins on this computer. The extension's own files are used as built; the
// only additions are its published ID (so the Apple page accepts it) and, for Google, test-google.js,
// which replaces Chrome's sign-in window and sends Drive requests to the stand-in.
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const { createFakeDrive } = require('../fixtures/fake-google-drive.js');

const root = path.resolve(__dirname, '..', '..');
const built = path.join(root, 'chrome-extension');
const ID = 'ebedknclnfgfbfdbcefeaoebaaokffah';
const PAGE = `chrome-extension://${ID}/app/index.html`;
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'daily-music-browser-'));
process.on('exit', () => fs.rmSync(work, { recursive: true, force: true }));
let serial = 0;

// ---------- Google stand-in: one Drive, many computers ----------
async function startGoogle() {
  const drive = createFakeDrive();
  const people = new Map();
  let tokens = 0;
  const server = http.createServer(async (request, response) => {
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*, location, range', 'access-control-max-age': '600' };
    if (request.method === 'OPTIONS') { response.writeHead(204, cors); return response.end(); }
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const url = new URL(request.url, 'http://x');
    if (url.pathname === '/token') {
      const who = url.searchParams.get('who');
      const person = people.get(who) || people.set(who, { consented: false, token: '', asked: [] }).get(who);
      const interactive = url.searchParams.get('interactive') === '1';
      if (url.searchParams.has('forget')) { person.token = ''; response.writeHead(200, cors); return response.end('{}'); }
      person.asked.push(interactive);
      if (!person.consented && !interactive) { response.writeHead(403, cors); return response.end('{}'); }
      person.consented = true;
      if (!person.token) { person.token = `token-${++tokens}`; drive.tokens.add(person.token); }
      response.writeHead(200, { ...cors, 'content-type': 'application/json' });
      return response.end(JSON.stringify({ token: person.token }));
    }
    const abort = new AbortController();
    response.on('close', () => { if (!response.writableEnded) abort.abort(); });
    const bytes = Buffer.concat(chunks);
    const body = !bytes.length ? undefined : url.searchParams.has('upload_id') ? { arrayBuffer: async () => bytes } : bytes.toString();
    try {
      const answer = await drive.fetch(`https://www.googleapis.com${request.url}`, { method: request.method, headers: request.headers, body, signal: abort.signal });
      const payload = Buffer.from(await answer.arrayBuffer());
      response.writeHead(answer.status, { ...Object.fromEntries(answer.headers), ...cors });
      response.end(answer.status === 204 ? undefined : payload);
    } catch (_) { response.destroy(); }
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  server.unref();
  return { drive, people, origin: `http://127.0.0.1:${server.address().port}`, stop: () => { server.closeAllConnections(); server.close(); } };
}

// ---------- The extension under test ----------
function copyExtension(from = built, google = null) {
  const target = path.join(work, `extension-${++serial}`);
  fs.cpSync(from, target, { recursive: true });
  const manifestPath = path.join(target, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  manifest.key = JSON.parse(fs.readFileSync(path.join(root, 'chrome-extension-src/release-config.json'), 'utf8')).extensionPublicKey;
  fs.writeFileSync(manifestPath, JSON.stringify(manifest));
  if (google) {
    fs.writeFileSync(path.join(target, 'test-google.js'), `(function (global) {
      var origin = ${JSON.stringify(google.origin)}, who = ${JSON.stringify(google.who)}, real = global.fetch.bind(global);
      global.fetch = function (url, init) { return real(typeof url === 'string' ? url.replace('https://www.googleapis.com', origin) : url, init); };
      var ask = function (query) { return real(origin + '/token?who=' + who + query).then(function (r) { if (!r.ok) throw new Error('OAuth2 not granted or revoked.'); return r.json(); }); };
      global.chromeForTest = { runtime: chrome.runtime, identity: {
        getAuthToken: function (o) { return ask('&interactive=' + (o && o.interactive ? 1 : 0)); },
        removeCachedAuthToken: function () { return ask('&forget=1'); },
        clearAllCachedAuthTokens: function () { return ask('&forget=1'); }
      } };
    })(self);`);
    const worker = path.join(target, 'background.js');
    const source = fs.readFileSync(worker, 'utf8');
    const handover = /MineRadioGoogleBackgroundController\.create\(\{\s*chrome: chrome,/;
    if (!handover.test(source)) throw new Error('background.js no longer hands chrome to the Google controller');
    fs.writeFileSync(worker, `importScripts('test-google.js');\n${source.replace(handover, 'MineRadioGoogleBackgroundController.create({ chrome: chromeForTest,')}`);
    const page = path.join(target, 'app/index.html');
    fs.writeFileSync(page, fs.readFileSync(page, 'utf8').replace(/<head>/i, '<head>\n<script src="../test-google.js"></script>'));
  }
  return target;
}

// Chromium's own notes about software rendering, and sound starting late on a busy test machine.
const NOISE = /AUDIO_PLAY_TIMEOUT|GPU stall|AudioContext encountered|GroupMarkerNotSet|swiftshader/i;

async function open(options = {}) {
  const profile = options.profile || path.join(work, `profile-${++serial}`);
  const extension = options.extension || copyExtension(options.from, options.google && { origin: options.google.origin, who: options.who || profile });
  const net = { lyrics: options.lyrics || {}, lyricsAsked: [], hosts: new Set(), blocked: [], apple: true };
  const context = await chromium.launchPersistentContext(profile, {
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : { channel: 'chromium' }),
    headless: true, env: { ...process.env, LC_ALL: 'C.UTF-8' }, viewport: { width: 1440, height: 900 }, locale: options.locale,
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`, '--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--disable-features=WebGPU,WebGPUService', '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
  });
  await context.route((url) => /^https?:$/.test(url.protocol) && url.hostname !== '127.0.0.1', async (route) => {
    const url = new URL(route.request().url());
    net.hosts.add(url.hostname);
    const cors = { 'access-control-allow-origin': '*' };
    if (url.hostname === 'lrclib.net') {
      net.lyricsAsked.push(url);
      const track = url.searchParams.get('track_name') || url.searchParams.get('q') || '';
      const hit = Object.entries(net.lyrics).find(([name]) => track.includes(name));
      const row = hit && { trackName: hit[0], artistName: hit[1].artist, duration: hit[1].duration, instrumental: false, plainLyrics: hit[1].plain || '', syncedLyrics: hit[1].synced || null };
      if (url.pathname === '/api/get') return row ? route.fulfill({ json: row, headers: cors }) : route.fulfill({ status: 404, json: { code: 404 }, headers: cors });
      return route.fulfill({ json: row ? [row] : [], headers: cors });
    }
    if (net.apple && url.hostname === '349736934.github.io') {
      const name = url.pathname.split('/').pop();
      if (name === 'apple-music-token.js') return route.fulfill({ body: "window.DAILY_MUSIC_APPLE_TOKEN = 'test.test.test';", contentType: 'text/javascript' });
      if (['apple-music.html', 'apple-music.js'].includes(name)) return route.fulfill({ path: path.join(root, 'website', name) });
    }
    if (net.apple && url.pathname.endsWith('/musickit.js')) return route.fulfill({ path: path.join(__dirname, 'stand-in-musickit.js'), contentType: 'text/javascript' });
    net.blocked.push(url.href);
    return route.abort();
  });
  // Software 3D keeps the processor busy, so journeys that are not about the visuals draw 4 frames a second.
  if (options.calm) await context.addInitScript(() => { window.requestAnimationFrame = (work) => setTimeout(() => work(performance.now()), 250); window.cancelAnimationFrame = (id) => clearTimeout(id); });
  const errors = [];
  const newPage = async (wait = true) => {
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(`${options.who || ""} page: ${error.stack || error}`));
    page.on('console', (message) => { if (['error', 'warning'].includes(message.type()) && !NOISE.test(message.text())) errors.push(`${options.who || ""}${message.type()}: ${message.text()} ${message.location().url}`); });
    await page.goto(PAGE);
    if (wait) {
      // The intro ends by itself or with a click; versions before 1.6 wait for the click.
      const clicking = setInterval(() => { page.evaluate(() => { const intro = document.getElementById('splash'); if (intro && document.body.classList.contains('splash-active')) intro.click(); }).catch(() => {}); }, 3000);
      await page.waitForFunction(() => window.MineradioLocal && typeof setPreset === 'function' && !document.body.classList.contains('splash-active'), null, { timeout: 30000 }).finally(() => clearInterval(clicking));
      await page.evaluate(() => { if (typeof closeVisualGuide === 'function') closeVisualGuide(true); if (window.DailyMusicAutoFullscreen) DailyMusicAutoFullscreen.set(0); });
    }
    return page;
  };
  return { context, extension, profile, net, errors, newPage, close: () => context.close() };
}

// ---------- Songs ----------
// A made-up tune: kick, snare, hats and chords. `kind` changes the notes, so files differ.
function song(name, seconds = 20, kind = 0) {
  const rate = 22050, count = Math.floor(seconds * rate), data = Buffer.alloc(44 + count * 2);
  data.write('RIFF', 0); data.writeUInt32LE(36 + count * 2, 4); data.write('WAVEfmt ', 8); data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22);
  data.writeUInt32LE(rate, 24); data.writeUInt32LE(rate * 2, 28); data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34); data.write('data', 36); data.writeUInt32LE(count * 2, 40);
  const beat = 0.5, notes = [110, 131, 98, 123].map((note) => note * (1 + kind * 0.06));
  let noise = 12345 + kind;
  for (let i = 0; i < count; i += 1) {
    const t = i / rate, into = t % beat, note = notes[Math.floor(t / 2) % 4];
    noise = (noise * 1103515245 + 12345) & 0x7fffffff;
    const hiss = noise / 0x40000000 - 1;
    let level = 0.7 * Math.sin(2 * Math.PI * (50 + 60 * Math.exp(-into * 30)) * into) * Math.exp(-into * 9);
    if (Math.floor(t / beat) % 2) level += 0.25 * hiss * Math.exp(-into * 20);
    level += 0.08 * hiss * Math.exp(-(t % (beat / 2)) * 50);
    for (const ratio of [1, 2, 2.5, 3]) level += 0.05 * (2 * ((t * note * ratio) % 1) - 1);
    data.writeInt16LE(Math.max(-1, Math.min(1, level)) * 30000, 44 + i * 2);
  }
  const file = path.join(work, `${name}.wav`);
  fs.writeFileSync(file, data);
  return file;
}

async function importSongs(page, songs) {
  const agree = page.locator('.mineradio-local-consent button.primary');
  for (const file of songs) {
    await page.setInputFiles('#file-input', [file]);
    const name = path.basename(file, '.wav').split(' - ').pop();
    const deadline = Date.now() + 30000;
    while (!await page.evaluate(async (wanted) => (await MineradioLocal.listTracks(false)).tracks.some((row) => String(row.name || row.title).includes(wanted)), name)) {
      if (Date.now() > deadline) throw new Error(`${name} was not imported`);
      if (await agree.count()) await agree.first().click({ timeout: 2000 }).catch(() => {});
      await page.waitForTimeout(200);
    }
  }
}
// Answers the questions the app asks after a first import, without changing anything.
async function dismissQuestions(page) {
  await page.waitForTimeout(1500);
  for (let i = 0; i < 4; i += 1) {
    const no = page.getByRole('button', { name: /^(Not now|暂不|以后再说|稍后)$/ });
    if (!await no.count()) break;
    await no.first().click({ timeout: 2000 }).catch(() => {});
    await page.waitForTimeout(400);
  }
}

module.exports = { ID, PAGE, built, copyExtension, dismissQuestions, importSongs, open, root, song, startGoogle, work };
