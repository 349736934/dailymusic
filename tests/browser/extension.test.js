'use strict';
// The built extension in real Chromium: npm run test:browser
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { ID, built, copyExtension, dismissQuestions, importSongs, open, root, song, startGoogle } = require('./harness.js');

const version = JSON.parse(fs.readFileSync(path.join(built, 'manifest.json'), 'utf8')).version;
const options = { timeout: 150000 };
const tracks = (page) => page.evaluate(async () => (await MineradioLocal.listTracks(false)).tracks.map((row) => row.name || row.title).sort());
const playlists = (page) => page.evaluate(async () => Promise.all((await MineradioLocal.listPlaylists()).map(async (row) => [row.name, (await MineradioLocal.getPlaylist(row.id)).tracks.map((item) => item.name || item.title).sort()])));
const play = async (page, name) => {
  await page.evaluate((wanted) => { const index = playQueue.findIndex((item) => String(item.name).includes(wanted)); playQueueAt(index); }, name);
  await page.waitForFunction(() => !audio.paused && audio.currentTime > 0.3, null, { timeout: 20000 });
};
const signInGoogle = async (page) => {
  await page.evaluate(() => { MineRadioAccountUI.open(); return MineRadioAccountUI.connectProvider('google'); });
  await page.locator('[data-account-action="google-sign-in"]').click({ timeout: 8000 });
  const agree = page.locator('button[data-google-consent="accept"]'); // asked once per computer
  const deadline = Date.now() + 30000;
  while (!await page.evaluate(() => MineRadioGoogleSync.getState().signedIn === true)) {
    if (Date.now() > deadline) throw new Error(`not signed in: ${JSON.stringify(await page.evaluate(() => MineRadioGoogleSync.getState()))}`);
    if (await agree.count()) await agree.click({ timeout: 2000 }).catch(() => {});
    await page.waitForTimeout(200);
  }
  await page.evaluate(() => MineRadioAccountUI.close());
};
const syncNow = (page) => page.evaluate(async () => { await MineRadioGoogleSync.syncNow(); return MineRadioGoogleSync.getState(); });
// A sync that was already running when something changed finishes first; the change goes with the next one.
const syncUntil = async (page, done) => {
  for (let turn = 0; turn < 6; turn += 1) { await syncNow(page); if (await done()) return; await page.waitForTimeout(700); }
  assert.fail('the change did not arrive after six syncs');
};

test('opens in English and Chinese without errors, with the right name and version', options, async () => {
  for (const [locale, wanted] of [['en-US', 'Account'], ['zh-CN', '账号|账户|帐']]) {
    const app = await open({ locale });
    try {
      const page = await app.newPage();
      await page.evaluate((id) => MineRadioI18n.setLocale(id), locale);
      await page.waitForTimeout(800);
      assert.equal(await page.evaluate(() => chrome.runtime.id), ID);
      assert.equal(await page.evaluate(() => chrome.runtime.getManifest().version), version);
      assert.match(await page.locator('#mineradio-account-entry').innerText(), new RegExp(wanted));
      const left = await page.evaluate((chinese) => [...document.querySelectorAll('button,label,h1,h2,h3,strong,small')].filter((e) => e.checkVisibility() && !e.children.length).map((e) => e.textContent.trim())
        .filter((text) => text && (chinese ? /^[A-Z][a-z]+(?: [a-z]+){2,}$/.test(text) : /[\u4e00-\u9fff]/.test(text) && text !== '中文')), locale === 'zh-CN');
      assert.deepEqual(left, [], `${locale}: words in the other language`);
      assert.deepEqual(app.errors, []);
      assert.deepEqual([...app.net.hosts], [], 'nothing is contacted before the person asks for it');
    } finally { await app.close(); }
  }
});

