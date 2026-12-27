'use strict';
/* Daily Music website: hands the app one song and lets its own code draw it.
   The page around it sends { dm:'fx'|'hold'|'time' } messages. */
(async function (g) {
  var style = document.createElement('style');
  style.textContent = 'html,body{background:#000!important;overflow:hidden}body *{visibility:hidden!important}' +
    '#canvas-container,#canvas-container *,html.dm-tree-visual #dm-tree-layer,#sonic-workshop-layer,#sonic-workshop-layer *{visibility:visible!important}';
  document.head.appendChild(style);

  /* the song's clock: silent and looping, or following the page's audio */
  var LEN = 60, offset = 0, from = performance.now();
  function now() { return (offset + (performance.now() - from) / 1000) % LEN; }
  function seek(t) { offset = (t + LEN) % LEN; from = performance.now(); }

  /* the song's sound, measured in advance, so the visuals move without playing anything */
  var spec = await fetch('song-spectrum.json').then(function (r) { return r.json(); });
  var raw = Uint8Array.from(atob(spec.data), function (c) { return c.charCodeAt(0); }), nb = spec.bins.length, frames = raw.length / nb;
  var place = new Float32Array(1024);
  for (var i = 0, b = 0; i < 1024; i++) { while (b < nb - 2 && spec.bins[b + 1] <= i) b++; place[i] = Math.min(nb - 1.001, b + (i - spec.bins[b]) / (spec.bins[b + 1] - spec.bins[b])); }
  function level(bin) { var f = Math.floor(now() * spec.fps) % frames, p = place[Math.min(1023, bin | 0)], k = p | 0, o = f * nb + k; return raw[o] + (raw[o + 1] - raw[o]) * (p - k); }
  function fakeAnalyser(size) {
    return { fftSize: size, frequencyBinCount: size / 2, smoothingTimeConstant: .5, connect: function () {}, disconnect: function () {},
      getByteFrequencyData: function (o) { var k = 1024 / (size / 2); for (var i = 0; i < o.length; i++) o[i] = level(i * k); },
      getByteTimeDomainData: function (o) { var e = 0, i; for (i = 1; i < 40; i++) e += level(i); e /= 39 * 255; for (i = 0; i < o.length; i++) o[i] = 128 + Math.sin(i * .21) * e * 60; } };
  }
  var media = { duration: LEN, paused: false, ended: false, readyState: 4, volume: 1, muted: true, playbackRate: 1, src: 'song', currentSrc: 'song', dataset: {}, style: {},
    addEventListener: function () {}, removeEventListener: function () {}, setAttribute: function () {}, getAttribute: function () { return null; }, removeAttribute: function () {}, play: function () { return Promise.resolve(); }, pause: function () {}, load: function () {} };
  Object.defineProperty(media, 'currentTime', { get: now, set: function () {} });

  var LRC = '[00:01.00]The harbour lights come on at nine\n[00:05.60]Every window holds a little sun\n[00:10.20]I turn it up and let the water shine\n[00:14.80]And watch the city start to run\n[00:19.40]Gold on the river, blue on the glass\n[00:24.00]Hold on to the colour as it passes\n[00:28.60]Nobody has to say it out loud\n[00:33.20]We can see the song above the crowd\n[00:37.80]The harbour lights come on at nine\n[00:42.40]And every one of them is mine\n[00:47.00]Slow boats write their names in white\n[00:51.60]We read them till the end of night';
  var art = await fetch('song-cover.jpg').then(function (r) { return r.blob(); }).then(function (b) { return new Promise(function (ok) { var f = new FileReader(); f.onload = function () { ok(f.result); }; f.readAsDataURL(b); }); });
  var song = { type: 'local', source: 'local', provider: 'local', id: 'site-song', localKey: 'site-song', name: 'Harbour Lights', title: 'Harbour Lights', artist: 'Daily Music', cover: art, duration: LEN, playable: true, lyric: LRC };

  try { if (typeof dismissSplash === 'function') dismissSplash({ immediate: true }); } catch (_) {}
  audio = media; audioCtx = { sampleRate: 44100, state: 'running', currentTime: 0, resume: function () { return Promise.resolve(); } };
  analyser = fakeAnalyser(2048); beatAnalyser = fakeAnalyser(1024); audioReady = true;
  playQueue = [song]; currentIdx = 0; playing = true;
  var tall = innerWidth < innerHeight;
  fx.color = 1.35; fx.bloomStrength = .8;
  fx.lyricScale = tall ? .26 : .72;
  try { updateEmptyHomeVisibility({}); } catch (_) {}
  applyCoverDataUrl(art, {});
  lyricsVisible = true;
  /* load the lyrics afresh at the start, after a loop, and when they are switched back on */
  function lyricsAgain() { applyLyricsState([], false, 'none', [], 'none', {}); applyLyricsState(parseLyricText(LRC), false, 'lrc', [], 'none', {}); }
  lyricsAgain();

  var cur = null, words = false;
  /* the opening shot has no words: keep them ready, but leave them out of the picture */
  var draw = renderer.render;
  renderer.render = function (sc, cam) {
    var g3 = typeof stageLyrics !== 'undefined' && stageLyrics && stageLyrics.group, was = g3 && g3.visible;
    var k = tall && (cur === 1 || cur === 6) ? .76 : 1, sx = g3 && g3.scale.x, sy = g3 && g3.scale.y;
    if (g3 && !words) g3.visible = false;
    if (g3 && k !== 1) { g3.scale.x *= k; g3.scale.y *= k; }
    draw.call(renderer, sc, cam);
    if (g3) { g3.visible = was; g3.scale.x = sx; g3.scale.y = sy; }
  };
  function pick(id, lyrics) {
    words = lyrics !== false;
    if (id === cur) return; cur = id;
    var tree = g.DailyMusicWinterTree;
    if (id === 'tree') { tree.open(); return; }
    if (tree && tree.isOpen()) tree.close();
    setPreset(id, { silent: true, noSave: true });
    fx.preset = id;
  }
  /* the tree puts the empty effect back as it winds down, so keep the chosen one in place */
  var before = 0;
  setInterval(function () { var t = now(); if (t < before - 1) lyricsAgain(); before = t; }, 200);
  setInterval(function () { if (typeof cur === 'number' && fx.preset !== cur) setPreset(cur, { silent: true, noSave: true }); }, 400);
  g.addEventListener('message', function (e) {
    var m = e.data || {};
    if (m.dm === 'fx') pick(m.id, m.lyrics);
    if (m.dm === 'hold') g.DMStageHold(!!m.on);
    if (m.dm === 'time') seek(m.t);
  });
  g.DMStage = { pick: pick, seek: seek, now: now };
  g.parent.postMessage({ dm: 'ready' }, '*');
})(window);
