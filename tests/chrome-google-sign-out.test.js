'use strict';
// Signing out must stop Google Drive sync completely: in this tab, in other tabs, in the worker,
// after a restart, and for answers that arrive late.
const assert = require('node:assert/strict');
const test = require('node:test');

const src = '../chrome-extension-src/google-sync/';
const schema = require(`${src}sync-schema.js`);
const merge = require(`${src}sync-merge.js`);
const runtimeModule = require(`${src}runtime.js`);
const controllerModule = require(`${src}background-controller.js`);
const driveClientModule = require(`${src}drive-client.js`);
const mediaModule = require(`${src}drive-media-client.js`);
const { createFakeDrive } = require('./fixtures/fake-google-drive.js');

const FP = (letter) => `fp1:${letter.repeat(64)}`;
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const settle = async (turns = 40) => { for (let index = 0; index < turns; index += 1) await new Promise((resolve) => setImmediate(resolve)); };

// Chrome with one signed-in Google account. Like the real one, it keeps renewing tokens silently
// after the first consent, whatever the extension's own state says.
function createBrowser(drive) {
  const browser = { drive, consented: false, tokenRequests: [], cleared: 0, saved: null, tabs: [], workerDown: false, holdToken: null, storage: new Map(), locks: createLocks() };
  let serial = 0;
  let cached = '';
  browser.identity = {
    async getAuthToken({ interactive, scopes }) {
      browser.tokenRequests.push({ interactive, scopes });
      if (browser.holdToken) await browser.holdToken;
      if (!browser.consented && !interactive) throw new Error('OAuth2 not granted or revoked.');
      browser.consented = true;
      if (!cached) { cached = `token-${++serial}`; drive.tokens.add(cached); }
      return { token: cached };
    },
    async removeCachedAuthToken({ token }) { if (token === cached) cached = ''; },
    async clearAllCachedAuthTokens() { browser.cleared += 1; cached = ''; },
  };
  browser.sessionStore = { load: async () => browser.saved, save: async (value) => { browser.saved = { ...value }; } };
  browser.startWorker = () => {
    browser.worker = controllerModule.create({
      chrome: { runtime: { id: 'ext', sendMessage: async (message) => { browser.tabs.forEach((tab) => tab.receive(message)); } }, identity: browser.identity },
      config: { enabled: true, clientConfigured: true },
      driveClient: driveClientModule.create({ fetch: drive.fetch }),
      sessionStore: browser.sessionStore,
    });
  };
  browser.startWorker();
  browser.openTab = (songs = [], options = {}) => openTab(browser, songs, options);
  return browser;
}

function createLocks() {
  let tail = Promise.resolve();
  return {
    waiting: 0,
    async request(_name, { signal }, work) {
      const before = tail;
      let release;
      tail = new Promise((resolve) => { release = resolve; });
      this.waiting += 1;
      try {
        await Promise.race([before, new Promise((_, reject) => signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))))]);
        return await work();
      } finally { this.waiting -= 1; before.then(release); }
    },
  };
}

function openTab(browser, songs, { channel = null } = {}) {
  const library = new Map(songs.map((letter) => [FP(letter), { fingerprint: FP(letter), title: `Song ${letter}`, updatedAt: 5, blob: new Blob([letter.repeat(600 * 1024)]) }]));
  const tab = { library, applied: 0, imported: [], states: [], timers: new Set(), listener: null };
  const local = {
    exportSyncState: async () => schema.exportSyncDocument({ library: [...library.values()].map(({ blob, ...song }) => ({ ...song, size: blob.size })), playlists: tab.playlists || [] }, { replicaId: `tab-${browser.tabs.length}`, exportedAt: 1 }),
    createSyncBackup: async () => 'backup',
    applySyncState: async () => { tab.applied += 1; },
    restoreSyncBackup: async () => {},
    listSyncAudio: async () => [...library.values()].map((song) => ({ id: song.fingerprint, fingerprint: song.fingerprint, name: song.title, mimeType: 'audio/mpeg', ext: 'mp3' })),
    readTrackAudio: async (id) => library.get(id).blob,
    importSyncedTrack: async (blob, entry, options) => { if (tab.beforeSave) await tab.beforeSave(); options.guard(); tab.imported.push(entry.fingerprint); return { ok: true }; },
    getDriveAudioMap: async () => ({}),
    setDriveAudioIds: async (changes) => { tab.savedIds = changes; },
  };
  tab.runtime = runtimeModule.create({
    chrome: { runtime: {
      id: 'ext',
      sendMessage: async (message) => {
        if (browser.workerDown) throw new Error('Could not establish connection. Receiving end does not exist.');
        return structuredClone(await browser.worker.handle(structuredClone(message), { id: 'ext', tab: { id: 1 } }));
      },
      onMessage: { addListener: (listener) => { tab.listener = listener; } },
    } },
    local, schema, merge, channel, locks: browser.locks,
    storage: { getItem: (key) => (browser.storage.has(key) ? browser.storage.get(key) : null), setItem: (key, value) => browser.storage.set(key, String(value)), removeItem: (key) => browser.storage.delete(key) },
    fetch: browser.drive.fetch, mediaClient: mediaModule, eventTarget: null,
    wait: async () => { await settle(2); },
    timers: {
      setTimeout: (work, ms) => { const timer = { work, ms }; tab.timers.add(timer); return timer; },
      clearTimeout: (timer) => tab.timers.delete(timer),
      setInterval: () => ({}), clearInterval: () => {},
    },
  });
  tab.runtime.subscribe((state) => tab.states.push(state));
  tab.receive = (message) => tab.listener(structuredClone(message), { id: 'ext' });
  tab.runTimers = () => { const due = [...tab.timers]; tab.timers.clear(); due.forEach((timer) => timer.work()); return due.length; };
  browser.tabs.push(tab);
  return tab;
}