test('imports songs after consent, plays them, and keeps them after a restart', options, async () => {
  let app = await open({ calm: true });
  const first = song('Test Band - Alpha', 20, 0), second = song('测试乐队 - 晴朗', 20, 1);
  try {
    const page = await app.newPage();
    await page.setInputFiles('#file-input', [first]);
    await page.locator('.mineradio-local-consent').waitFor({ timeout: 5000 });
    assert.equal((await tracks(page)).length, 0, 'nothing is stored before the person agrees');
    await page.locator('.mineradio-local-consent button.primary').click();
    await page.waitForFunction(async () => (await MineradioLocal.listTracks(false)).tracks.length === 1);
    await importSongs(page, [second]);
    await dismissQuestions(page);
    await play(page, 'Alpha');
    const heard = await page.evaluate(async () => { let most = 0; for (let i = 0; i < 20; i += 1) { await new Promise((r) => setTimeout(r, 100)); most = Math.max(most, ...frequencyData); } return most; });
    assert.ok(heard > 60, 'the visuals receive the sound');
    await page.evaluate(() => { nextTrack(); });
    await page.waitForFunction(() => String(playQueue[currentIdx].name).includes('晴朗') && !audio.paused, null, { timeout: 20000 });
    await page.evaluate(() => { audio.currentTime = 8; });
    await page.waitForFunction(() => audio.currentTime >= 8 && !audio.seeking);
    await page.evaluate(() => { togglePlay(); });
    await page.waitForFunction(() => audio.paused);
    await page.fill('#search-input', '晴朗');
    await page.locator('.mineradio-main-search-result').first().waitFor({ timeout: 8000 });
    assert.deepEqual(app.errors, []);
    assert.deepEqual([...app.net.hosts], []);
  } finally { await app.close(); }
  app = await open({ profile: app.profile, extension: app.extension, calm: true });
  try {
    const page = await app.newPage();
    assert.deepEqual(await tracks(page), ['Alpha', '晴朗']);
    await page.evaluate(async () => { const all = (await MineradioLocal.listTracks(false)).tracks; const row = all.find((item) => (item.name || item.title) === 'Alpha'); await MineradioLocal.deleteTrack(String(row.localFileId || row.id).replace(/^local:/, '')); });
    assert.deepEqual(await tracks(page), ['晴朗']);
    assert.deepEqual(app.errors, []);
  } finally { await app.close(); }
});

test('pause works however soon after a song starts, and play resumes from there', options, async () => {
  const app = await open({ calm: true });
  try {
    const page = await app.newPage();
    await importSongs(page, [song('A - First', 20, 12), song('B - Second', 20, 13)]);
    await dismissQuestions(page);
    await play(page, 'First');
    const results = await page.evaluate(async () => {
      const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), out = [];
      for (const delay of [0, 120, 500, 1500, 2500]) {
        nextTrack();
        for (let i = 0; i < 500 && (audio.paused || audio.currentTime < 0.02); i += 1) await wait(10);
        await wait(delay);
        togglePlay();
        await wait(3500);
        const stopped = audio.paused, at = audio.currentTime;
        togglePlay();
        await wait(1500);
        out.push([delay, stopped, !audio.paused && audio.currentTime > at && audio.volume > 0.05]);
      }
      return out;
    });
    assert.deepEqual(results, [0, 120, 500, 1500, 2500].map((delay) => [delay, true, true]));
    assert.deepEqual(app.errors, []);
  } finally { await app.close(); }
});

test('playlists can be made, filled, renamed and deleted', options, async () => {
  const app = await open({ calm: true });
  try {
    const page = await app.newPage();
    await importSongs(page, [song('A - One', 5, 2), song('B - Two', 5, 3)]);
    await dismissQuestions(page);
    await page.evaluate(async () => {
      const made = await MineradioLocal.createPlaylist('Road 旅行');
      const id = made.id;
      for (const row of (await MineradioLocal.listTracks(false)).tracks) await MineradioLocal.addTrackToPlaylist(id, String(row.localFileId || row.id).replace(/^local:/, ''));
      window.__list = id;
    });
    assert.deepEqual(await playlists(page), [['Road 旅行', ['One', 'Two']]]);
    await page.evaluate(() => { togglePlaylistPanel(true); document.getElementById('tab-pl').click(); });
    await page.getByText('Road 旅行').first().waitFor({ timeout: 8000 });
    await page.evaluate(() => MineradioLocal.updatePlaylist(__list, { name: 'Trip' }));
    assert.equal((await playlists(page))[0][0], 'Trip');
    await page.evaluate(() => MineradioLocal.deletePlaylist(__list));
    assert.deepEqual(await playlists(page), []);
    assert.deepEqual(app.errors, []);
  } finally { await app.close(); }
});

