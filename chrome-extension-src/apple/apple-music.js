'use strict';

// Apple Music in Daily Music for Chrome.
//
// Apple's songs are encrypted (DRM) and play through Apple's own web player in a
// separate frame (apple/chrome-shell.js). Daily Music keeps its whole player working by playing a
// silent stand-in track of the same length in its own audio element, kept in
// step with Apple's player for standard playback controls and queue timing.
// Daily Music can't hear Apple Music, so the visuals move to a made-up beat, which can be switched
// off. Lyrics are looked up on LRCLIB by name, once online lyrics are on. There are no captions.
(function installDailyMusicAppleMusic(global) {
  var Native = global.DailyMusicNative;
  if (!Native || !Native.available) return;

  var PROXY_SAMPLE_RATE = 8000;
  var MAX_PROXY_SECONDS = 3600;

  function t(key, fallback, params) {
    if (typeof global.mineRadioT === 'function') return global.mineRadioT(key, fallback, params);
    return String(fallback || key).replace(/\{(\w+)\}/g, function (_, name) { return params && params[name] != null ? params[name] : ''; });
  }
  function toast(text) { if (typeof global.showToast === 'function') global.showToast(text); }

  var account = { authorization: 'unknown', canPlayCatalog: false, canBecomeSubscriber: false, storefront: '', checked: false };
  var stateListeners = new Set();
  function publishAccount() {
    stateListeners.forEach(function (fn) { try { fn(); } catch (_) {} });
    render();
    // Keep the Account list and its top-bar summary in step with Apple Music.
    var accountUI = global.MineRadioAccountUI;
    if (accountUI && typeof accountUI.render === 'function') { try { accountUI.render(); } catch (_) {} }
    // Adds or removes the Apple Music tab in the top search bar.
    if (typeof global.MineRadioRefreshSearchTabs === 'function') global.MineRadioRefreshSearchTabs();
  }
  function notRegistered(error) { return !!(error && error.code === 'MUSICKIT_NOT_REGISTERED'); }
  function setupNeededText() {
    return t('appleMusic.browse.notRegistered', 'Apple Music 曲库暂时无法使用。');
  }

  async function refreshStatus() {
    try {
      var status = await Native.call('appleMusic.status');
      Object.assign(account, status || {}, { checked: true });
    } catch (error) {
      account.checked = true;
      account.error = error.code || error.message;
    }
    publishAccount();
    return account;
  }

  async function signOut() {
    stopNative();
    if (isAppleSong(currentSong()) && global.audio && !global.audio.paused) global.audio.pause();
    try { Object.assign(account, await Native.call('appleMusic.signOut') || {}, { checked: true });
      if (account.remoteSignOutUnconfirmed) toast(t('appleMusic.signOutUnconfirmed', 'Disconnected from Daily Music. Apple sign-out could not be confirmed.'));
    }
    catch (error) { toast(t('appleMusic.signOutFailed', '暂时无法退出 Apple Music，请重试')); }
    publishAccount();
  }

  // Old Chinese MP3 tags (GBK) often arrive read as Western text, e.g. "°®ÇéÑ¶Ï¢".
  // Turn them back into the real title ("爱情讯息") when that's clearly what happened.
  var CP1252_HIGH = { 0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f };
  var gbkDecoder = null;
  try { gbkDecoder = new TextDecoder('gb18030', { fatal: true }); } catch (_) {}
  function fixText(value) {
    var text = String(value || '');
    if (!gbkDecoder || !/[\u0080-\u00ff]/.test(text) || /[\u3000-\u9fff]/.test(text)) return text;
    var bytes = [];
    for (var i = 0; i < text.length; i++) {
      var code = text.charCodeAt(i);
      if (code < 0x100) bytes.push(code);
      else if (CP1252_HIGH[code]) bytes.push(CP1252_HIGH[code]);
      else return text;
    }
    try {
      var fixed = gbkDecoder.decode(new Uint8Array(bytes));
      return /[\u3400-\u9fff]/.test(fixed) && !/[\u0080-\u00ff]/.test(fixed) ? fixed : text;
    } catch (_) { return text; }
  }

  // Untagged files in the Music library often show up as "Title-Artist#a1B2"
  // with no artist; split them so the metadata can be displayed.
  function splitUntaggedName(title, artist) {
    title = String(title || '').trim();
    artist = String(artist || '').trim();
    if (artist || !title) return { title: title, artist: artist };
    var bare = title.replace(/#[A-Za-z0-9]{3,8}$/, '').replace(/\.(mp3|m4a|flac|wav|aac)$/i, '').trim();
    var parts = bare.split(/\s*-\s*/).filter(Boolean);
    if (parts.length === 2) return { title: parts[0], artist: parts[1] };
    return { title: bare, artist: '' };
  }

  // ---------- Songs as Daily Music queue items ----------
  function isAppleSong(song) { return !!(song && song.type === 'apple-music' && song.appleMusicId); }

  function queueSong(item) {
    if (item && item.kind === 'station') {
      // A radio station: Apple's player picks the songs, the page shows what's on.
      return {
        id: 'apple-music:station:' + item.id,
        appleMusicId: 'station:' + item.id,
        appleStation: true,
        type: 'apple-music',
        providerId: 'local',
        name: item.title || '',
        artist: t('appleMusic.radio', 'Apple Music 电台'),
        album: '',
        cover: item.artwork || '',
        duration: MAX_PROXY_SECONDS,
        localKey: 'apple-music:station:' + item.id,
        localUrl: 'about:blank#apple-music-pending',
        appleMusicPlayable: true
      };
    }
    var names = splitUntaggedName(fixText(item.title), fixText(item.artist));
    return {
      id: 'apple-music:' + item.id,
      appleMusicId: String(item.id),
      type: 'apple-music',
      // Played through Daily Music's local player path (with a silent stand-in).
      providerId: 'local',
      name: names.title,
      artist: names.artist,
      album: fixText(item.album),
      cover: item.artwork || '',
      duration: Number(item.duration) || 0,
      localKey: 'apple-music:' + item.id,
      // Real URL is created right before playback (see playLocalQueueSong below).
      localUrl: 'about:blank#apple-music-pending',
      appleMusicPlayable: item.playable !== false
    };
  }

  // A silent WAV the length of the song, for the stand-in audio element.
  var proxyUrl = '';
  function silentWavUrl(seconds) {
    var length = Math.max(1, Math.min(MAX_PROXY_SECONDS, Math.ceil(Number(seconds) || 600)));
    var samples = length * PROXY_SAMPLE_RATE;
    var buffer = new ArrayBuffer(44 + samples);
    var view = new DataView(buffer);
    function text(offset, value) { for (var i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i)); }
    text(0, 'RIFF'); view.setUint32(4, 36 + samples, true); text(8, 'WAVE');
    text(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
    view.setUint32(24, PROXY_SAMPLE_RATE, true); view.setUint32(28, PROXY_SAMPLE_RATE, true);
    view.setUint16(32, 1, true); view.setUint16(34, 8, true);
    text(36, 'data'); view.setUint32(40, samples, true);
    new Uint8Array(buffer, 44).fill(128);
    if (proxyUrl) URL.revokeObjectURL(proxyUrl);
    proxyUrl = URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
    return proxyUrl;
  }

  function currentSong() {
    return typeof global.currentIdx === 'number' && Array.isArray(global.playQueue) ? global.playQueue[global.currentIdx] : null;
  }
  function currentAppleFull() {
    var song = currentSong();
    return isAppleSong(song) && song.appleMode === 'full' ? song : null;
  }

  // ---------- Made-up beat ----------
  // Apple's player keeps its sound to itself. Instead of a frozen picture, the visuals get a drum
  // pattern invented here. It is not the song's own beat: the speed and the changes come only from the
  // song's ID, so a song always looks the same. Nothing is analyzed, looked up or sent.
  var VISUALS_KEY = 'dm-apple-music-visuals-v1';
  function visualsOn() { try { return global.localStorage.getItem(VISUALS_KEY) !== '0'; } catch (_) { return true; } }
  function setVisualsOn(on) {
    try { if (on) global.localStorage.removeItem(VISUALS_KEY); else global.localStorage.setItem(VISUALS_KEY, '0'); } catch (_) {}
    setApplePlaybackMode(isAppleSong(currentSong()));
  }
  function chance(seed, step) { var x = Math.sin(seed * 12.9898 + step * 78.233) * 43758.5453; return x - Math.floor(x); }
  function seedOf(song) {
    var id = String(song.appleMusicId || ''), seed = 7;
    for (var i = 0; i < id.length; i++) seed = (seed * 31 + id.charCodeAt(i)) % 9973;
    return seed;
  }
  function madeUpBeat(song, time) {
    var seed = seedOf(song), beat = 60 / (88 + Math.floor(chance(seed, 1) * 36));
    var count = Math.floor(time / beat), into = time - count * beat, slot = count % 4, part = Math.floor(count / 32);
    // Quieter and louder parts of eight bars, with a soft start.
    var energy = (part === 0 ? 0.8 : 0.7 + 0.3 * chance(seed, part + 10)) * Math.min(1, 0.55 + time / 4);
    var extra = chance(seed, count + 500) > 0.78 && into > beat / 2;
    var kick = (slot % 2 === 0 || energy > 0.86 ? Math.exp(-into / 0.14) * (slot === 0 ? 1 : 0.84) : 0) + (extra ? 0.7 * Math.exp(-(into - beat / 2) / 0.15) : 0);
    return {
      energy: energy, kick: Math.min(1, kick) * energy,
      snare: (slot % 2 ? Math.exp(-into / 0.10) : 0) * energy,
      hat: Math.exp(-(time % (beat / 2)) / 0.045) * (0.45 + 0.55 * chance(seed, Math.floor(time / (beat / 2)) + 900)) * energy,
      tune: 0.5 + 0.5 * Math.sin(time * 0.8 + seed), phrase: chance(seed, Math.floor(count / 2) + 2000)
    };
  }
  function madeUpSong() {
    var song = currentAppleFull(), media = global.audio;
    return song && visualsOn() && media && !media.paused ? song : null;
  }
  function fillFrequency(song, array) {
    var time = global.audio.currentTime, now = madeUpBeat(song, time), octaves = Math.log2(array.length);
    for (var i = 0; i < array.length; i++) {
      var pitch = Math.log2(i + 1) / octaves; // 0 for the lowest bin, 1 for the highest
      var low = Math.exp(-Math.pow(pitch / 0.26, 2)) * (0.10 * now.energy + 0.80 * now.kick);
      var middle = Math.exp(-Math.pow((pitch - 0.50) / 0.17, 2)) * (0.15 * now.energy * (0.5 + 0.5 * now.tune) + 0.34 * now.snare);
      var note = Math.exp(-Math.pow((pitch - 0.42 - now.phrase * 0.24) / 0.035, 2)) * 0.26 * now.energy;
      var high = Math.exp(-Math.pow((pitch - 0.86) / 0.12, 2)) * (0.10 * now.energy + 0.30 * now.hat + 0.14 * now.snare);
      array[i] = Math.min(255, Math.round(255 * (low + middle + note + high) * (0.94 + 0.12 * chance(i, Math.floor(time * 20)))));
    }
  }
  function fillWave(song, array) {
    var time = global.audio.currentTime, now = madeUpBeat(song, time);
    for (var i = 0; i < array.length; i++) {
      var at = i / array.length * Math.PI * 2;
      var wave = Math.sin(at * 3 + time * 30) * (0.10 * now.energy + 0.45 * now.kick) + Math.sin(at * 17 + time * 11) * 0.10 * now.energy + (chance(i, time) - 0.5) * 0.25 * (now.snare + now.hat);
      array[i] = Math.max(0, Math.min(255, Math.round(128 + 127 * wave)));
    }
  }
  (function installMadeUpBeat() {
    var proto = global.AnalyserNode && global.AnalyserNode.prototype;
    if (!proto || proto.__dailyMusicMadeUpBeat) return;
    [['getByteFrequencyData', fillFrequency], ['getByteTimeDomainData', fillWave]].forEach(function (entry) {
      var real = proto[entry[0]];
      proto[entry[0]] = function (array) { var song = madeUpSong(); return song ? entry[1](song, array) : real.call(this, array); };
    });
    Object.defineProperty(proto, '__dailyMusicMadeUpBeat', { value: true });
  })();

  // Apple songs hide the controls that don't work for them. With the visuals off, it is a plain player.
  function setApplePlaybackMode(on) {
    var plain = !!on && !visualsOn();
    document.documentElement.classList.toggle('dm-apple-song', !!on);
    document.documentElement.classList.toggle('dm-apple-playback', plain);
    var notice = document.getElementById('dm-apple-playback-notice');
    if (!notice) {
      notice = document.createElement('div');
      notice.id = 'dm-apple-playback-notice';
      notice.setAttribute('role', 'status');
      (document.body || document.documentElement).appendChild(notice);
    }
    notice.textContent = t('appleMusic.plainPlayback', 'Apple Music playback. Use system volume controls.');
    notice.hidden = !plain;
  }

  // ---------- Keeping the stand-in and Apple's player in step ----------
  var sync = { nativeId: '', status: 'stopped', time: 0, requestedId: '', hold: false, ownSeek: null, ownPauseUntil: 0, ownPlayUntil: 0, userSeek: null };

  function nativeCall(method, params) {
    return Native.call(method, params).catch(function (error) {
      if (error && /SUBSCRIPTION|NOT_PLAYABLE|UNAVAILABLE/.test(error.code || '')) toast(t('appleMusic.cannotPlay', '这首歌暂时无法通过 Apple Music 播放'));
      else if (error) toast(t('appleMusic.playbackFailed', 'Apple Music 播放出错'));
      throw error;
    });
  }

  function stopNative() {
    if (!sync.nativeId && !sync.requestedId) return;
    sync.nativeId = ''; sync.requestedId = ''; sync.hold = false;
    Native.call('appleMusic.stop').catch(function () {});
  }

  // Changes Daily Music makes to the stand-in to follow Apple's player are
  // recognized by their target, so they are never sent back to Apple's player.
  function followSeek(media, time) {
    sync.ownSeek = { time: time, until: performance.now() + 1500 };
    media.currentTime = time;
  }
  function isOwnSeek(media) {
    var own = sync.ownSeek;
    if (own && performance.now() < own.until && Math.abs(media.currentTime - own.time) < 0.35) return true;
    sync.ownSeek = null;
    return false;
  }
  // While a finger or the mouse is on the progress bar, Apple's player keeps playing and the page
  // previews the new spot on its own. Pausing Apple for the drag raced with the resume sent on
  // release (the pause could land last and leave the song stopped), so nothing goes to Apple until
  // the release, which sends a single seek.
  function draggingProgress() { var s = global.progressDragState; return !!(s && s.active); }
  function followPause(media) { sync.ownPauseUntil = performance.now() + 800; media.pause(); }
  function followPlay(media) { sync.ownPlayUntil = performance.now() + 1500; media.play().catch(function () {}); }

  function attachAudio(media) {
    if (!media || media.__dailyMusicAppleSync) return;
    media.__dailyMusicAppleSync = true;
    media.addEventListener('playing', function () {
      var song = currentAppleFull();
      if (!song) return;
      if (performance.now() < sync.ownPlayUntil) { sync.ownPlayUntil = 0; return; }
      if (sync.requestedId !== song.appleMusicId) {
        sync.requestedId = song.appleMusicId;
        sync.hold = true;
        sync.time = media.currentTime || 0;
        nativeCall('appleMusic.play', { id: song.appleMusicId, startTime: media.currentTime || 0 }).catch(function () {
          sync.requestedId = '';
          sync.hold = false;
          followPause(media);
        });
      } else if (sync.status !== 'playing') {
        Native.call('appleMusic.resume').catch(function () {});
      }
    });
    media.addEventListener('pause', function () {
      if (!currentAppleFull() || media.ended) return;
      if (draggingProgress()) return;
      if (performance.now() < sync.ownPauseUntil) { sync.ownPauseUntil = 0; return; }
      Native.call('appleMusic.pause').catch(function () {});
    });
    // A seek by the person is sent as soon as it starts; following Apple's
    // clock pauses until Apple's player reports the new position.
    media.addEventListener('seeking', function () {
      if (!currentAppleFull() || isOwnSeek(media)) return;
      sync.userSeek = { time: media.currentTime, until: performance.now() + 2500 };
      sync.hold = false;
      Native.call('appleMusic.seek', { time: media.currentTime }).catch(function () {});
    });
    media.addEventListener('timeupdate', function () {
      // Until Apple's player actually starts, keep the stand-in at the start point.
      if (sync.hold && currentAppleFull() && Math.abs(media.currentTime - sync.time) > 0.25) followSeek(media, sync.time);
    });
  }

  // Lyrics follow this clock. Apple's player may report whole seconds only; then the moment the number
  // changes gives the fraction, and in between nothing is corrected.
  var clock = { fine: false, last: -1, base: null, at: 0 };
  function appleTime(event, media) {
    var time = Number(event.time) || 0, now = performance.now();
    if (event.status !== 'playing') { clock.last = -1; clock.base = null; return time; }
    var late = Number(event.at) > 0 ? Math.max(0, Math.min(1, (Date.now() - Number(event.at)) / 1000)) : 0;
    if (time % 1 !== 0) clock.fine = true;
    if (clock.fine) return time + late;
    if (time === clock.last + 1) { clock.base = time + 0.12 + late; clock.at = now; }
    else if (time !== clock.last) clock.base = null;
    clock.last = time;
    if (clock.base !== null) return clock.base + (now - clock.at) / 1000;
    var shown = media && Number(media.currentTime) || 0;
    return shown > time - 0.2 && shown < time + 1.2 ? shown : time + 0.5;
  }

  Native.on('appleMusic.playback', function (event) {
    if (!event) return;
    sync.status = String(event.status || 'stopped');
    var reported = String(event.id || '');
    if (reported !== sync.nativeId) clock = { fine: false, last: -1, base: null, at: 0 };
    sync.nativeId = reported;
    sync.time = appleTime(event, global.audio);
    var song = currentAppleFull();
    var media = global.audio;
    if (!song || !media || sync.nativeId !== song.appleMusicId) return;
    if (song.appleStation && event.nowPlaying) updateStationTrack(song, event.nowPlaying);
    if (draggingProgress()) return;
    if (sync.status === 'playing') sync.hold = false;
    if (sync.userSeek) {
      if (performance.now() > sync.userSeek.until || Math.abs(sync.time - sync.userSeek.time) < 1) sync.userSeek = null;
      else return;
    }
    // Paused or resumed from the keyboard's media keys or Control Center.
    if (sync.status === 'playing' && media.paused && !media.ended) followPlay(media);
    if (sync.status === 'paused' && !media.paused) followPause(media);
    // Apple's player is the clock.
    // (Radio has no song position, so the stand-in just keeps running.)
    if (sync.status === 'playing' && !song.appleStation && Math.abs(media.currentTime - sync.time) > 0.25) followSeek(media, sync.time);
  });

  // Safety net: keep the standard playback controls in step with Apple's player.
  setInterval(function () {
    var song = currentAppleFull(), media = global.audio;
    if (!song || !media || song.appleStation || draggingProgress() || sync.hold || media.ended) return;
    if (sync.nativeId !== song.appleMusicId) return;
    if (sync.userSeek && performance.now() < sync.userSeek.until) return;
    if (sync.status === 'playing') {
      if (media.paused) followPlay(media);
      if (Math.abs(media.currentTime - sync.time) > 1.2) followSeek(media, sync.time);
    } else if (sync.status === 'paused' && !media.paused) {
      followPause(media);
    }
  }, 1000);

  // Radio: show the current song in the player bar.
  function updateStationTrack(song, now) {
    var title = String(now.title || '');
    if (!title || song.stationNowTitle === title + '|' + (now.artist || '')) return;
    song.stationNowTitle = title + '|' + (now.artist || '');
    song.stationName = song.stationName || song.name;
    song.name = title;
    song.artist = now.artist ? now.artist + ' · ' + song.stationName : song.stationName;
    if (now.artwork) song.cover = now.artwork;
    ['updateControlTrackInfo', 'updateNowPlayingInfo', 'renderQueue'].forEach(function (name) {
      if (typeof global[name] === 'function') { try { global[name](); } catch (_) {} }
    });
  }

  async function prepareAppleSong(song) {
    var playable = account.authorization === 'authorized' && account.canPlayCatalog && song.appleMusicPlayable !== false;
    if (!playable) throw Object.assign(new Error('Apple Music subscription required'), { code: 'APPLE_MUSIC_PREVIEW_UNAVAILABLE' });
    // Never retrieve preview audio. Lyrics are found by lyrics/runtime.js, after the song starts.
    song.appleMode = 'full';
    song.localUrl = silentWavUrl(song.appleStation ? MAX_PROXY_SECONDS : song.duration);
    song.lyric = '';
    song.lyricSource = '';
  }

  // Apple songs are prepared here, not by the online-provider pipeline (which
  // would reject a provider it doesn't know).
  (function wrapQueuePreparation() {
    var original = global.prepareProviderQueueTrack;
    if (typeof original !== 'function' || original.__dailyMusicApple) return;
    var wrapped = function (song) {
      if (isAppleSong(song)) return Promise.resolve(song);
      return original.apply(this, arguments);
    };
    wrapped.__dailyMusicApple = true;
    global.prepareProviderQueueTrack = wrapped;
  })();

  (function wrapLocalPlayback() {
    var original = global.playLocalQueueSong;
    if (typeof original !== 'function' || original.__dailyMusicApple) return;
    var wrapped = async function (song, idx, token) {
      if (!global.audio) { global.audio = new Audio(); global.audio.crossOrigin = 'anonymous'; }
      attachAudio(global.audio);
      if (isAppleSong(song)) {
        setApplePlaybackMode(true);
        try {
          await prepareAppleSong(song);
        } catch (error) {
          stopNative();
          if (global.audio && !global.audio.paused) global.audio.pause();
          toast(error && error.code === 'APPLE_MUSIC_PREVIEW_UNAVAILABLE'
            ? t('appleMusic.needsSubscription', '播放完整歌曲需要 Apple Music 订阅')
            : t('appleMusic.playbackFailed', 'Apple Music 播放出错'));
          if (typeof global.forcePlaybackControlsInteractive === 'function') global.forcePlaybackControlsInteractive();
          return false;
        }
        if (song.appleMode !== 'full') stopNative();
        else if (sync.requestedId && sync.requestedId !== song.appleMusicId) { sync.requestedId = ''; }
      } else {
        stopNative();
        setApplePlaybackMode(false);
      }
      return original.apply(this, arguments);
    };
    wrapped.__dailyMusicApple = true;
    global.playLocalQueueSong = wrapped;
  })();

  // Player bar: show Apple Music instead of the local-file labels.
  function labelAppleSong() {
    var song = currentSong();
    if (!isAppleSong(song)) return;
    var badges = document.getElementById('control-title-badges');
    if (badges && song.name) badges.innerHTML = '<span class="tag-source apple-music">APPLE MUSIC</span>';
    var quality = document.getElementById('quality-btn-label');
    if (quality) quality.textContent = 'APPLE';
    var button = document.getElementById('quality-btn');
    if (button) button.title = t('appleMusic.qualityFull', 'Apple Music 播放，由 Apple 的播放器输出声音');
  }
  ['updateControlTrackInfo', 'updatePlaybackQualityUi'].forEach(function (name) {
    var original = global[name];
    if (typeof original !== 'function' || original.__dailyMusicApple) return;
    var wrapped = function () {
      var result = original.apply(this, arguments);
      try { labelAppleSong(); } catch (_) {}
      return result;
    };
    wrapped.__dailyMusicApple = true;
    global[name] = wrapped;
  });

  function playItems(items, index) {
    if (!items.length) return;
    // Mac: a song started here plays in Daily Music, so the Music app pauses first.
    if (global.__DM_FOLLOW_MUSIC_APP__) Native.call('appleSystem.pause', {}).catch(function () {});
    var songs = items.map(queueSong);
    if (!Array.isArray(global.playQueue) || typeof global.playQueueAt !== 'function') return;
    global.playQueue.length = 0;
    songs.forEach(function (song) { global.playQueue.push(song); });
    closePanel();
    global.playQueueAt(Math.max(0, Math.min(songs.length - 1, index || 0)), { manual: true, context: { type: 'apple-music' } });
  }

  // ---------- Panel ----------
  var modal = null;

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  // ---------- Your Apple Music library ----------
  var lib = { open: false, tab: 'songs', songs: [], songsMore: false, playlists: null, playlist: null, tracks: [], loading: false, error: '', serial: 0 };

  function coverUrl(url) { return url || ''; }
  function formatDuration(seconds) {
    var total = Math.round(Number(seconds) || 0);
    return Math.floor(total / 60) + ':' + String(total % 60).padStart(2, '0');
  }
  function libraryFailed() { return t('appleMusic.libraryFailed', '无法读取您的 Apple Music 资料库'); }

  async function loadLibrarySongs(more) {
    var serial = ++lib.serial;
    lib.loading = true; lib.error = ''; render();
    try {
      var result = await Native.call('appleMusic.librarySongs', { limit: 200, offset: more ? lib.songs.length : 0 });
      if (serial !== lib.serial) return;
      var songs = result && Array.isArray(result.songs) ? result.songs : [];
      lib.songs = more ? lib.songs.concat(songs) : songs;
      lib.songsMore = songs.length === 200;
    } catch (error) {
      if (serial !== lib.serial) return;
      lib.error = libraryFailed();
    }
    lib.loading = false; render();
  }

  async function loadLibraryPlaylists() {
    var serial = ++lib.serial;
    lib.loading = true; lib.error = ''; render();
    try {
      var result = await Native.call('appleMusic.libraryPlaylists', { limit: 300 });
      if (serial !== lib.serial) return;
      lib.playlists = result && Array.isArray(result.playlists) ? result.playlists : [];
    } catch (error) {
      if (serial !== lib.serial) return;
      lib.error = libraryFailed();
    }
    lib.loading = false; render();
  }

  async function openLibraryPlaylist(playlist) {
    var serial = ++lib.serial;
    lib.playlist = playlist; lib.tracks = [];
    lib.loading = true; lib.error = ''; render();
    try {
      var result = await Native.call('appleMusic.playlistTracks', { id: playlist.id });
      if (serial !== lib.serial) return;
      lib.tracks = result && Array.isArray(result.songs) ? result.songs : [];
    } catch (error) {
      if (serial !== lib.serial) return;
      lib.error = libraryFailed();
    }
    lib.loading = false; render();
  }

  function showLibrary(tab) {
    lib.open = true;
    lib.tab = tab === 'playlists' ? 'playlists' : 'songs';
    lib.playlist = null;
    if (lib.tab === 'songs') { if (!lib.songs.length) loadLibrarySongs(false); else render(); }
    else if (!lib.playlists) loadLibraryPlaylists(); else render();
  }

  function libraryRow(title, subtitle, artwork, trailing, onClick, dim) {
    var row = el('button', 'am-row' + (dim ? ' am-unplayable' : ''));
    row.type = 'button';
    var art = el('span', 'am-art');
    if (artwork) { var img = el('img'); img.src = coverUrl(artwork); img.alt = ''; img.loading = 'lazy'; art.appendChild(img); }
    var copy = el('span', 'am-copy');
    copy.appendChild(el('strong', '', title || ''));
    copy.appendChild(el('small', '', subtitle || ''));
    row.appendChild(art); row.appendChild(copy);
    row.appendChild(el('span', 'am-time', trailing || ''));
    row.addEventListener('click', onClick);
    return row;
  }

  function songRows(list, items) {
    items.forEach(function (item, index) {
      list.appendChild(libraryRow(item.title, [item.artist, item.album].filter(Boolean).join(' · '), item.artwork,
        item.duration ? formatDuration(item.duration) : '', function () { playItems(items, index); }, item.playable === false));
    });
  }

  function librarySection(container) {
    var head = el('div', 'am-listhead');
    var back = el('button', 'am-link am-back', '‹ ' + t('appleMusic.back', '返回'));
    back.type = 'button';
    back.addEventListener('click', function () {
      if (lib.playlist) { lib.playlist = null; lib.serial++; lib.loading = false; lib.error = ''; render(); }
      else { lib.open = false; lib.serial++; lib.loading = false; render(); }
    });
    head.appendChild(back);
    container.appendChild(head);
    if (!lib.playlist) {
      var tabs = el('div', 'am-tabs');
      [['songs', t('appleMusic.tabSongs', '歌曲')], ['playlists', t('appleMusic.tabPlaylists', '歌单')]].forEach(function (entry) {
        var tab = el('button', 'am-tab' + (lib.tab === entry[0] ? ' active' : ''), entry[1]);
        tab.type = 'button';
        tab.addEventListener('click', function () { showLibrary(entry[0]); });
        tabs.appendChild(tab);
      });
      container.appendChild(tabs);
    } else {
      container.appendChild(el('p', 'am-connected am-pltitle', lib.playlist.name || ''));
    }
    var list = el('div', 'am-list');
    var items = lib.playlist ? lib.tracks : (lib.tab === 'songs' ? lib.songs : null);
    if (items && items.length && !(lib.loading && !lib.songs.length)) {
      var playAll = el('button', 'am-secondary am-playall', t('appleMusic.playAll', '全部播放'));
      playAll.type = 'button';
      playAll.addEventListener('click', function () { playItems(items, 0); });
      list.appendChild(playAll);
    }
    if (lib.error) list.appendChild(el('p', 'am-empty', lib.error));
    else if (items) {
      songRows(list, items);
      if (!items.length && !lib.loading) list.appendChild(el('p', 'am-empty', lib.playlist ? t('appleMusic.emptyPlaylist', '这个歌单是空的') : t('appleMusic.noSongs', '资料库中还没有歌曲')));
      if (!lib.playlist && lib.songsMore && !lib.loading) {
        var more = el('button', 'am-secondary am-more', t('appleMusic.loadMore', '加载更多'));
        more.type = 'button';
        more.addEventListener('click', function () { loadLibrarySongs(true); });
        list.appendChild(more);
      }
    } else if (lib.playlists) {
      if (!lib.playlists.length && !lib.loading) list.appendChild(el('p', 'am-empty', t('appleMusic.noPlaylists', '资料库中还没有歌单')));
      lib.playlists.forEach(function (playlist) {
        list.appendChild(libraryRow(playlist.name, playlist.curator || '', playlist.artwork, '›', function () { openLibraryPlaylist(playlist); }));
      });
    }
    if (lib.loading) list.appendChild(el('p', 'am-empty', t('appleMusic.loading', '正在加载…')));
    container.appendChild(list);
  }

  function accountSection(container) {
    var box = el('div', 'am-account');
    if (account.authorization !== 'authorized') {
      box.appendChild(el('p', 'am-lead', t('appleMusic.connectLead', '连接您的 Apple Music 账号，即可在 Daily Music 中搜索和播放 Apple Music 的歌曲、您的资料库和歌单。')));
      box.appendChild(el('p', 'am-hint', t('appleMusic.signInHint', '在 Apple 的窗口中登录。Daily Music 不会获取您的密码。')));
      // Nothing is loaded from the web until the person agrees.
      if (!Native.agreed()) {
        box.appendChild(el('p', 'am-hint', t('appleMusic.consent', '继续后，Daily Music 会通过其网站（由 GitHub 托管）打开 Apple 的播放器。您的登录、搜索、资料库请求和播放会发送给 Apple。GitHub 和 Apple 可以看到您的 IP 地址。退出登录即可停止。')));
        var agree = el('button', 'am-primary', t('googleConsent.agree', '同意并继续'));
        agree.type = 'button';
        agree.setAttribute('data-apple-consent', 'accept');
        agree.addEventListener('click', function () { Native.agree();
          render();
        });
        box.appendChild(agree);
        var policy = el('a', 'am-link', t('privacy.policy', '隐私政策'));
        policy.href = '../privacy.html#apple-music'; policy.target = '_blank'; policy.rel = 'noopener';
        box.appendChild(policy);
        container.appendChild(box);
        return false;
      }
      // Apple's own sign-in button is laid over this space.
      var space = el('div', 'am-signin-slot');
      box.appendChild(space);
      container.appendChild(box);
      Native.signInSlot(space).catch(function () {
        if (!space.isConnected || space.childNodes.length) return;
        space.appendChild(el('p', 'am-notice', t('appleMusic.authorizeFailed', '无法连接 Apple Music')));
        var again = el('button', 'am-primary', t('providers.retry', '重试'));
        again.type = 'button'; again.setAttribute('data-apple-retry', '');
        again.addEventListener('click', render);
        space.appendChild(again);
      });
      return false;
    }
    box.appendChild(el('p', 'am-connected', t('appleMusic.connected', '已连接 Apple Music')));
    box.appendChild(el('p', 'am-lead', t('appleMusic.searchHint', '在顶部的搜索栏中搜索任何歌曲即可播放。')));
    if (account.catalogReady === false) {
      box.appendChild(el('p', 'am-notice', setupNeededText()));
    } else if (!account.canPlayCatalog) {
      var note = el('p', 'am-notice', t('appleMusic.noSubscription', '此账号没有 Apple Music 订阅：播放歌曲需要订阅。'));
      box.appendChild(note);
      if (account.canBecomeSubscriber) {
        var subscribe = el('button', 'am-secondary', t('appleMusic.subscribe', '订阅 Apple Music'));
        subscribe.type = 'button';
        subscribe.addEventListener('click', function () { Native.call('app.openURL', { url: 'https://music.apple.com/subscribe' }).catch(function () {}); });
        box.appendChild(subscribe);
      }
      container.appendChild(box);
    }
    var browse = el('button', 'am-secondary am-library', t('appleMusic.openLibrary', '浏览我的资料库和歌单'));
    browse.type = 'button';
    browse.addEventListener('click', function () { showLibrary('songs'); });
    box.appendChild(browse);
    var leave = el('button', 'am-link', t('appleMusic.signOut', '退出 Apple Music'));
    leave.type = 'button';
    leave.addEventListener('click', signOut);
    box.appendChild(leave);
    if (!box.parentNode) container.appendChild(box);
    return true;
  }

  function settingsSection(container) {
    var box = el('div', 'am-settings');
    var visuals = el('label', 'am-toggle');
    var input = el('input'); input.type = 'checkbox'; input.checked = visualsOn(); input.id = 'am-visuals-toggle';
    input.addEventListener('change', function () { setVisualsOn(input.checked); });
    visuals.appendChild(input);
    visuals.appendChild(el('span', '', t('appleMusic.visualsToggle', 'Show visuals with Apple Music')));
    box.appendChild(visuals);
    box.appendChild(el('p', 'am-hint', t('appleMusic.madeUpBeat', "The visuals move to a made-up beat, because Daily Music can't hear Apple Music. Lyrics come from LRCLIB when online lyrics are on. Captions are for local files. Use system volume controls.")));
    var done = el('button', 'am-primary am-done', t('appleMusic.done', '完成'));
    done.type = 'button';
    done.addEventListener('click', closePanel);
    box.appendChild(done);
    container.appendChild(box);
  }

  // The panel connects Apple Music, switches its visuals and lets you browse your own library.
  // Searching the catalog happens in Daily Music's own search bar at the top.
  function render() {
    if (!modal || modal.hidden) return;
    var body = modal.querySelector('.am-body');
    var scroll = body.scrollTop;
    body.textContent = '';
    if (account.authorization === 'authorized') Native.signInSlot(null);
    if (lib.open && account.authorization === 'authorized') { librarySection(body); body.scrollTop = scroll; return; }
    if (accountSection(body)) settingsSection(body);
  }

  function ensureModal() {
    if (modal) return modal;
    modal = el('div', 'am-modal');
    modal.id = 'apple-music-modal';
    modal.hidden = true;
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    var panel = el('section', 'am-panel');
    var header = el('header', 'am-header');
    header.appendChild(el('span', 'am-logo', ''));
    header.appendChild(el('h2', '', 'Apple Music'));
    var close = el('button', 'am-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', t('dialogs.close', '关闭'));
    close.addEventListener('click', closePanel);
    header.appendChild(close);
    panel.appendChild(header);
    panel.appendChild(el('div', 'am-body'));
    modal.appendChild(panel);
    modal.addEventListener('click', function (event) { if (event.target === modal) closePanel(); });
    modal.addEventListener('keydown', function (event) { if (event.key === 'Escape') closePanel(); event.stopPropagation(); });
    document.body.appendChild(modal);
    return modal;
  }

  function openPanel() {
    ensureModal();
    modal.hidden = false;
    render();
    refreshStatus();
    return true;
  }
  function closePanel() { if (modal) modal.hidden = true; Native.signInSlot(null); lib.open = false; lib.playlist = null; }

  // Apple Music in Daily Music's top search bar, once you're signed in.
  function searchCatalog(query, page) {
    page = page || {};
    var limit = Math.max(1, Math.min(25, Number(page.limit) || 25));
    var offset = Math.max(0, Number(page.offset) || 0);
    return Native.call('appleMusic.search', { term: String(query || '').trim(), limit: limit, offset: offset }).then(function (result) {
      var songs = result && Array.isArray(result.songs) ? result.songs : [];
      return {
        items: songs.map(function (item) {
          var song = queueSong(item);
          if (item.artwork) song.artworkUrl = item.artwork;
          song.playable = item.playable !== false;
          return song;
        }),
        hasMore: !!(result && result.hasMore),
        // Artists from the first page; opening one shows their whole discography.
        artists: (result && Array.isArray(result.artists) ? result.artists : []).map(function (artist) {
          return { kind: 'artist', id: artist.id, title: fixText(artist.title), artwork: artist.artwork || '',
            artworkUrl: artist.artwork || '' };
        })
      };
    });
  }

  function playFromSearch(song) {
    if (!isAppleSong(song) || typeof global.queueSongNext !== 'function' || typeof global.playQueueAt !== 'function') return false;
    var clean = Object.assign({}, song);
    delete clean.searchProviderId;
    var queue = Array.isArray(global.playQueue) ? global.playQueue : null;
    if (!queue) return false;
    var index = global.queueSongNext(clean);
    // With nothing playing yet, "play next" doesn't insert anything, so add it to the queue.
    if (!(index >= 0) || !queue[index] || queue[index].id !== clean.id) {
      index = queue.findIndex(function (item) { return item && item.id === clean.id; });
      if (index < 0) { queue.push(clean); index = queue.length - 1; }
    }
    global.playQueueAt(index, { manual: true, context: { type: 'apple-music' } });
    return true;
  }

  global.MineRadioExternalSearchProviders = Object.assign({}, global.MineRadioExternalSearchProviders || {}, {
    'apple-music': {
      tag: 'APPLE MUSIC',
      // One service at a time: no Apple Music search while Spotify is signed in.
      isAvailable: function () { return account.authorization === 'authorized' && account.catalogReady !== false && !global.__DM_SPOTIFY_CONNECTED__; },
      search: searchCatalog,
      play: playFromSearch,
      openArtist: function (artist) {
        var browse = global.DailyMusicAppleMusicBrowse;
        if (browse && typeof browse.openArtist === 'function') browse.openArtist(artist);
      }
    }
  });

  global.MineRadioExternalProviders = Object.assign({}, global.MineRadioExternalProviders || {}, {
    'apple-music': {
      getState: function () {
        // One service at a time: while Spotify is signed in and in use, Apple Music shows as signed out.
        if (account.authorization === 'authorized' && !global.__DM_SPOTIFY_CONNECTED__) return { status: 'authenticated', authenticated: true, account: { displayName: 'Apple Music' } };
        if (account.authorization === 'denied' || account.authorization === 'restricted') return { status: 'permission_denied', authenticated: false };
        return { status: 'signed_out', authenticated: false };
      },
      open: openPanel,
      signOut: signOut
    }
  });

  global.DailyMusicAppleMusic = Object.freeze({
    open: openPanel,
    close: closePanel,
    refreshStatus: refreshStatus,
    playItems: playItems,
    getAccount: function () { return Object.assign({}, account); },
    fixText: fixText,
    // Names Apple uses for a song in Chinese-speaking countries, to find lyrics listed under those.
    localizedNames: function (song) {
      if (!isAppleSong(song) || song.appleStation) return Promise.resolve([]);
      return Native.call('appleMusic.localizedNames', { id: String(song.appleMusicId), title: song.name, artist: song.artist, duration: song.duration }).then(function (found) { return found && Array.isArray(found.names) ? found.names : []; });
    },
    subscribe: function (fn) { stateListeners.add(fn); return function () { stateListeners.delete(fn); }; },
    getSync: function () { return Object.assign({}, sync); }
  });

  if (global.MineRadioI18n && typeof global.MineRadioI18n.subscribe === 'function') global.MineRadioI18n.subscribe(function () { render(); if (document.documentElement.classList.contains('dm-apple-song')) setApplePlaybackMode(true); });

  function start() {
    refreshStatus();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})(typeof window !== 'undefined' ? window : globalThis);