async function signedIn(songs, options) {
  const drive = createFakeDrive();
  const browser = createBrowser(drive);
  const tab = browser.openTab(songs, options);
  await tab.runtime.initialize();
  await tab.runtime.signIn();
  tab.timers.clear();
  return { drive, browser, tab };
}

const nothingAfter = async ({ drive, browser, tab }, from, tokens) => {
  tab.runTimers();
  await settle();
  assert.deepEqual(drive.log.slice(from).map((entry) => entry.line), [], 'no request to Google after sign-out');
  assert.equal(browser.tokenRequests.length, tokens, 'no token request after sign-out');
  const state = tab.runtime.getState();
  assert.equal(state.signedIn, false);
  assert.equal(state.status, 'signed_out');
  assert.equal(state.progress, null);
};

test('a normal sync still backs up the library and only uses the app-data scope', async () => {
  const { drive, browser, tab } = await signedIn(['a', 'b']);
  await tab.runtime.syncNow();
  assert.equal(tab.runtime.getState().status, 'success');
  assert.equal(drive.audio().length, 2);
  assert.equal(drive.document().library.length, 2);
  assert.ok(browser.tokenRequests.every((request) => JSON.stringify(request.scopes) === JSON.stringify([SCOPE])));
  assert.equal(browser.tokenRequests.filter((request) => request.interactive).length, 1);
});