test('all nine visuals and the Christmas Galaxy draw, react and free their memory', options, async () => {
  const app = await open();
  try {
    const page = await app.newPage();
    await importSongs(page, [song('Test Band - Loud', 60, 0)]);
    await dismissQuestions(page);
    await play(page, 'Loud');
    const looks = new Set();
    for (let preset = 0; preset < 9; preset += 1) {
      await page.evaluate((index) => setPreset(index), preset);
      await page.waitForTimeout(3500);
      const picture = await page.screenshot({ type: 'png' });
      assert.ok(picture.length > 60000, `preset ${preset} is blank (${picture.length} bytes)`);
      looks.add(picture.length);
      if (process.env.SCREENSHOTS) fs.writeFileSync(path.join(process.env.SCREENSHOTS, `visual-${preset}.png`), picture);
    }
    assert.ok(looks.size >= 8);
    assert.equal(await page.locator('#pulse-grid-layer canvas').count(), 1);
    const memory = await page.evaluate(async () => {
      const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      setPreset(0); await wait(2500);
      const before = { ...renderer.info.memory };
      for (let round = 0; round < 6; round += 1) for (const preset of [7, 8, 6, 0]) { setPreset(preset); await wait(700); }
      await wait(2500);
      // The drawing loop removes it, and that loop is slow without a graphics card.
      let waited = 2500;
      while (document.querySelector('#pulse-grid-layer') && waited < 20000) { await wait(250); waited += 250; }
      return { waited, before, after: { ...renderer.info.memory }, layers: document.querySelectorAll('#pulse-grid-layer').length, terrain: !!scene.getObjectByName('sound-terrain') };
    });
    if (process.env.SCREENSHOTS) console.error('Pulse Grid gone after', memory.waited, 'ms');
    assert.equal(memory.layers, 0, 'Pulse Grid leaves the page when another visual is chosen');
    assert.equal(memory.terrain, false);
    assert.ok(memory.after.geometries <= memory.before.geometries + 3, JSON.stringify(memory));
    assert.ok(memory.after.textures <= memory.before.textures + 4, JSON.stringify(memory));
    assert.deepEqual(app.errors, []);
  } finally { await app.close(); }
});

