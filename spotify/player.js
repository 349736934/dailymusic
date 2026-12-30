'use strict';
// Daily Music: Spotify's Web Playback SDK.
//
// Extensions can't include Spotify's script, so the extension shows this page in a hidden frame and
// sends it messages. The extension hands over a short-lived access token when Spotify's player asks
// for one. This page keeps nothing: no token, no history.
(function (global) {
  var ALLOWED = ['chrome-extension://ebedknclnfgfbfdbcefeaoebaaokffah'];
  var SDK = 'https://sdk.scdn.co/spotify-player.js';
  var above = global.location.ancestorOrigins && global.location.ancestorOrigins[0] || '';
  if (global.parent === global || ALLOWED.indexOf(above) < 0) {
    if (global.parent === global) document.getElementById('about').hidden = false;
    return;
  }

  var player = null, asks = {}, serial = 0, volume = 1, tried = 0, lastSent = '', device = '', onDevice = null;
  function send(message) { global.parent.postMessage(Object.assign({ dailyMusicSpotify: 1 }, message), above); }
  function problem(code, error) { send({ event: 'error', code: code, message: String(error && error.message || '').slice(0, 300) }); }

  function token(force) {
    return new Promise(function (resolve) { var id = ++serial; asks[id] = resolve; send({ need: 'token', ask: id, force: force === true }); });
  }

  function shape(s) {
    if (!s || !s.track_window || !s.track_window.current_track) return null;
    function song(t) {
      var images = t.album && t.album.images || [];
      return { id: t.id || '', uri: t.uri, title: t.name, artist: (t.artists || []).map(function (a) { return a.name; }).join(', '), album: t.album && t.album.name || '',
        artwork: images[0] && images[0].url || '', type: t.type || 'track' };
    }
    var now = s.track_window.current_track, from = now.linked_from || {};
    return { id: now.id || '', originalId: from.id || '', uri: now.uri, song: Object.assign(song(now), { duration: (s.duration || 0) / 1000 }), paused: s.paused === true, loading: s.loading === true,
      position: (s.position || 0) / 1000, duration: (s.duration || 0) / 1000, disallows: s.disallows || {}, next: (s.track_window.next_tracks || []).slice(0, 2).map(song) };
  }
  function report(state) {
    var now = shape(state), key = JSON.stringify(now);
    if (key === lastSent) return;
    lastSent = key; send({ event: 'state', state: now });
  }
  function look() { if (player) player.getCurrentState().then(report, function () {}); }

  global.onSpotifyWebPlaybackSDKReady = function () {
    player = new global.Spotify.Player({ name: 'Daily Music', volume: volume, enableMediaSession: true,
      getOAuthToken: function (give) { token(tried > 0).then(function (t) { if (t) give(t); }); } });
    player.addListener('ready', function (e) { device = e.device_id; tried = 0; send({ event: 'device', device: device }); if (onDevice) onDevice(device); });
    player.addListener('not_ready', function (e) { problem('OFFLINE', { message: 'Device ' + (e && e.device_id || '') + ' went offline' }); });
    player.addListener('player_state_changed', report);
    player.addListener('autoplay_failed', function () { problem('AUTOPLAY_BLOCKED'); });
    player.addListener('initialization_error', function (e) { problem('NO_PROTECTED_PLAYBACK', e); });
    player.addListener('account_error', function (e) { problem('PREMIUM_REQUIRED', e); });
    player.addListener('playback_error', function (e) { problem('TRACK_UNAVAILABLE', e); });
    player.addListener('authentication_error', function (e) {
      // Once with a fresh token; after that the person has to sign in again.
      if (tried++) { problem('SESSION_EXPIRED', e); return; }
      player.disconnect(); setTimeout(function () { player.connect(); }, 300);
    });
    player.connect().then(function (ok) { if (!ok) problem('PLAYER_UNREACHABLE', { message: 'Spotify refused the connection' }); });
    setInterval(look, 1000);
  };

  var METHODS = {
    pause: function () { return player.pause(); },
    resume: function () { return player.resume(); },
    seek: function (p) { return player.seek(Math.max(0, Math.round((Number(p.time) || 0) * 1000))); },
    volume: function (p) { volume = Math.min(1, Math.max(0, Number(p.volume) || 0)); return player.setVolume(volume); },
    disconnect: function () { player.disconnect(); return Promise.resolve(); },
    reconnect: function () {
      return new Promise(function (resolve, reject) {
        var timer = setTimeout(function () { onDevice = null; reject(Object.assign(new Error('No answer'), { code: 'NO_DEVICE' })); }, 15000);
        onDevice = function (id) { clearTimeout(timer); onDevice = null; resolve({ device: id }); };
        player.disconnect(); setTimeout(function () { player.connect(); }, 300);
      });
    }
  };

  global.addEventListener('message', function (event) {
    if (event.source !== global.parent || event.origin !== above) return;
    var m = event.data;
    if (!m || m.dailyMusicSpotify !== 1) return;
    if (m.ask) { var give = asks[m.ask]; delete asks[m.ask]; if (give) give(String(m.token || '')); return; }
    if (!m.id) return;
    if (!player || !Object.prototype.hasOwnProperty.call(METHODS, m.method)) { send({ id: m.id, ok: false, code: 'PLAYER_UNREACHABLE' }); return; }
    Promise.resolve().then(function () { return METHODS[m.method](m.params || {}); }).then(function (data) { send({ id: m.id, ok: true, data: data || {} }); look(); },
      function (error) { send({ id: m.id, ok: false, code: error && error.code || 'PLAYBACK_FAILED', message: String(error && error.message || '') }); });
  });

  var script = document.createElement('script');
  script.src = SDK; script.async = true;
  script.onerror = function () { problem('PLAYER_UNREACHABLE', { message: 'Spotify’s player could not be loaded' }); };
  document.head.appendChild(script);
})(window);