// The held request is the one in progress at the moment of signing out.
for (const [name, held] of [
  ['reading the backup', /^GET \/drive\/v3\/files$/],
  ['creating the backup file', /^POST \/drive\/v3\/files$/],
  ['writing the backup', /^PATCH /],
  ['starting a song upload', /^POST \/upload\//],
  ['uploading a song', /^PUT /],
]) {
  test(`signing out while ${name} stops everything that would follow`, async () => {
    const world = await signedIn(['a', 'b', 'c']);
    const hold = world.drive.hold(held);
    const running = world.tab.runtime.syncNow();
    const outcome = assert.rejects(running, (error) => error.code === 'GOOGLE_SYNC_CANCELLED');
    await hold.reached;
    const requests = world.drive.log.length;
    const tokens = world.browser.tokenRequests.length;
    const signOut = world.tab.runtime.signOut();
    assert.equal(world.tab.runtime.getState().signedIn, false, 'signed out at once, not when the request ends');
    hold.release();
    await signOut;
    await outcome;
    await nothingAfter(world, requests, tokens);
    assert.equal(world.tab.savedIds, undefined);
  });
}

test('signing out during a restore saves no further song and restores no account state', async () => {
  const { drive, browser, tab } = await signedIn(['a', 'b']);
  await tab.runtime.syncNow();
  await tab.runtime.signOut();
  const other = browser.openTab([]);
  await other.runtime.initialize();
  await other.runtime.signIn();
  other.timers.clear();
  const hold = drive.hold(/^GET \/drive\/v3\/files\/audio-/);
  const outcome = assert.rejects(other.runtime.syncNow(), (error) => error.code === 'GOOGLE_SYNC_CANCELLED');
  await hold.reached;
  const requests = drive.log.length;
  const tokens = browser.tokenRequests.length;
  const signOut = other.runtime.signOut();
  hold.release();
  await signOut;
  await outcome;
  assert.deepEqual(other.imported, []);
  assert.equal(drive.audio().length, 2, 'the backup itself is untouched');
  await nothingAfter({ drive, browser, tab: other }, requests, tokens);
});

test('a song that finished downloading is not saved if the account was signed out meanwhile', async () => {
  const { browser, tab } = await signedIn(['a']);
  await tab.runtime.syncNow();
  const other = browser.openTab([]);
  await other.runtime.initialize();
  let reached;
  const saving = new Promise((resolve) => { reached = resolve; });
  let go;
  other.beforeSave = () => { reached(); return new Promise((resolve) => { go = resolve; }); };
  const outcome = assert.rejects(other.runtime.syncNow(), (error) => error.code === 'GOOGLE_SYNC_CANCELLED');
  await saving;
  const signOut = other.runtime.signOut();
  go();
  await signOut;
  await outcome;
  assert.deepEqual(other.imported, []);
});

test('signing out while deleted songs are being removed stops the deletions', async () => {
  const { drive, browser, tab } = await signedIn(['a', 'b', 'c']);
  await tab.runtime.syncNow();
  const document = drive.document();
  document.tombstones = document.library.map((song) => ({ fingerprint: song.fingerprint, deletedAt: 9, updatedAt: 9 }));
  document.library = [];
  [...drive.files.values()].find((file) => file.name === 'mineradio-local-state-v1.json').body = JSON.stringify(document);
  tab.library.clear();
  const hold = drive.hold(/^DELETE /);
  const outcome = assert.rejects(tab.runtime.syncNow(), (error) => error.code === 'GOOGLE_SYNC_CANCELLED');
  await hold.reached;
  const requests = drive.log.length;
  const tokens = browser.tokenRequests.length;
  const signOut = tab.runtime.signOut();
  hold.release();
  await signOut;
  await outcome;
  assert.equal(drive.audio().length, 3);
  await nothingAfter({ drive, browser, tab }, requests, tokens);
});

test('signing out in one tab stops a sync running in another tab', async () => {
  const { drive, browser, tab } = await signedIn(['a', 'b']);
  const second = browser.openTab(['c', 'd']);
  await second.runtime.initialize();
  assert.equal(second.runtime.getState().signedIn, true);
  const hold = drive.hold(/^PUT /);
  const outcome = assert.rejects(second.runtime.syncNow(), (error) => error.code === 'GOOGLE_SYNC_CANCELLED');
  await hold.reached;
  const requests = drive.log.length;
  const tokens = browser.tokenRequests.length;
  await tab.runtime.signOut();
  hold.release();
  await outcome;
  await nothingAfter({ drive, browser, tab: second }, requests, tokens);
});

test('a tab waiting for its turn to sync gives up on sign-out', async () => {
  const { drive, browser, tab } = await signedIn(['a']);
  const second = browser.openTab(['b']);
  await second.runtime.initialize();
  const hold = drive.hold(/^GET \/drive\/v3\/files$/);
  const first = assert.rejects(tab.runtime.syncNow(), (error) => error.code === 'GOOGLE_SYNC_CANCELLED');
  await hold.reached;
  const waiting = assert.rejects(second.runtime.syncNow(), (error) => error.code === 'GOOGLE_SYNC_CANCELLED');
  await settle();
  assert.equal(drive.log.filter((entry) => entry.line === 'GET /drive/v3/files').length, 1, 'one tab syncs at a time');
  const requests = drive.log.length;
  await second.runtime.signOut();
  hold.release();
  await Promise.all([first, waiting]);
  assert.equal(drive.log.length, requests);
});

test('Chrome renewing tokens silently does not sign the person back in after a restart', async () => {
  const { drive, browser, tab } = await signedIn(['a']);
  await tab.runtime.syncNow();
  await tab.runtime.signOut();
  assert.equal(browser.cleared > 0, true);
  const requests = drive.log.length;
  const tokens = browser.tokenRequests.length;
  browser.startWorker(); // Chrome stopped the worker, or the browser was restarted
  browser.tabs = [];
  const reopened = browser.openTab(['a']);
  await reopened.runtime.initialize();
  reopened.runtime.startAutoSync();
  await nothingAfter({ drive, browser, tab: reopened }, requests, tokens);
  // Without the page's own note the worker still remembers.
  browser.storage.clear();
  browser.startWorker();
  const again = browser.openTab(['a']);
  await again.runtime.initialize();
  await nothingAfter({ drive, browser, tab: again }, requests, tokens);
});

test('a sign-out the worker never received is finished at the next start', async () => {
  const { drive, browser, tab } = await signedIn(['a']);
  await tab.runtime.syncNow();
  browser.workerDown = true;
  await tab.runtime.signOut();
  assert.equal(tab.runtime.getState().status, 'signed_out');
  browser.workerDown = false;
  const requests = drive.log.length;
  const tokens = browser.tokenRequests.length;
  const reopened = browser.openTab(['a']);
  await reopened.runtime.initialize();
  await nothingAfter({ drive, browser, tab: reopened }, requests, tokens);
  assert.equal(browser.saved.signedOut, true);
});

test('signing out offline works and does not retry later', async () => {
  const world = await signedIn(['a']);
  world.drive.offline = true;
  world.tab.runtime.startAutoSync();
  await assert.rejects(world.tab.runtime.syncNow(), (error) => error.code === 'GOOGLE_SYNC_NETWORK_ERROR');
  assert.equal(world.tab.runtime.getState().status, 'offline');
  assert.ok(world.tab.timers.size > 0, 'a retry was planned');
  await world.tab.runtime.signOut();
  assert.equal(world.tab.timers.size, 0, 'the retry is gone');
  world.drive.offline = false;
  await nothingAfter(world, world.drive.log.length, world.browser.tokenRequests.length);
  world.tab.runtime.stopAutoSync();
});

test('retries that are waiting between attempts end with the sign-out', async () => {
  const world = await signedIn(['a']);
  world.drive.fail = (line) => (line.startsWith('POST /upload/') ? new Response('{}', { status: 503 }) : null);
  const outcome = assert.rejects(world.tab.runtime.syncNow(), (error) => error.code === 'GOOGLE_SYNC_CANCELLED');
  while (!world.drive.log.some((entry) => entry.line.startsWith('POST /upload/'))) await settle(1);
  const signOut = world.tab.runtime.signOut();
  const requests = world.drive.log.length;
  const tokens = world.browser.tokenRequests.length;
  await signOut;
  await outcome;
  await nothingAfter(world, requests, tokens);
});

test('a queued second sync does not start after sign-out', async () => {
  const world = await signedIn(['a']);
  const hold = world.drive.hold(/^GET \/drive\/v3\/files$/);
  const first = world.tab.runtime.syncNow();
  const outcome = assert.rejects(first, (error) => error.code === 'GOOGLE_SYNC_CANCELLED');
  await hold.reached;
  world.tab.runtime.syncNow().catch(() => {}); // asks for another run afterwards
  world.tab.runtime.requestSync('library', 0);
  const requests = world.drive.log.length;
  const tokens = world.browser.tokenRequests.length;
  const signOut = world.tab.runtime.signOut();
  hold.release();
  await signOut;
  await outcome;
  await nothingAfter(world, requests, tokens);
  assert.equal(world.tab.runtime.requestSync('library', 0), false);
});

test('a token that arrives after sign-out is thrown away', async () => {
  const world = await signedIn(['a']);
  let give;
  world.browser.holdToken = new Promise((resolve) => { give = resolve; });
  const outcome = assert.rejects(world.tab.runtime.syncNow(), (error) => error.code === 'GOOGLE_SYNC_CANCELLED');
  await settle();
  const requests = world.drive.log.length;
  const tokens = world.browser.tokenRequests.length;
  const signOut = world.tab.runtime.signOut();
  give();
  await signOut;
  await outcome;
  await nothingAfter(world, requests, tokens);
});

test('a late "signed in" answer cannot undo a sign-out', async () => {
  const drive = createFakeDrive();
  const browser = createBrowser(drive);
  browser.consented = true;
  const tab = browser.openTab(['a']);
  await tab.runtime.initialize();
  assert.equal(tab.runtime.getState().signedIn, true);
  let give;
  browser.holdToken = new Promise((resolve) => { give = resolve; });
  const refresh = tab.runtime.initialize();
  await settle();
  const signOut = tab.runtime.signOut();
  give();
  await Promise.all([refresh, signOut]);
  assert.equal(tab.runtime.getState().signedIn, false);
  assert.equal(browser.saved.signedOut, true);
});

test('signing out while Google’s sign-in window is open wins', async () => {
  const drive = createFakeDrive();
  const browser = createBrowser(drive);
  const tab = browser.openTab(['a']);
  await tab.runtime.initialize();
  let give;
  browser.holdToken = new Promise((resolve) => { give = resolve; });
  const signIn = tab.runtime.signIn();
  await settle();
  await tab.runtime.signOut();
  give();
  await signIn;
  await settle();
  assert.equal(tab.runtime.getState().signedIn, false);
  assert.equal(browser.saved.signedOut, true);
  assert.equal(drive.log.length, 0);
});

test('signing in again starts a clean session, also in the other tabs', async () => {
  const { drive, browser, tab } = await signedIn(['a']);
  const second = browser.openTab([]);
  await second.runtime.initialize();
  const hold = drive.hold(/^PUT /);
  const old = assert.rejects(tab.runtime.syncNow(), (error) => error.code === 'GOOGLE_SYNC_CANCELLED');
  await hold.reached;
  await tab.runtime.signOut();
  await old;
  assert.equal(second.runtime.getState().signedIn, false);
  await tab.runtime.signIn();
  await settle();
  assert.equal(second.runtime.getState().signedIn, true, 'the other tab follows');
  tab.timers.clear();
  await tab.runtime.syncNow();
  assert.equal(tab.runtime.getState().status, 'success');
  assert.equal(drive.audio().length, 1, 'the interrupted song was uploaded once');
});

test('the worker refuses requests from an earlier session', async () => {
  const { browser, tab } = await signedIn(['a']);
  const before = browser.saved.epoch;
  const ask = (message) => browser.worker.handle(message, { id: 'ext' });
  assert.equal((await ask({ type: 'google:media-token', epoch: before })).ok, true);
  await tab.runtime.signOut();
  for (const type of ['google:read-sync', 'google:write-sync', 'google:media-token']) {
    assert.equal((await ask({ type, epoch: before, document: {} })).error.code, 'GOOGLE_AUTH_REQUIRED');
  }
  await tab.runtime.signIn();
  assert.ok(browser.saved.epoch > before);
  for (const type of ['google:read-sync', 'google:write-sync', 'google:media-token']) {
    assert.equal((await ask({ type, epoch: before, document: {} })).error.code, 'GOOGLE_SYNC_CANCELLED');
    assert.equal((await ask({ type, document: {} })).error.code, 'GOOGLE_SYNC_CANCELLED');
  }
});

test('people already signed in with 1.6.1 stay signed in after updating', async () => {
  const drive = createFakeDrive();
  const browser = createBrowser(drive);
  browser.consented = true; // no saved session yet, as after an update
  const tab = browser.openTab(['a']);
  const state = await tab.runtime.initialize();
  assert.equal(state.signedIn, true);
  await tab.runtime.syncNow();
  assert.equal(drive.audio().length, 1);
});

test('a worker that lost its session number does not leave the tab stuck or signed out', async () => {
  const { drive, browser, tab } = await signedIn(['a']);
  browser.saved = { epoch: browser.saved.epoch + 5000, signedOut: false };
  browser.startWorker();
  await assert.rejects(tab.runtime.syncNow(), (error) => error.code === 'GOOGLE_SYNC_CANCELLED');
  await settle();
  assert.equal(tab.runtime.getState().signedIn, true);
  tab.timers.clear();
  await tab.runtime.syncNow();
  assert.equal(drive.audio().length, 1);
});

test('messages between tabs are ignored; only the worker can change the account state', async () => {
  const { tab } = await signedIn(['a']);
  tab.listener({ type: 'google:session', signedIn: false }, { id: 'ext', tab: { id: 7 } });
  tab.listener({ type: 'google:session', signedIn: false }, { id: 'another-extension' });
  assert.equal(tab.runtime.getState().signedIn, true);
});

test('a song deleted on another computer while this one is uploading it leaves no copy in Drive', async () => {
  const { drive, tab } = await signedIn(['a', 'b']);
  await tab.runtime.syncNow();
  const copyOfB = () => drive.audio().find((file) => file.appProperties.fingerprint === FP('b') || JSON.stringify(file.appProperties).includes('b'.repeat(40)));
  drive.files.delete(copyOfB().id);
  const hold = drive.hold(/^POST \/upload\/drive\/v3\/files$/);
  const running = tab.runtime.syncNow();
  await hold.reached;
  const stored = [...drive.files.values()].find((file) => file.name === 'mineradio-local-state-v1.json');
  const document = JSON.parse(stored.body);
  document.library = document.library.filter((song) => song.fingerprint !== FP('b'));
  document.tombstones = [{ fingerprint: FP('b'), deletedAt: 9, updatedAt: 9 }];
  stored.body = JSON.stringify(document);
  hold.release();
  await running;
  assert.deepEqual(drive.document().library.map((song) => song.fingerprint), [FP('a')]);
  assert.equal(drive.audio().length, 1);
  assert.equal(copyOfB(), undefined);
});