test('artwork inside a music file colours the visuals and shows in the player bar', options, async () => {
  const app = await open({ calm: true });
  try {
    const page = await app.newPage();
    await page.setInputFiles('#file-input', [path.join(root, 'tests/fixtures/tags/song.mp3')]);
    await page.locator('.mineradio-local-consent button.primary').click();
    await page.waitForFunction(() => /^url\("blob:/.test(document.getElementById('control-cover').style.backgroundImage), null, { timeout: 15000 });
    await page.waitForFunction(() => uniforms.uHasCover.value === 1 && coverPickerCanvas, null, { timeout: 15000 });
    const [red, green, blue] = await page.evaluate(() => [...coverPickerCanvas.getContext('2d').getImageData(20, 20, 1, 1).data]);
    assert.ok(red > 200 && green > 120 && green < 200 && blue < 60, `the orange cover, not ${red},${green},${blue}`);
    assert.equal(await page.locator('.control-title .tag-source').count(), 1);
    assert.equal(await page.locator('#quality-control').isVisible(), false);
    assert.deepEqual(app.errors, []);
  } finally { await app.close(); }
});

test('looks saved with the old visuals still open', options, async () => {
  const app = await open();
  try {
    const page = await app.newPage();
    const result = await page.evaluate(() => {
      const answers = [setPreset('sonic-topography', { silent: true }), fx.preset, setPreset('sonic-workshop', { silent: true }), fx.preset];
      fx.sonicGroundAmplitude = 77; fx.sonicWorkshopAudioIntensity = 2;
      return answers.concat(fx.sonicGroundAmplitude, fx.sonicWorkshopAudioIntensity);
    });
    assert.deepEqual(result, [true, 7, true, 8, 77, 2]);
    await page.waitForTimeout(1500);
    assert.deepEqual(app.errors, []);
  } finally { await app.close(); }
});

test('online lyrics are asked for only after a yes, and shown in time', options, async () => {
  const synced = Array.from({ length: 10 }, (_, i) => `[00:${String(i * 2).padStart(2, '0')}.00]timed line ${i}`).join('\n');
  const app = await open({ calm: true, lyrics: { Verse: { artist: 'Singer', duration: 20, synced } } });
  try {
    const page = await app.newPage();
    await importSongs(page, [song('Singer - Verse', 20, 4)]);
    await play(page, 'Verse');
    await page.locator('#dm-lyrics-offer').waitFor({ timeout: 10000 });
    assert.equal(app.net.lyricsAsked.length, 0);
    await page.locator('[data-lyrics-offer="yes"]').click();
    await page.waitForFunction(() => lyricsLines.some((line) => /timed line 3/.test(line.text)), null, { timeout: 15000 });
    const sent = [...new Set(app.net.lyricsAsked.flatMap((url) => [...url.searchParams.keys()]))].sort();
    assert.ok(sent.every((key) => ['album_name', 'artist_name', 'duration', 'q', 'track_name'].includes(key)), String(sent));
    assert.deepEqual([...app.net.hosts], ['lrclib.net']);
    await page.evaluate(() => MineRadioLrclib.setEnabled(false));
    const asked = app.net.lyricsAsked.length;
    await importSongs(page, [song('Singer - Other', 10, 5)]);
    await play(page, 'Other');
    await page.waitForTimeout(3000);
    assert.equal(app.net.lyricsAsked.length, asked, 'nothing is sent once lyrics are off');
    assert.deepEqual(app.errors, []);
  } finally { await app.close(); }
});

test('lyrics found online stay, although captions started first and finish later', options, async () => {
  const synced = ['real one', 'real two', 'real three'].map((text, i) => `[00:${String(1 + i * 5).padStart(2, '0')}.00]${text}`).join('\n');
  const app = await open({ calm: true, lyrics: { english: { artist: '', duration: 3, synced } } });
  try {
    const page = await app.newPage();
    await page.setInputFiles('#file-input', [path.join(root, 'tests/fixtures/captions/english.wav')]);
    await page.locator('.mineradio-local-consent button.primary').click();
    await page.waitForFunction(() => currentLocalSong && ['model-loading', 'generating', 'working'].includes(currentLocalSong.captionStatus), null, { timeout: 20000 });
    await page.locator('[data-lyrics-offer="yes"]').click({ timeout: 20000 });
    await page.waitForFunction(() => lyricsLines.some((line) => line.text === 'real two'), null, { timeout: 15000 });
    for (let i = 0; i < 25; i += 1) {
      await page.waitForTimeout(1000);
      assert.ok(await page.evaluate(() => !lyricsLines.some((line) => /automatic captions/i.test(line.text))), `replaced after ${i} seconds`);
    }
    assert.equal(await page.evaluate(() => lyricsLines.some((line) => line.text === 'real two')), true);
    assert.deepEqual(app.errors, []);
  } finally { await app.close(); }
});

test('captions for English and Mandarin speech are made on the computer, without the network', { timeout: 420000 }, async () => {
  const app = await open({ calm: true });
  try {
    const page = await app.newPage();
    // Both files last three seconds, so the queue keeps going round while the captions are made.
    for (const file of ['english.wav', 'mandarin.wav']) {
      await page.setInputFiles('#file-input', [path.join(root, 'tests/fixtures/captions', file)]);
      await page.locator('.mineradio-local-consent button.primary').click({ timeout: 4000 }).catch(() => {});
      await page.waitForFunction((name) => playQueue.some((item) => item.localPath === name), file, { timeout: 30000 });
      const caption = await page.evaluate(async (name) => {
        const track = playQueue.find((item) => item.localPath === name);
        for (let i = 0; i < 90; i += 1) {
          if (i % 30 === 0 && currentLocalSong !== track) { playQueueAt(playQueue.indexOf(track)); playMode = 'single'; }
          const row = await desktopWindow.requestLocalMusicCaptions(track.localFileId, { generation: trackSwitchToken });
          if (row && row.status === 'complete') return row.lyric;
          await new Promise((resolve) => setTimeout(resolve, 2000));
        }
        return '';
      }, file);
      assert.match(caption, /^\[\d\d:\d\d/m, file);
      assert.match(caption.replace(/\[[^\]]*\]/g, ''), file === 'english.wav' ? /private automatic captions/i : /[\u4e00-\u9fff]{2,}/);
      if (process.env.SHOW) console.log(file, caption);
    }
    assert.deepEqual([...app.net.hosts], []);
    assert.deepEqual(app.errors, []);
  } finally { await app.close(); }
});

test('Google backup: songs, details, playlists and deletions reach a second computer', options, async () => {
  const google = await startGoogle();
  const home = await open({ calm: true, google, who: 'home' });
  const work = await open({ calm: true, google, who: 'work' });
  try {
    const a = await home.newPage(), b = await work.newPage();
    await importSongs(a, [song('Artist - North', 8, 6), song('Artist - South', 8, 7)]);
    await dismissQuestions(a);
    await a.evaluate(async () => {
      const { id } = await MineradioLocal.createPlaylist('Compass');
      for (const row of (await MineradioLocal.listTracks(false)).tracks) await MineradioLocal.addTrackToPlaylist(id, String(row.localFileId || row.id).replace(/^local:/, ''));
    });
    assert.equal(google.drive.log.length, 0, 'nothing is uploaded before signing in');
    await signInGoogle(a);
    await syncNow(a);
    assert.equal(google.drive.audio().length, 2);
    const stored = JSON.stringify(google.drive.document());
    assert.doesNotMatch(stored, /\.wav"|C:\\\\|\/tmp\/|token-/, 'no file names, paths or tokens in the backup');

    await signInGoogle(b);
    await syncNow(b);
    assert.deepEqual(await tracks(b), ['North', 'South']);
    assert.deepEqual(await playlists(b), [['Compass', ['North', 'South']]]);
    await syncNow(b);
    await b.waitForTimeout(500);
    await play(b, 'North').catch(async () => { await b.evaluate(async () => { playQueue.push(...(await MineradioLocal.listTracks(false)).tracks); }); await play(b, 'North'); });

    // The second computer's first sync must not empty the playlist on the first.
    await syncNow(a);
    assert.deepEqual(await playlists(a), [['Compass', ['North', 'South']]]);
    // Deleting a song and the playlist reaches the other computer and stays deleted.
    await a.evaluate(async () => {
      const row = (await MineradioLocal.listTracks(false)).tracks.find((item) => (item.name || item.title) === 'South');
      deleteMineRadioLibraryTrack(row);
    });
    await a.locator('.library-delete-confirm-btn').click();
    await a.waitForFunction(async () => (await MineradioLocal.listTracks(false)).tracks.length === 1);
    const queued = (page) => page.evaluate(() => playQueue.map((item) => item.name));
    assert.ok((await queued(b)).includes('South'));
    await syncUntil(a, () => google.drive.audio().length === 1);
    await syncUntil(b, async () => (await tracks(b)).length === 1);
    assert.deepEqual(await tracks(b), ['North']);
    // The one loaded in the player may finish first.
    await b.waitForFunction(() => !playQueue.some((item, index) => item.name === 'South' && index !== currentIdx));
    assert.deepEqual(await playlists(b), [['Compass', ['North']]]);
    assert.equal(google.drive.audio().length, 1);
    await b.evaluate(async () => { await MineradioLocal.deletePlaylist((await MineradioLocal.listPlaylists())[0].id); });
    await syncUntil(b, () => google.drive.document().playlists.every((list) => list.deletedAt));
    await syncUntil(a, async () => !(await playlists(a)).length);
    await syncNow(b); await syncNow(a);
    assert.deepEqual(await playlists(a), []);
    assert.deepEqual(await playlists(b), []);
    assert.deepEqual(home.errors.concat(work.errors), []);
    assert.deepEqual([...home.net.hosts, ...work.net.hosts], []);
  } finally { await home.close(); await work.close(); google.stop(); }
});

test('Google sign-out stops an upload under way, in every tab, and lasts through a restart', options, async () => {
  const google = await startGoogle();
  let app = await open({ calm: true, google, who: 'leaver' });
  try {
    const page = await app.newPage();
    await importSongs(page, [song('Artist - East', 30, 8), song('Artist - West', 30, 9)]);
    await dismissQuestions(page);
    const other = await app.newPage();
    const hold = google.drive.hold(/^PUT|^POST \/upload/);
    await signInGoogle(page);
    await page.evaluate(() => { MineRadioGoogleSync.syncNow().catch(() => {}); });
    await hold.reached;
    await other.waitForFunction(() => MineRadioGoogleSync.getState().signedIn === true, null, { timeout: 10000 });
    await other.evaluate(() => MineRadioGoogleSync.signOut());
    hold.release();
    await page.waitForFunction(() => MineRadioGoogleSync.getState().signedIn === false, null, { timeout: 10000 });
    const requests = google.drive.log.length, asked = google.people.get('leaver').asked.length;
    await page.evaluate(() => { window.dispatchEvent(new Event('mineradio:local-library-changed')); document.dispatchEvent(new Event('visibilitychange')); });
    await page.waitForTimeout(6000);
    assert.equal(google.drive.log.length, requests, 'no Drive request after signing out');
    assert.equal(google.people.get('leaver').asked.length, asked, 'no new token is asked for');
    assert.equal(google.drive.audio().length, 0);
    for (const tab of [page, other]) assert.equal(await tab.evaluate(() => MineRadioGoogleSync.getState().signedIn), false);
    assert.equal((await tracks(page)).length, 2, 'the songs on this computer stay');
    await app.close();
    app = await open({ profile: app.profile, extension: app.extension, calm: true, google, who: 'leaver' });
    const later = await app.newPage();
    await later.evaluate(() => MineRadioAccountUI.open());
    await later.waitForTimeout(4000);
    assert.equal(await later.evaluate(() => MineRadioGoogleSync.getState().signedIn), false);
    assert.equal(google.people.get('leaver').asked.length, asked);
    await later.evaluate(() => MineRadioAccountUI.close());
    await signInGoogle(later);
    await syncNow(later);
    assert.equal(google.drive.audio().length, 2, 'signing in again backs everything up');
    assert.deepEqual(app.errors, []);
  } finally { await app.close(); google.stop(); }
});

test('Apple Music: nothing loads before consent; sign in, search, play, control and sign out', options, async () => {
  const sung = Array.from({ length: 100 }, (_, i) => `[${String(Math.floor(i / 30)).padStart(2, '0')}:${String(i * 2 % 60).padStart(2, '0')}.00]第${i}句`).join('\n');
  const app = await open({ lyrics: { 晴天: { artist: '周杰伦', duration: 200, synced: sung } } });
  try {
    const page = await app.newPage();
    assert.equal(await page.locator('iframe').count(), 0);
    await page.click('#mineradio-account-entry');
    await page.click('#mineradio-account-modal [data-login-provider="apple-music"]');
    await page.locator('[data-apple-consent="accept"]').waitFor();
    assert.deepEqual([...app.net.hosts], [], 'nothing is contacted while the notice is open');
    await page.click('[data-apple-consent="accept"]');
    await page.waitForFunction(() => document.getElementById('dm-apple-music-frame'));
    const frame = await (await page.waitForSelector('#dm-apple-music-frame')).contentFrame();
    await frame.locator('#go').click();
    await page.waitForFunction(() => DailyMusicAppleMusic && document.querySelector('.am-modal,[data-account-summary-provider="apple-music"]'), null, { timeout: 15000 });
    await page.waitForTimeout(1500);
    // The frame is another website to the page, and forged messages are ignored.
    assert.equal(await page.evaluate(() => { try { return !!document.getElementById('dm-apple-music-frame').contentWindow.document; } catch (error) { return error.name; } }), 'SecurityError');
    const before = await page.evaluate(() => JSON.stringify([!audio || audio.paused, currentIdx]));
    await page.evaluate(() => window.postMessage({ dailyMusic: 1, event: 'appleMusic.playback', payload: { id: 'x', status: 'playing', time: 99 } }, '*'));
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => JSON.stringify([!audio || audio.paused, currentIdx])), before);

    await page.evaluate(() => { DailyMusicAppleMusic.close(); MineRadioAccountUI.close(); });
    await page.fill('#search-input', '晴天');
    await page.locator('.apple-music-source .mineradio-main-search-track').first().waitFor({ timeout: 10000 });
    await page.evaluate(() => document.querySelector('.apple-music-source .mineradio-main-search-track').click());
    await page.waitForFunction(() => playQueue[currentIdx] && playQueue[currentIdx].type === 'apple-music' && !audio.paused, null, { timeout: 15000 });
    const calls = () => frame.evaluate(() => window.__mk.map((entry) => entry[0]));
    await page.waitForTimeout(1500);
    assert.ok((await calls()).includes('play'));
    // The visuals run on the made-up beat: the picture is shown and the spectrum rises and falls.
    const shown = (selector) => page.evaluate((id) => { const node = document.querySelector(id); return !!node && getComputedStyle(node).display !== 'none'; }, selector);
    const bass = (count) => page.evaluate(async (samples) => {
      const seen = [];
      for (let i = 0; i < samples; i++) { analyser.getByteFrequencyData(frequencyData); seen.push(frequencyData[2]); await new Promise((next) => setTimeout(next, 50)); }
      return { low: Math.min(...seen), high: Math.max(...seen) };
    }, count);
    assert.equal(await shown('#canvas-container'), true, 'the visuals are shown');
    assert.equal(await shown('#fx-fab'), true, 'the Visuals button is shown');
    const moving = await bass(100);
    assert.ok(moving.high > 90 && moving.high - moving.low > 45, `the made-up beat moves: ${JSON.stringify(moving)}`);
    assert.ok(await page.evaluate(() => { analyser.getByteTimeDomainData(timeDomainData); return timeDomainData.some((value) => value !== 128); }));
    if (process.env.SCREENSHOTS) await page.screenshot({ path: path.join(process.env.SCREENSHOTS, 'apple-music-visuals.png') });
    // The switch in the Apple Music panel gives a plain player.
    const flip = () => page.evaluate(() => { DailyMusicAppleMusic.open(); const box = document.getElementById('am-visuals-toggle'); box.click(); const on = box.checked; DailyMusicAppleMusic.close(); return on; });
    assert.equal(await flip(), false);
    assert.equal(await shown('#canvas-container'), false);
    assert.equal((await bass(5)).high, 0, 'switched off: Apple Music is silent to the visuals');
    assert.equal(await flip(), true);
    assert.equal(await shown('#canvas-container'), true);
    // Lyrics are asked for only after a yes, then follow Apple's clock.
    assert.equal(app.net.lyricsAsked.length, 0, 'no name is sent before online lyrics are on');
    await page.locator('[data-lyrics-offer="yes"]').click({ timeout: 15000 });
    await page.waitForFunction(() => lyricsLines.some((line) => /第3句/.test(line.text)), null, { timeout: 15000 });
    assert.ok(app.net.lyricsAsked.every((url) => ['album_name', 'artist_name', 'duration', 'q', 'track_name'].some((key) => url.searchParams.has(key)) && !url.searchParams.has('id')));
    const gap = async () => {
      // Both clocks with the moment they were read, because a busy page answers late.
      const [[mine, at], [apples, when]] = await Promise.all([page.evaluate(() => [audio.currentTime, Date.now()]), frame.evaluate(() => [MusicKit.getInstance().currentPlaybackTime, Date.now()])]);
      return Math.abs((mine - at / 1000) - (apples - when / 1000));
    };
    for (let i = 0; i < 5; i += 1) { await page.waitForTimeout(700); const off = await gap(); if (process.env.SCREENSHOTS) console.error("GAP", off.toFixed(3)); assert.ok(off < 0.8, `the lyrics clock is ${off} s off Apple's`); }
    await page.waitForFunction(() => { const line = lyricsLines.filter((item) => item.t <= audio.currentTime).pop(); return stageLyrics.currentPayload && line && String(stageLyrics.currentPayload.text).includes(line.text); }, null, { timeout: 15000 });
    if (process.env.SCREENSHOTS) await page.screenshot({ path: path.join(process.env.SCREENSHOTS, 'apple-music-lyrics.png') });
    assert.equal(await page.evaluate(() => MineradioLocal && playQueue[currentIdx].lyricSource), 'lrclib');
    await page.evaluate(() => { togglePlay(); });
    await frame.waitForFunction(() => window.__mk.some((entry) => entry[0] === 'pause'), null, { timeout: 5000, polling: 100 }); // hidden frame: no animation frames
    assert.equal(await page.evaluate(() => audio.paused), true);
    assert.equal((await bass(5)).high, 0, 'paused: no beat');
    await page.evaluate(() => { audio.currentTime = 60; }); await page.waitForTimeout(800);
    assert.ok((await calls()).includes('seek'));

    await page.evaluate(() => { togglePlaylistPanel(true); document.getElementById('tab-pl').click(); });
    await page.waitForTimeout(1500);
    const cards = await page.locator('.amb-pl-card').count();
    if (cards) { await page.evaluate(() => document.querySelector('.amb-pl-card').click()); await page.waitForTimeout(1200); }
    await page.evaluate(() => DailyMusicNative.call('appleMusic.signOut'));
    await page.waitForFunction(() => !document.getElementById('dm-apple-music-frame'), null, { timeout: 15000 });
    await page.reload();
    await page.waitForTimeout(4000);
    assert.equal(await page.locator('#dm-apple-music-frame').count(), 0, 'signed out: the frame does not come back');
    assert.deepEqual(app.net.blocked.filter((url) => !/mzstatic\.com/.test(url)), []);
    assert.deepEqual(app.errors.filter((line) => !/ERR_FAILED/.test(line)), []);
  } finally { await app.close(); }
});

test('lyrics files: with their song, for a song already in the library, and in any encoding', options, async () => {
  const app = await open({ calm: true });
  try {
    const page = await app.newPage();
    const file = (name, base64) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(base64, 'base64') });
    const has = (text) => page.waitForFunction((wanted) => lyricsLines.some((line) => line.text.includes(wanted)), text, { timeout: 15000 });
    await importSongs(page, [song('Band - Library', 20, 6)]);
    await play(page, 'Library');
    // "[00:01.00]窗外下着雨 / [00:05.00]我想你的时候" in GBK, chosen by itself while the song plays.
    await page.setInputFiles('#file-input', [file('Band - Library.lrc', 'WzAwOjAxLjAwXbSwzeLPwtfF0+oKWzAwOjA1LjAwXc7Sz+vE47XEyrG68g==')]);
    await has('窗外下着雨');
    // A song and its lyrics picked together, with word times.
    const pair = song('Band - Pair', 20, 7);
    await page.setInputFiles('#file-input', [{ name: 'Band - Pair.wav', mimeType: 'audio/wav', buffer: fs.readFileSync(pair) }, file('band - pair.LRC', Buffer.from('[00:01.00]<00:01.00>Hello <00:01.50>there\n[00:04.00]Second line').toString('base64'))]);
    await page.waitForFunction(async () => (await MineradioLocal.listTracks(false)).tracks.some((row) => String(row.name || row.title).includes('Pair')), null, { timeout: 20000 });
    await play(page, 'Pair');
    await has('Hello there');
    assert.equal(await page.evaluate(() => lyricsLines[0].words.length), 2);
    // Still there after a restart.
    await page.reload();
    await page.waitForFunction(() => window.MineradioLocal && typeof setPreset === 'function' && !document.body.classList.contains('splash-active'), null, { timeout: 40000 });
    await play(page, 'Library');
    await has('我想你的时候');
    assert.deepEqual([...app.net.hosts], [], 'nothing is sent anywhere');
    assert.deepEqual(app.errors, []);
  } finally { await app.close(); }
});

