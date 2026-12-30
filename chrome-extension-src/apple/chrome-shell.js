'use strict';
// Apple Music for the Chrome extension.
//
// Gives the interface the same small "native" connection the Mac app has. Apple's player runs on
// the Daily Music website in a frame (Chrome extensions can't include it), kept apart from the
// extension. The frame is only loaded once you choose Apple Music and agree, never before.
(function (global) {
  var PAGE = 'https://349736934.github.io/dailymusic/apple-music.html';
  var ORIGIN = 'https://349736934.github.io';
  var USED_KEY = 'dm-apple-music-used', AGREED_KEY = 'dm-apple-music-consent-v2';
  if (!global.chrome || !global.chrome.runtime || !global.chrome.runtime.id || global.DailyMusicNative) return;

  // Only supported integrations are shown in the public Chrome release.
  global.MineRadioAccountPinnedFirstId = 'apple-music';
  global.MineRadioAccountProviderOrder = ['apple-music', 'google'];
  global.MineRadioAccountHiddenProviderIds = ['qishui', 'qq', 'kugou', 'spotify', 'netease'];
  global.MineRadioComingSoonProviderIds = ['netease', 'spotify', 'qishui'];

  var listeners = Object.create(null), waiting = Object.create(null);
  var frame = null, ready = null, serial = 0, slot = null;
  var SIGNED_OUT = { authorization: 'notDetermined', canPlayCatalog: false, canBecomeSubscriber: false, storefront: '' };

  function failure(code, message) { var e = new Error(message || code); e.code = code; return e; }
  function flag(key) { try { return global.localStorage.getItem(key) === '1'; } catch (_) { return false; } }
  function setFlag(key, on) { try { if (on) global.localStorage.setItem(key, '1'); else global.localStorage.removeItem(key); } catch (_) {} }
  function agreed() { return flag(AGREED_KEY); }
  function agree() { setFlag(AGREED_KEY, true); }
  function used() { return agreed() && flag(USED_KEY); }
  function setUsed(on) { setFlag(USED_KEY, on); }
  function emit(event, payload) {
    (listeners[event] || []).slice().forEach(function (fn) { try { fn(payload); } catch (error) { console.warn('[AppleMusic]', event, error); } });
  }
  function on(event, fn) {
    (listeners[event] = listeners[event] || []).push(fn);
    return function () { listeners[event] = listeners[event].filter(function (x) { return x !== fn; }); };
  }

  global.addEventListener('message', function (event) {
    if (!frame || event.source !== frame.contentWindow || event.origin !== ORIGIN) return;
    var m = event.data;
    if (!m || m.dailyMusic !== 1) return;
    if (m.event) { emit(String(m.event), m.payload); return; }
    var call = waiting[m.id];
    if (!call) return;
    delete waiting[m.id]; clearTimeout(call.timer);
    if (m.ok) call.resolve(m.data); else call.reject(failure(String(m.code || 'APPLE_MUSIC_REQUEST_FAILED'), m.message));
  });

  function load() {
    if (!agreed()) return Promise.reject(failure('APPLE_MUSIC_CONSENT_REQUIRED'));
    if (ready) return ready;
    ready = new Promise(function (resolve, reject) {
      var stop = on('ready', function () { stop(); clearTimeout(timer); resolve(); });
      var timer = setTimeout(function () {
        stop(); if (frame) frame.remove(); frame = null; ready = null;
        reject(failure('APPLE_MUSIC_UNREACHABLE', 'Apple Music could not be reached'));
      }, 15000);
      frame = document.createElement('iframe');
      frame.id = 'dm-apple-music-frame';
      frame.title = 'Apple Music';
      frame.allow = 'autoplay; encrypted-media';
      frame.src = PAGE;
      (document.body || document.documentElement).appendChild(frame);
      place();
    });
    return ready;
  }
  function ask(method, params, ms) {
    return load().then(function () {
      return new Promise(function (resolve, reject) {
        var id = ++serial;
        waiting[id] = { resolve: resolve, reject: reject, timer: setTimeout(function () { delete waiting[id]; reject(failure('APPLE_MUSIC_TIMEOUT', 'Apple Music did not answer')); }, ms || 45000) };
        frame.contentWindow.postMessage({ dailyMusic: 1, id: id, method: method, params: params || {} }, ORIGIN);
      });
    });
  }

  // The sign-in button belongs to Apple's frame, so the frame is laid over the space the panel
  // keeps for it. The rest of the time it is out of sight (it still has to stay on the page to play).
  function place() {
    if (!frame) return;
    var box = slot && slot.isConnected && slot.offsetParent !== null ? slot.getBoundingClientRect() : null;
    frame.classList.toggle('is-shown', !!box);
    frame.tabIndex = box ? 0 : -1;
    frame.setAttribute('aria-hidden', box ? 'false' : 'true');
    if (box) Object.assign(frame.style, { left: box.left + 'px', top: box.top + 'px', width: box.width + 'px', height: box.height + 'px' });
    else frame.removeAttribute('style');
  }
  var following = false;
  function follow() { place(); following = !!slot; if (slot) global.requestAnimationFrame(follow); }
  function signInSlot(element) {
    slot = element || null;
    if (slot && !following) follow(); else place();
    if (slot) return ask('appleMusic.showSignIn', { lang: document.documentElement.lang || '' });
    return Promise.resolve();
  }

  function disconnect() {
    setUsed(false); setFlag(AGREED_KEY, false);
    if (frame) frame.remove(); frame = null; ready = null;
    Object.keys(waiting).forEach(function (id) {
      var pending = waiting[id]; clearTimeout(pending.timer); delete waiting[id];
      pending.reject(failure('APPLE_MUSIC_DISCONNECTED'));
    });
  }

  function call(method, params) {
    params = params || {};
    switch (method) {
      case 'appleMusic.status':
        if (!used()) return Promise.resolve(Object.assign({}, SIGNED_OUT));
        return ask(method, params);
      case 'appleMusic.signOut':
        if (!frame) { disconnect(); return Promise.resolve(Object.assign({}, SIGNED_OUT)); }
        // Stop the local connection even if the remote sign-out fails.
        return ask(method, params, 12000).then(function () {
          disconnect(); return Object.assign({}, SIGNED_OUT);
        }, function () {
          disconnect(); return Object.assign({}, SIGNED_OUT, { remoteSignOutUnconfirmed: true });
        });
      case 'appleMusic.stop':
      case 'appleMusic.pause':
        return frame ? ask(method, params) : Promise.resolve({});
      case 'appleMusic.preview': return Promise.reject(failure('APPLE_MUSIC_PREVIEW_UNAVAILABLE'));
      case 'lyrics.get': return Promise.resolve(null);
      case 'tempo.get': return Promise.resolve({ bpm: 0 });
      case 'appleMusic.localizedNames': return Promise.reject(failure('UNKNOWN_METHOD', method));
      case 'app.openURL':
        if (/^https:\/\//i.test(params.url || '')) global.open(params.url, '_blank', 'noopener');
        return Promise.resolve({});
    }
    if (method.indexOf('appleMusic.') === 0) return ask(method, params);
    return Promise.reject(failure('UNKNOWN_METHOD', method));
  }

  on('appleMusic.account', function () { setUsed(true); if (global.DailyMusicAppleMusic) global.DailyMusicAppleMusic.refreshStatus(); });
  global.DailyMusicNative = Object.freeze({ available: true, platform: 'chrome', call: call, on: on, signInSlot: signInSlot, agreed: agreed, agree: agree });
})(window);