// OLD_EXTENSIONS: folders with earlier versions, unzipped, separated by ":".
for (const old of String(process.env.OLD_EXTENSIONS || '').split(':').filter(Boolean)) {
  const from = JSON.parse(fs.readFileSync(path.join(old, 'manifest.json'), 'utf8')).version;
  test(`updating from ${from} keeps songs, playlists, settings and the saved look`, options, async () => {
    const extension = copyExtension(old);
    let app = await open({ extension, calm: true });
    let saved;
    try {
      const page = await app.newPage();
      await importSongs(page, [song('Old Band - Keep', 10, 10), song('Old Band - Safe', 10, 11)]);
      await dismissQuestions(page);
      await page.evaluate(async () => {
        const made = await MineradioLocal.createPlaylist('Before');
        const { id } = made;
        for (const row of (await MineradioLocal.listTracks(false)).tracks) await MineradioLocal.addTrackToPlaylist(id, String(row.localFileId || row.id).replace(/^local:/, ''));
        MineRadioI18n.setLocale('zh-CN');
        setPreset(8);
        for (const [id, value] of [['fx-sonicweaudio', 2.1], ['fx-sonicamp', 71]]) {
          const slider = document.getElementById(id);
          slider.value = value;
          slider.dispatchEvent(new Event('input', { bubbles: true }));
          slider.dispatchEvent(new Event('change', { bubbles: true }));
        }
      });
      await page.waitForTimeout(3000);
      saved = await page.evaluate(() => ({ lang: MineRadioI18n.getLocale(), preset: fx.preset }));
      assert.deepEqual(saved, { lang: 'zh-CN', preset: 8 });
    } finally { await app.close(); }
    // Chrome updates in place: same ID, same folder, new files.
    for (const name of fs.readdirSync(extension)) fs.rmSync(path.join(extension, name), { recursive: true, force: true });
    fs.cpSync(copyExtension(), extension, { recursive: true });
    app = await open({ profile: app.profile, extension, calm: true });
    try {
      const page = await app.newPage();
      assert.equal(await page.evaluate(() => chrome.runtime.getManifest().version), version);
      assert.deepEqual(await tracks(page), ['Keep', 'Safe']);
      assert.deepEqual(await playlists(page), [['Before', ['Keep', 'Safe']]]);
      assert.equal(await page.evaluate(() => MineRadioI18n.getLocale()), 'zh-CN');
      assert.deepEqual(await page.evaluate(() => [fx.preset, fx.sonicWorkshopAudioIntensity, fx.sonicGroundAmplitude]), [8, 2.1, 71]);
      await page.evaluate(async () => { playQueue.length = 0; playQueue.push(...(await MineradioLocal.listTracks(false)).tracks); });
      await play(page, 'Keep');
      assert.deepEqual(app.errors, []);
    } finally { await app.close(); }
  });
}
