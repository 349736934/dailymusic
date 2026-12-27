'use strict';

// Daily Music: Christmas Galaxy (圣诞星河), one more visual in Visual presets.
// An original particle Christmas tree: thousands of golden lights grow out of a star, the song's
// lyrics wind up the tree on a spiral ribbon, comets circle it, and faint stars twinkle behind it.
//   - Drag on the visuals: turn the tree.
//   - Pinch / scroll: zoom, all the way inside the tree.
//   - Double-tap: the tree blows apart and pulls itself back together, and the lyrics switch
//     between the spiral ribbon and a centred line.
//   - A single tap does what it does on every other visual (leaves full screen).
//   - Nothing moves by itself: the tree turns and zooms only when the person turns or zooms it.
// It draws on its own canvas just under the 3D stage; the stage idles and turns see-through while
// the tree is chosen. It never plays sound: Daily Music keeps the music, lyrics and controls.
(function (global) {
  var document = global.document;
  if (!document || !global.THREE) return;
  var THREE = global.THREE;
  var SAVED_KEY = 'dm-visual-winter-tree', ZOOM_KEY = 'dm-visual-winter-tree-zoom';

  function zh() { return /^zh/i.test(document.documentElement.lang || global.navigator.language || ''); }
  function t(en, cn) { return zh() ? cn : en; }
  function num(v, f) { var n = Number(v); return Number.isFinite(n) ? n : f; }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function fn(name) { return typeof global[name] === 'function' ? global[name] : null; }
  function toast(en, cn) { var f = fn('showToast'); if (f) { try { f(t(en, cn)); } catch (_) {} } }
  var rnd = function (a, b) { return a + Math.random() * (b - a); };
  function gauss() { var u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
  var ease = function (x) { return x < 0 ? 0 : x > 1 ? 1 : 1 - Math.pow(1 - x, 3); };
  var smooth = function (x) { return x < 0 ? 0 : x > 1 ? 1 : x * x * (3 - 2 * x); };

  // ---------- What is playing ----------
  function queue() { return Array.isArray(global.playQueue) ? global.playQueue : []; }
  function currentSong() { return queue()[global.currentIdx] || null; }
  function position() {
    try { var f = fn('getPlaybackCurrentSeconds'); if (f) return Math.max(0, num(f(), 0)); } catch (_) {}
    return global.audio ? num(global.audio.currentTime, 0) : 0;
  }
  function playing() {
    var media = global.audio;
    if (media && !media.paused && !media.ended) return true;
    try { var f = fn('isPlaybackActive'); if (f) return !!f(); } catch (_) {}
    return !!global.isPlaying;
  }
  function lyricLines() {
    var src = global.lyricsLines || [], out = [];
    for (var i = 0; i < src.length; i++) {
      var l = src[i];
      if (!l || l.fallback || !l.text || !String(l.text).trim()) continue;
      out.push({ t: Math.max(0, num(l.t, 0)), text: String(l.text).trim() });
    }
    return out;
  }

  // ---------- Scene (built the first time the tree is chosen) ----------
  var built = false, active = false, running = false, layer, renderer, scene, camera, root;
  var bokeh, N, target, seed, delay, burstDir, burstLag, geo, treeMat, star, halo, snow, dust, comets = [];
  var TREE_H = 9, TREE_R = 3.6, BASE_Y = -4.6, TOP_Y = BASE_Y + TREE_H;
  var STAR = null, softTex = null;
  var isPhone = Math.min(global.innerWidth || 390, global.innerHeight || 844) < 700;

  function glowTex(cross) {
    var c = document.createElement('canvas'); c.width = c.height = 256; var g = c.getContext('2d');
    var rg = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    rg.addColorStop(0, 'rgba(255,250,235,1)'); rg.addColorStop(0.12, 'rgba(255,226,160,.85)');
    rg.addColorStop(0.4, 'rgba(255,190,90,.18)'); rg.addColorStop(1, 'rgba(255,170,60,0)');
    g.fillStyle = rg; g.fillRect(0, 0, 256, 256);
    if (cross) {
      g.globalCompositeOperation = 'lighter';
      [[256, 5], [5, 256]].forEach(function (wh) {
        var w = wh[0], h = wh[1];
        var lg = w > h ? g.createLinearGradient(0, 0, 256, 0) : g.createLinearGradient(0, 0, 0, 256);
        lg.addColorStop(0, 'rgba(255,220,150,0)'); lg.addColorStop(0.5, 'rgba(255,245,220,.95)'); lg.addColorStop(1, 'rgba(255,220,150,0)');
        g.fillStyle = lg; g.fillRect((256 - w) / 2, (256 - h) / 2, w, h);
      });
    }
    return new THREE.CanvasTexture(c);
  }

  var hazeTexCache = null;
  function hazeTex() {
    if (hazeTexCache) return hazeTexCache;
    var c = document.createElement('canvas'); c.width = c.height = 256; var g = c.getContext('2d');
    var rg = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    rg.addColorStop(0, 'rgba(255,255,255,.55)'); rg.addColorStop(0.35, 'rgba(255,255,255,.22)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = rg; g.fillRect(0, 0, 256, 256);
    return (hazeTexCache = new THREE.CanvasTexture(c));
  }
  var whiteTexCache = null;
  function whiteTex() {
    if (whiteTexCache) return whiteTexCache;
    var c = document.createElement('canvas'); c.width = c.height = 64; var g = c.getContext('2d');
    var rg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    rg.addColorStop(0, 'rgba(255,255,255,1)'); rg.addColorStop(0.25, 'rgba(255,252,245,.7)'); rg.addColorStop(1, 'rgba(255,250,240,0)');
    g.fillStyle = rg; g.fillRect(0, 0, 64, 64);
    return (whiteTexCache = new THREE.CanvasTexture(c));
  }
  // The star: a bright white core inside a wide warm bloom, a long soft horizontal flare that
  // fades at both ends, a shorter vertical one, and faint diagonal rays.
  function starTex() {
    var S = 1024, H = S / 2, c = document.createElement('canvas'); c.width = c.height = S; var g = c.getContext('2d');
    function glow(r, stops) {
      var rg = g.createRadialGradient(H, H, 0, H, H, r);
      stops.forEach(function (st) { rg.addColorStop(st[0], st[1]); });
      g.fillStyle = rg; g.fillRect(0, 0, S, S);
    }
    // A soft flare: an ellipse with a gentle, gaussian-like falloff — no hard centre line.
    function streak(sx, sy, alpha, rgb, angle) {
      g.save(); g.translate(H, H); if (angle) g.rotate(angle); g.scale(sx, sy);
      var rg = g.createRadialGradient(0, 0, 0, 0, 0, 1);
      rg.addColorStop(0, 'rgba(' + rgb + ',' + alpha + ')');
      rg.addColorStop(0.12, 'rgba(' + rgb + ',' + (alpha * 0.6) + ')');
      rg.addColorStop(0.4, 'rgba(' + rgb + ',' + (alpha * 0.16) + ')');
      rg.addColorStop(1, 'rgba(' + rgb + ',0)');
      g.fillStyle = rg; g.beginPath(); g.arc(0, 0, 1, 0, Math.PI * 2); g.fill(); g.restore();
    }
    // Broad warm halo — the main body of the light, soft and hazy.
    glow(H, [[0, 'rgba(255,236,200,.5)'], [0.09, 'rgba(255,221,165,.3)'], [0.26, 'rgba(255,203,130,.1)'], [0.6, 'rgba(255,188,108,.03)'], [1, 'rgba(255,180,100,0)']]);
    g.globalCompositeOperation = 'lighter';
    // One long soft horizontal flare and a shorter, fainter vertical one — both diffuse, no sharp line.
    streak(H - 1, 24, 0.4, '255,224,176');
    streak(H * 0.9, 10, 0.24, '255,238,206');
    streak(20, H * 0.52, 0.28, '255,224,176');
    streak(8, H * 0.44, 0.18, '255,238,206');
    // Warm, soft core — bright but bloomed, not a hard white pinpoint.
    glow(150, [[0, 'rgba(255,248,230,.85)'], [0.2, 'rgba(255,236,198,.5)'], [0.55, 'rgba(255,217,160,.18)'], [1, 'rgba(255,202,138,0)']]);
    glow(60, [[0, 'rgba(255,251,240,.98)'], [0.3, 'rgba(255,244,218,.6)'], [0.7, 'rgba(255,233,190,.16)'], [1, 'rgba(255,224,180,0)']]);
    var t = new THREE.CanvasTexture(c); t.minFilter = THREE.LinearFilter; return t;
  }

  function build() {
    if (built) return true;
    layer = document.createElement('canvas');
    layer.id = 'dm-tree-layer';
    layer.setAttribute('aria-hidden', 'true');
    try {
      renderer = new THREE.WebGLRenderer({ canvas: layer, antialias: false, powerPreference: 'high-performance' });
    } catch (_) { layer = null; return false; }
    // Soft glowing points look the same at 1.5x as at full Retina, at about half the pixels to draw.
    renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, isPhone ? 2 : 1.5));
    renderer.setClearColor(0x0a0d15, 1);
    var stage = document.getElementById('canvas-container');
    if (stage && stage.parentNode) stage.parentNode.insertBefore(layer, stage);
    else document.body.insertBefore(layer, document.body.firstChild);

    scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x0a0d15, 0.028);
    camera = new THREE.PerspectiveCamera(42, 1, 0.05, 200);
    root = new THREE.Group(); scene.add(root);
    STAR = new THREE.Vector3(0, TOP_Y + 0.35, 0);
    softTex = glowTex(false);

    // particles
    // A fir made of drooping branch tiers: lights gather in clumps along each tier, a bright spine
    // runs up the middle, a few loose sparkles float just outside, and a wide field of glitter
    // spreads over the ground around it.
    var TREE_N = isPhone ? 22000 : 40000, GROUND_N = isPhone ? 7000 : 13000, TIERS = 9;
    N = TREE_N + GROUND_N;
    target = new Float32Array(N * 3);
    var col = new Float32Array(N * 3), size = new Float32Array(N);
    seed = new Float32Array(N); delay = new Float32Array(N);
    burstDir = new Float32Array(N * 3); burstLag = new Float32Array(N);
    var warmGold = new THREE.Color('#ffbe55');
    var palette = ['#f2d596', '#e6be72', '#d6a85a', '#f6e2b4', '#c8994e', '#edd2a2'].map(function (c) { return new THREE.Color(c); });
    var clumps = [];
    for (var ti = 0; ti < TIERS; ti++) { var list = []; for (var ci = 0; ci < 6 + ti * 2; ci++) list.push(Math.random() * Math.PI * 2); clumps.push(list); }
    function tierRadius(tt) {                    // tt: 0 at the foot, 1 at the top
      var f = (1 - tt) * TIERS, u = f - Math.floor(f);  // u: 0 at a tier's top edge, 1 at its hem
      return { r: (1 - tt) * TREE_R * 1.1 * (0.48 + 0.52 * Math.pow(u, 0.7)), u: u, tier: Math.min(TIERS - 1, Math.floor(f)) };
    }
    for (var i = 0; i < N; i++) {
      var x, y, z, a, rr, sz, kind = Math.random(), ground = i >= TREE_N;
      if (ground) {
        a = Math.random() * Math.PI * 2; rr = 0.6 + Math.pow(Math.random(), 1.35) * 11;
        x = Math.cos(a) * rr * 1.15; z = Math.sin(a) * rr * 0.7; y = BASE_Y - 0.15 + gauss() * 0.06;
        sz = Math.random() < 0.06 ? rnd(2.2, 3.4) : rnd(0.9, 2.0);
      } else {
        var tt = Math.pow(Math.random(), 0.82), tr;
        if (kind < 0.7) {                         // clumps on the branch tiers, crowding toward each hem
          var tier = Math.min(TIERS - 1, Math.floor(Math.pow(Math.random(), 0.7) * TIERS));
          var uu = Math.pow(Math.random(), 0.5);
          tt = 1 - (tier + uu) / TIERS; tr = tierRadius(Math.min(0.999, Math.max(0, tt)));
          var cl = clumps[tr.tier]; a = cl[(Math.random() * cl.length) | 0] + gauss() * 0.34;
          rr = tr.r * Math.sqrt(rnd(0.55, 1.04)) * (0.88 + 0.16 * Math.sin(a * 5 + tier * 1.7));
          y = BASE_Y + tt * TREE_H - tr.u * (0.2 + 0.35 * Math.abs(Math.sin(a * 3 + tier))) * (rr / Math.max(0.3, tr.r)) + gauss() * 0.1; sz = rnd(0.9, 2.3);
        } else {
          tr = tierRadius(tt); y = BASE_Y + tt * TREE_H;
          if (kind < 0.83) {                      // the body of the tree, dimmer and finer
            a = Math.random() * Math.PI * 2; rr = tr.r * Math.sqrt(Math.random()) * 0.85; sz = rnd(0.5, 1.2);
          } else if (kind < 0.92) {               // loose sparkles just outside the branches
            a = Math.random() * Math.PI * 2; rr = tr.r * rnd(1.06, 1.4); sz = rnd(2.0, 3.8);
          } else {                                // a soft glow near the top
            tt = 0.7 + Math.random() * 0.3; tr = tierRadius(tt); y = BASE_Y + tt * TREE_H;
            a = Math.random() * Math.PI * 2; rr = tr.r * Math.sqrt(Math.random()) * 0.6; sz = rnd(1.2, 2.4);
          }
        }
        x = Math.cos(a) * rr + gauss() * 0.05; z = Math.sin(a) * rr + gauss() * 0.05;
      }
      var i3 = i * 3; target[i3] = x; target[i3 + 1] = y; target[i3 + 2] = z;
      var c = palette[(Math.random() * palette.length) | 0].clone();
      // warmer gold toward the top, silver-white lower down
      if (!ground) c.lerp(warmGold, (0.25 + 0.6 * Math.max(0, (y - BASE_Y) / TREE_H)) * Math.random());
      col[i3] = c.r; col[i3 + 1] = c.g; col[i3 + 2] = c.b;
      seed[i] = Math.random() * 1000; size[i] = sz;
      delay[i] = ground ? 1.3 + Math.random() * 0.9 : (1 - (y - BASE_Y) / TREE_H) * 1.1 + Math.random() * 0.5;
      var dx = x + gauss() * 0.6, dy = (y - BASE_Y - TREE_H * 0.4) * 0.35 + gauss() * 0.8, dz = z + gauss() * 0.6;
      var dl = Math.hypot(dx, dy, dz) || 1, k = ground ? rnd(0.1, 0.5) : rnd(0.7, 3.0);
      burstDir[i3] = dx / dl * k; burstDir[i3 + 1] = dy / dl * k; burstDir[i3 + 2] = dz / dl * k; burstLag[i] = Math.random() * 0.45;
    }
    geo = new THREE.BufferGeometry();
    // Every particle's motion (growing out of the star, the burst, the drift) is worked out on the
    // graphics card from these fixed values, so nothing is recomputed or re-sent each frame.
    geo.setAttribute('position', new THREE.BufferAttribute(target, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aDelay', new THREE.BufferAttribute(delay, 1));
    geo.setAttribute('aLag', new THREE.BufferAttribute(burstLag, 1));
    geo.setAttribute('aBurst', new THREE.BufferAttribute(burstDir, 3));
    treeMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true,
      uniforms: { uTime: { value: 0 }, uGrow: { value: -1 }, uBurstT: { value: 99 }, uStar: { value: STAR.clone() },
        uPx: { value: renderer.getPixelRatio() }, uBeat: { value: 0 }, uFlash: { value: 0 } },
      vertexShader: [
        'attribute float aSeed, aSize, aDelay, aLag; attribute vec3 aBurst; varying vec3 vCol; varying float vA;',
        'uniform float uTime, uGrow, uBurstT, uPx, uBeat, uFlash; uniform vec3 uStar;',
        'float easeOut(float x){ x = clamp(x, 0.0, 1.0); float y = 1.0 - x; return 1.0 - y*y*y; }',
        'void main(){',
        '  float k = easeOut((uGrow - aDelay) / 1.6);',
        '  vec3 p = mix(uStar, position, k);',
        '  float bt = uBurstT - aLag * 0.25;',
        '  if (bt > 0.0 && bt < 2.6) {',
        '    float b = bt < 0.35 ? easeOut(bt / 0.35) : 1.0 - smoothstep(0.0, 1.0, (bt - 0.35 - aLag) / 1.5);',
        '    p += aBurst * b;',
        '  }',
        '  float j = 0.025 + 0.32 * (1.0 - k) * min(1.0, k * 6.0);',
        '  p += vec3(sin(uTime*0.9 + aSeed), cos(uTime*0.7 + aSeed*1.3) * 0.6, sin(uTime*0.8 + aSeed*0.7)) * j;',
        '  vec4 mv = modelViewMatrix * vec4(p, 1.0); float d = -mv.z;',
        '  float tw = 0.55 + 0.45*sin(uTime*2.3 + aSeed);',
        '  float s = aSize * (1.0 + 0.3*uBeat + 0.6*uFlash) * (0.8 + 0.4*tw);',
        '  gl_PointSize = min(s * uPx * 34.0 / d, 7.0*uPx*aSize);',
        '  gl_Position = projectionMatrix * mv;',
        '  vCol = color * (0.8 + 0.5*uFlash);',
        '  vA = (0.36 + 0.3*tw) * smoothstep(0.25, 1.6, d);',
        '}'].join('\n'),
      fragmentShader: 'varying vec3 vCol; varying float vA; void main(){ float d = length(gl_PointCoord-0.5); float a = smoothstep(0.5,0.0,d); gl_FragColor = vec4(vCol, a*a*vA); }'
    });
    var pts = new THREE.Points(geo, treeMat); pts.frustumCulled = false; root.add(pts);

    star = new THREE.Sprite(new THREE.SpriteMaterial({ map: starTex(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    star.position.copy(STAR); root.add(star);
    halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.5 }));
    halo.position.copy(STAR); halo.scale.set(5, 5, 1); root.add(halo);
    function makeDust(n, spread, sz, alpha, color) {
      var g = new THREE.BufferGeometry(), p = new Float32Array(n * 3);
      for (var j = 0; j < n; j++) { p[j * 3] = rnd(-spread, spread); p[j * 3 + 1] = rnd(-8, 14); p[j * 3 + 2] = rnd(-spread, spread * 0.5); }
      g.setAttribute('position', new THREE.BufferAttribute(p, 3));
      var m = new THREE.Points(g, new THREE.PointsMaterial({ size: sz, color: color, transparent: true, opacity: alpha, depthWrite: false, blending: THREE.AdditiveBlending, map: softTex }));
      scene.add(m); return m;
    }
    dust = makeStars(isPhone ? 1600 : 2600);
    snow = makeDust(isPhone ? 1300 : 2200, 18, 0.1, 0.9, 0xffffff);
    bokeh = makeDust(isPhone ? 110 : 220, 18, 0.42, 0.26, 0xfff6e8);
    // A warm glow around the tree and a thin mist over the glittering ground.
    var haze = new THREE.Sprite(new THREE.SpriteMaterial({ map: hazeTex(), color: 0xffcf8a, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.2 }));
    haze.position.set(0, 1.0, -0.6); haze.scale.set(12, 15, 1); root.add(haze);
    var mist = new THREE.Mesh(new THREE.PlaneGeometry(34, 34), new THREE.MeshBasicMaterial({ map: hazeTex(), color: 0xdfe6f5, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.2 }));
    mist.rotation.x = -Math.PI / 2; mist.position.y = BASE_Y - 0.05; root.add(mist);

    // Two streams of light spiral down around the tree, along the same path the lyrics take:
    // one hugging the words, one sweeping wider. Bright runs travel along them.
    comets = [{ extra: 1.0, phase: 2.2, speed: -0.045, w: 0.022 }].map(function (c) {
      var n = isPhone ? 3500 : 6000, g = new THREE.BufferGeometry(), p = new Float32Array(n * 3), cl = new Float32Array(n * 3), u = new Float32Array(n);
      for (var j = 0; j < n; j++) {
        var tt = u[j] = Math.random(), a = tt * Math.PI * 2 * RIB_TURNS + c.phase, r = (1 - tt) * TREE_R * 1.08 + 0.45 + c.extra * (0.6 + 0.4 * (1 - tt)) + gauss() * c.w;
        p[j * 3] = Math.cos(a) * r; p[j * 3 + 1] = BASE_Y + 0.35 + tt * (TREE_H - 1.1) + gauss() * 0.015; p[j * 3 + 2] = Math.sin(a) * r;
      }
      g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('color', new THREE.BufferAttribute(cl, 3));
      var line = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.075, map: whiteTex(), vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      line.frustumCulled = false; root.add(line);
      c.n = n; c.line = line; c.cl = cl; c.u = u; return c;
    });

    buildRibbonPath();
    resize();
    global.addEventListener('resize', resize);
    built = true;
    return true;
  }


  // Faint stars all around, each twinkling at its own pace; a few sparkle brighter now and then.
  var starMat = null;
  function makeStars(n) {
    var g = new THREE.BufferGeometry(), p = new Float32Array(n * 3), c = new Float32Array(n * 3);
    var phase = new Float32Array(n), speed = new Float32Array(n), sz = new Float32Array(n), br = new Float32Array(n);
    var tints = ['#fff3dc', '#ffe2a8', '#ffd98a', '#e4ecff'].map(function (h) { return new THREE.Color(h); });
    for (var i = 0; i < n; i++) {
      var u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = rnd(14, 46), q = Math.sqrt(1 - u * u);
      p[i * 3] = Math.cos(a) * q * r; p[i * 3 + 1] = u * r * 0.75 + 1.5; p[i * 3 + 2] = Math.sin(a) * q * r;
      var col = tints[(Math.random() * tints.length) | 0];
      c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b;
      var sparkle = Math.random() < 0.07;
      phase[i] = Math.random() * 100; speed[i] = rnd(0.6, 2.2);
      sz[i] = sparkle ? rnd(4.5, 7.0) : rnd(1.8, 3.2); br[i] = sparkle ? rnd(1.0, 1.4) : rnd(0.5, 1.0);
    }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    g.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1)); g.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1));
    g.setAttribute('aSize', new THREE.BufferAttribute(sz, 1)); g.setAttribute('aBright', new THREE.BufferAttribute(br, 1));
    starMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true,
      uniforms: { uTime: { value: 0 }, uPx: { value: renderer.getPixelRatio() }, uFade: { value: 0 } },
      vertexShader: 'attribute float aPhase, aSpeed, aSize, aBright; uniform float uTime, uPx, uFade; varying float vA; varying vec3 vC;' +
        'void main(){ float tw = 0.5 + 0.5*sin(uTime*aSpeed + aPhase); tw = 0.3 + 0.7*tw*tw*tw;' +
        ' gl_PointSize = aSize * uPx * (0.75 + 0.5*tw); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0);' +
        ' vA = aBright * tw * uFade; vC = color; }',
      fragmentShader: 'varying float vA; varying vec3 vC; void main(){ float d = length(gl_PointCoord-0.5); float a = smoothstep(0.5,0.0,d); a = a*a*(0.6+0.4*a); gl_FragColor = vec4(vC, a*vA); }'
    });
    var pts = new THREE.Points(g, starMat); pts.frustumCulled = false; root.add(pts);
    return pts;
  }

  // ---------- Lyrics ----------
  function textTexture(str, fs) {
    var c = document.createElement('canvas'), g = c.getContext('2d');
    var font = function (s) { return '500 ' + s + 'px -apple-system,"PingFang SC","Hiragino Sans GB","Helvetica Neue",sans-serif'; };
    g.font = font(fs);
    var w = g.measureText(str).width + fs;
    if (w > 4096) { fs = Math.floor(fs * 4096 / w); g.font = font(fs); w = g.measureText(str).width + fs; }
    c.width = Math.min(4096, Math.ceil(w)); c.height = Math.round(fs * 1.5);
    g.font = font(fs); g.textBaseline = 'middle'; g.shadowColor = 'rgba(255,255,255,.55)'; g.shadowBlur = fs * 0.25; g.fillStyle = '#f2efe8';
    g.fillText(str, fs / 2, c.height / 2);
    var tex = new THREE.CanvasTexture(c); tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
    return { t: tex, aspect: c.width / c.height };
  }

  // spiral ribbon: each line is printed on a strip that winds up around the tree
  var RIB_TURNS = 4.2, RIB_H = 0.62, RIB_SEG = 90, SAMP = 3000, ribT, ribS, RIB_LEN = 1, ribbons = [];
  function ribP(tt) { var a = tt * Math.PI * 2 * RIB_TURNS, r = (1 - tt) * TREE_R * 1.08 + 0.45; return [Math.cos(a) * r, BASE_Y + 0.35 + tt * (TREE_H - 1.1), Math.sin(a) * r]; }
  function buildRibbonPath() {
    ribT = new Float32Array(SAMP + 1); ribS = new Float32Array(SAMP + 1);
    var prev = ribP(0), s = 0;
    for (var i = 0; i <= SAMP; i++) { var tt = i / SAMP, p = ribP(tt); s += Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]); ribT[i] = tt; ribS[i] = s; prev = p; }
    RIB_LEN = ribS[SAMP];
  }
  function tAt(s) {
    if (s <= 0) return 0; if (s >= RIB_LEN) return 1;
    var lo = 0, hi = SAMP; while (hi - lo > 1) { var m = (lo + hi) >> 1; if (ribS[m] < s) lo = m; else hi = m; }
    return ribT[lo] + (ribT[hi] - ribT[lo]) * (s - ribS[lo]) / (ribS[hi] - ribS[lo]);
  }
  function ribbonMat(tex) {
    return new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { map: { value: tex }, uOp: { value: 0 } },
      vertexShader: 'varying vec2 vUv; varying float vF, vD; void main(){ vUv=uv; vec4 mv=modelViewMatrix*vec4(position,1.0); vD=-mv.z; vF=dot(normalize(normalMatrix*normal), normalize(-mv.xyz)); gl_Position=projectionMatrix*mv; }',
      fragmentShader: 'uniform sampler2D map; uniform float uOp; varying vec2 vUv; varying float vF, vD; void main(){ vec4 c=texture2D(map,vUv); float face = vF>0.0 ? 1.0 : 0.3; float fog=exp(-vD*0.02); float near=smoothstep(0.4,1.8,vD); gl_FragColor=vec4(c.rgb, c.a*uOp*face*near*fog*0.85); }'
    });
  }
  function addRibbon(str, seconds) {
    var tx = textTexture(str, 92), L = tx.aspect * RIB_H;
    var g = new THREE.BufferGeometry(), n = (RIB_SEG + 1) * 2;
    var p = new Float32Array(n * 3), nm = new Float32Array(n * 3), uv = new Float32Array(n * 2), idx = [];
    for (var i = 0; i <= RIB_SEG; i++) {
      uv[i * 4] = i / RIB_SEG; uv[i * 4 + 1] = 1; uv[i * 4 + 2] = i / RIB_SEG; uv[i * 4 + 3] = 0;
      if (i < RIB_SEG) { var a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nm, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx);
    var mesh = new THREE.Mesh(g, ribbonMat(tx.t)); mesh.frustumCulled = false; mesh.renderOrder = 4; root.add(mesh);
    // long lines climb faster so the next line never lands on top of this one
    var speed = clamp((L + 2.5) / Math.max(2, seconds || 5), 2.0, 5.0);
    ribbons.push({ mesh: mesh, L: L, head: L + 1.0, age: 0, dead: false, speed: speed });
    if (ribbons.length > 9) ribbons[0].dead = true;
  }
  function layRibbon(rb) {
    var P = rb.mesh.geometry.attributes.position.array, Nm = rb.mesh.geometry.attributes.normal.array;
    for (var i = 0; i <= RIB_SEG; i++) {
      // the start of the line leads, so the words read left to right as they climb
      var s = rb.head - (i / RIB_SEG) * rb.L, tt = tAt(s), e = 0.0008;
      var c = ribP(tt), a = ribP(Math.min(1, tt + e)), b = ribP(Math.max(0, tt - e));
      var tx = a[0] - b[0], ty = a[1] - b[1], tz = a[2] - b[2], tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
      var ang = tt * Math.PI * 2 * RIB_TURNS, nx = Math.cos(ang), nz = Math.sin(ang);
      var bx = ty * nz, by = tz * nx - tx * nz, bz = -ty * nx, bl = Math.hypot(bx, by, bz) || 1; bx /= bl; by /= bl; bz /= bl;
      var h = RIB_H / 2, k = i * 6;
      P[k] = c[0] + bx * h; P[k + 1] = c[1] + by * h; P[k + 2] = c[2] + bz * h;
      P[k + 3] = c[0] - bx * h; P[k + 4] = c[1] - by * h; P[k + 5] = c[2] - bz * h;
      Nm[k] = Nm[k + 3] = nx; Nm[k + 1] = Nm[k + 4] = 0; Nm[k + 2] = Nm[k + 5] = nz;
    }
    rb.mesh.geometry.attributes.position.needsUpdate = true; rb.mesh.geometry.attributes.normal.needsUpdate = true;
  }
  function dropRibbon(rb) { root.remove(rb.mesh); rb.mesh.geometry.dispose(); rb.mesh.material.uniforms.map.value.dispose(); rb.mesh.material.dispose(); }
  function clearRibbons() { ribbons.forEach(dropRibbon); ribbons = []; }

  // centred lines: the current line floats in the middle of the tree, the next one waits below
  var centreCur = null, centreNext = null;
  function centreMesh(str) {
    var tx = textTexture(str, 96);
    var m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tx.t, transparent: true, depthWrite: false, depthTest: false, opacity: 0 }));
    m.renderOrder = 6; m.userData.aspect = tx.aspect; m.userData.text = str; scene.add(m); return m;
  }
  function dropMesh(m) { if (!m) return; scene.remove(m); m.geometry.dispose(); m.material.map.dispose(); m.material.dispose(); }
  var fading = [];
  function setCentre(cur, next) {
    if (!centreCur || centreCur.userData.text !== cur) { if (centreCur) fading.push(centreCur); centreCur = cur ? centreMesh(cur) : null; }
    if (!centreNext || centreNext.userData.text !== next) { if (centreNext) fading.push(centreNext); centreNext = next ? centreMesh(next) : null; }
  }

  // ---------- Interaction ----------
  var yaw = 0, pitch = 0.32, homeDist = 26, dist = 26, targetDist = 26, lookY = -0.2, targetLook = -0.2, vel = 0;
  var lyricMode = 'spiral', modeFade = 1, burstT = 99, idle = 0, dive = null, zoomOut = 1;
  try { var z = global.localStorage.getItem(ZOOM_KEY); if (z) zoomOut = clamp(num(z, 1), 0.1, 1.5); } catch (_) {}
  var drag = null, paint = [], lastTapAt = 0, t0 = 0, lastFrame = 0;

  function resize() {
    if (!renderer) return;
    var w = global.innerWidth || 390, h = global.innerHeight || 844;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    var wasHome = Math.abs(targetDist - homeDist) < 0.01;
    homeDist = w < h ? 26 : 17;
    if (wasHome && !dive) targetDist = homeDist * zoomOut;
  }
  function onVisuals(event) {
    var stage = document.getElementById('canvas-container'), el = event.target;
    if (!el) return false;
    if (stage && stage.contains(el)) return true;
    // The bare background around the stage counts too (never a button, panel or the home screen).
    return el === document.body || el === document.documentElement || el.id === 'desktop-window-shell' || el.id === 'dm-tree-layer';
  }
  function ndc(e) { return [e.clientX / (global.innerWidth || 1) * 2 - 1, -(e.clientY / (global.innerHeight || 1)) * 2 + 1]; }
  function poke() { idle = 0; if (dive && !dive.manual) { dive = null; targetDist = homeDist * zoomOut; targetLook = -0.2; } }

  document.addEventListener('pointerdown', function (e) {
    if (!active || !e.isPrimary || !onVisuals(e)) { drag = null; return; }
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0, at: Date.now(), mouse: e.pointerType === 'mouse' };
    poke();
  }, true);
  document.addEventListener('pointermove', function (e) {
    if (!active) return;
    if (!drag || e.pointerId !== drag.id) {
      return;
    }
    var dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
    drag.moved += Math.abs(dx) + Math.abs(dy); poke();
    if (drag.pinching) return;
    yaw += dx * 0.005; vel = dx * 0.005; pitch = clamp(pitch + dy * 0.0025, -0.35, 0.65);
  }, true);
  function endDrag(e) {
    if (!drag || (e && e.pointerId !== drag.id)) return;
    var quick = drag.moved < 10 && Date.now() - drag.at < 350 && !drag.pinching, mouse = drag.mouse;
    drag = null;
    // A click on the visuals leaves full screen, as with the other effects (touch is handled below).
    if (quick && mouse && active && global.immersiveMode) {
      var leave = fn('setImmersiveMode');
      if (leave) global.setTimeout(function () { if (global.immersiveMode) leave(false); }, 0);
    }
    if (!quick || !active) return;
    var now = Date.now();
    if (now - lastTapAt < 320) { lastTapAt = 0; burst(); } else lastTapAt = now;
  }
  document.addEventListener('pointerup', endDrag, true);
  document.addEventListener('pointercancel', endDrag, true);
  document.addEventListener('touchstart', function (e) { if (active && e.touches.length > 1 && drag) drag.pinching = true; }, { capture: true, passive: true });

  // Full screen: a quick tap on the visuals brings the buttons back, as with the other effects.
  var UI = '#bottom-bar, #bottom-handle, #fx-panel, #fx-fab, #top-right, #search-area, #playlist-panel, #dm-shelf-btn, ' +
    '#empty-home, #mini-queue-popover, .am-modal, #mineradio-account-modal, .modal-mask, #dm-peace, button, input, select, textarea, a';
  var touch = null;
  document.addEventListener('touchstart', function (e) {
    touch = active && e.touches.length === 1 && !(e.target.closest && e.target.closest(UI))
      ? { x: e.touches[0].clientX, y: e.touches[0].clientY, at: Date.now() } : null;
  }, { capture: true, passive: true });
  document.addEventListener('touchmove', function (e) {
    if (!touch || e.touches.length !== 1) { touch = null; return; }
    var p = e.touches[0];
    if (Math.abs(p.clientX - touch.x) > 10 || Math.abs(p.clientY - touch.y) > 10) touch = null;
  }, { capture: true, passive: true });
  document.addEventListener('touchend', function () {
    var quick = touch && Date.now() - touch.at < 350;
    touch = null;
    if (!quick || !active || !global.immersiveMode) return;
    var leave = fn('setImmersiveMode');
    if (leave) global.setTimeout(function () { if (global.immersiveMode) leave(false); }, 0);
  }, { capture: true, passive: true });

  // Pinch (it arrives as the wheel zoom the other effects use) or scroll: zoom, even inside the tree.
  var saveZoomTimer = 0;
  document.addEventListener('wheel', function (e) {
    if (!active) return;
    var stage = document.getElementById('canvas-container');
    var fromStage = global.__dmPinchWheel || (stage && stage.contains(e.target)) || e.target === document.body;
    if (!fromStage) return;
    e.preventDefault(); e.stopImmediatePropagation(); poke();
    var step = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    dive = null;
    targetDist = clamp(targetDist * Math.exp(step / 420), 2.6, 40);
    zoomOut = targetDist / homeDist;
    global.clearTimeout(saveZoomTimer);
    saveZoomTimer = global.setTimeout(function () { try { global.localStorage.setItem(ZOOM_KEY, String(zoomOut)); } catch (_) {} }, 400);
  }, { capture: true, passive: false });

  function burst() {
    if (burstT < 2.2) return;
    burstT = 0;
    global.setTimeout(function () {
      lyricMode = lyricMode === 'spiral' ? 'centre' : 'spiral'; modeFade = 0;
      toast(lyricMode === 'spiral' ? 'Spiral lyrics' : 'Centred lyrics', lyricMode === 'spiral' ? '螺旋歌词' : '居中歌词');
    }, 450);
  }

  // ---------- Loop ----------
  var M = null, lyricKey = '', lines = [], lineIdx = -2, noLyricClock = 0, beatPhase = 0, freq = null, pendingIdx = -3, pendingSince = 0, lastBuildAt = -1;

  function audioLevel(dt) {
    var analyser = global.analyser, level = 0;
    if (analyser && typeof analyser.getByteFrequencyData === 'function') {
      try {
        if (!freq || freq.length !== analyser.frequencyBinCount) freq = new Uint8Array(analyser.frequencyBinCount);
        analyser.getByteFrequencyData(freq);
        var n = Math.max(4, Math.floor(freq.length * 0.06)), s = 0;
        for (var i = 1; i < n; i++) s += freq[i];
        level = s / (n - 1) / 255;
      } catch (_) { level = 0; }
    }
    if (level > 0.02) return Math.pow(clamp((level - 0.25) * 1.8, 0, 1), 1.6);
    // Apple Music plays outside the page (no spectrum): a gentle pulse while the song plays.
    if (!playing()) return 0;
    beatPhase += dt * (98 / 60);
    return Math.pow(Math.max(0, Math.sin(beatPhase * Math.PI * 2)), 8);
  }

  function updateLyrics(dt) {
    var src = global.lyricsLines || [];
    var song = currentSong();
    var key = (song ? (song.id || song.name || '') : '') + ':' + src.length + ':' + (src[0] ? src[0].t + src[0].text : '');
    if (key !== lyricKey) { lyricKey = key; lines = lyricLines(); lineIdx = -2; clearRibbons(); }
    if (t0 < 3.4) return;
    if (!lines.length) {
      // No lyrics: the song's name winds up the tree now and then.
      noLyricClock -= dt;
      if (noLyricClock <= 0 && song) {
        noLyricClock = 9;
        var label = [song.name || song.title || '', song.artist || ''].filter(Boolean).join(' · ');
        if (label) addRibbon(label, 9);
        setCentre(label, '');
      }
      return;
    }
    var p = position() + 0.15, i = -1;
    for (var k = 0; k < lines.length; k++) { if (lines[k].t <= p) i = k; else break; }
    if (i === lineIdx) { pendingIdx = -3; return; }
    // Dragging the progress bar (or any jump) runs through many lines a second: keep what's shown
    // until the finger lifts and the line holds still for a moment, so no texture is built per line.
    var drag = global.progressDragState, scrubbing = !!(drag && drag.active);
    var jumped = Math.abs(i - lineIdx) > 1 || lineIdx < -1;
    if (i !== pendingIdx) { pendingIdx = i; pendingSince = t0; }
    if (scrubbing || (jumped && t0 - pendingSince < 0.3)) return;
    if (t0 - lastBuildAt < 0.12) return;
    lastBuildAt = t0;
    {
      lineIdx = i;
      if (jumped) clearRibbons();
      if (i >= 0) {
        var next = lines[i + 1], secs = next ? next.t - lines[i].t : 5;
        addRibbon(lines[i].text, secs);
        setCentre(lines[i].text, next ? next.text : '');
      } else setCentre('', lines[0] ? lines[0].text : '');
    }
  }

  function frame(now) {
    if (!running) return;
    global.requestAnimationFrame(frame);
    if (document.hidden) { lastFrame = now; return; }
    var dt = Math.min((now - (lastFrame || now)) / 1000, 0.05); lastFrame = now;
    t0 += dt; idle += dt; burstT += dt;
    var beat = audioLevel(dt);

    root.rotation.y = yaw;
    treeMat.uniforms.uGrow.value = t0 - 0.8; treeMat.uniforms.uBurstT.value = burstT;
    treeMat.uniforms.uTime.value = t0; treeMat.uniforms.uBeat.value = beat;
    treeMat.uniforms.uFlash.value = burstT < 1.2 ? Math.exp(-burstT * 3) : 0;
    var sp = (t0 < 1.2 ? 0.4 + t0 * 0.5 : 1) * (1 + 0.03 * Math.sin(t0 * 1.6) + 0.05 * beat);
    star.scale.set(7.2 * sp, 7.2 * sp, 1);
    halo.material.opacity = 0.18 + 0.1 * beat;
    // Turns only when the person turns it (a flick keeps it gliding for a moment, then it stops).
    if (!drag) { vel *= 0.92; if (Math.abs(vel) < 1e-4) vel = 0; yaw += vel; }

    comets.forEach(function (c) {
      var cl = c.cl, fade = smooth((t0 - 2.5) / 2), shift = t0 * c.speed;
      for (var m = 0; m < c.n; m++) {
        var tt = c.u[m], ph = ((tt * 3 - shift) % 1 + 1) % 1;
        var v = (0.22 + 0.6 * Math.pow(Math.max(0, 1 - ph / 0.5), 1.6)) * fade * smooth(tt / 0.06) * smooth((1 - tt) / 0.08);
        cl[m * 3] = v; cl[m * 3 + 1] = v * 0.88; cl[m * 3 + 2] = v * 0.66;
      }
      c.line.geometry.attributes.color.needsUpdate = true;
    });
    var sa = snow.geometry.attributes.position.array;
    for (var f = 0; f < sa.length; f += 3) { sa[f + 1] -= dt * (0.5 + ((f * 13) % 7) * 0.08); sa[f] += Math.sin(t0 + f) * dt * 0.12; if (sa[f + 1] < -7) sa[f + 1] = 13; }
    snow.geometry.attributes.position.needsUpdate = true; dust.rotation.y = t0 * 0.004; bokeh.rotation.y = t0 * 0.006;
    starMat.uniforms.uTime.value = t0; starMat.uniforms.uFade.value = smooth((t0 - 0.5) / 2.5);

    if (Math.floor(t0) !== Math.floor(t0 - dt)) quietStage();

    // lyrics
    updateLyrics(dt);
    modeFade = Math.min(1, modeFade + dt * 1.2);
    var hide = burstT < 1.6 ? smooth(Math.abs(burstT - 0.45) / 0.6) : 1;
    var spiralOn = (lyricMode === 'spiral' ? modeFade : 1 - modeFade) * hide;
    var centreOn = (lyricMode === 'centre' ? modeFade : 1 - modeFade) * hide;
    for (var r = 0; r < ribbons.length; r++) {
      var rb = ribbons[r];
      rb.age += dt; rb.head += dt * rb.speed; if (spiralOn > 0.001) layRibbon(rb);
      var tail = rb.head - rb.L, out = 1 - smooth((tail - RIB_LEN * 0.78) / (RIB_LEN * 0.1));
      rb.mesh.material.uniforms.uOp.value = smooth(rb.age / 1.2) * out * spiralOn * (rb.dead ? 0 : 1);
      if (tail > RIB_LEN * 0.9) rb.dead = true;
    }
    for (var r2 = ribbons.length - 1; r2 >= 0; r2--) if (ribbons[r2].dead) { dropRibbon(ribbons[r2]); ribbons.splice(r2, 1); }

    var D = Math.max(2.2, Math.min(dist - 0.5, 14)), visH = 2 * D * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), visW = visH * camera.aspect;
    var fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion), upv = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    function place(m, op, hgt, off) {
      var wd = Math.min(m.userData.aspect * hgt, visW * 0.84), ht = wd / m.userData.aspect;
      m.scale.set(wd, ht, 1); m.position.copy(camera.position).addScaledVector(fwd, D).addScaledVector(upv, off); m.quaternion.copy(camera.quaternion);
      m.material.opacity += (op - m.material.opacity) * Math.min(1, dt * 6);
    }
    if (centreCur) place(centreCur, centreOn, visH * 0.05, -visH * 0.04);
    if (centreNext) place(centreNext, 0.38 * centreOn, visH * 0.036, -visH * 0.105);
    for (var fi = fading.length - 1; fi >= 0; fi--) { var fm = fading[fi]; fm.material.opacity -= dt * 3; if (fm.material.opacity <= 0) { dropMesh(fm); fading.splice(fi, 1); } }

    // camera: zoom comes only from the person (pinch or scroll); nothing moves it by itself
    var kd = 1 - Math.exp(-dt * (dive ? 1.1 : 4)); dist += (targetDist - dist) * kd; lookY += (targetLook - lookY) * kd;
    var pp = dive ? pitch * 0.35 : pitch;
    camera.position.set(0, lookY + 0.2 + Math.sin(pp) * dist, Math.cos(pp) * dist);
    camera.lookAt(0, lookY, 0);
    renderer.render(scene, camera);
  }

  // ---------- On / off ----------
  // While the tree draws, the 3D stage underneath switches quietly to the app's own empty "Void"
  // preset (no particles) and keeps running as usual, so seeking, lyrics timing and full screen
  // behave exactly as with every other visual. The preset that was on comes back afterwards.
  // (Putting the stage to sleep instead made seeking wait for lyrics that never moved.)
  var stopTimer = 0, savedPreset = null;
  function voidPresetIndex() {
    var meta = global.presetMeta;
    if (!Array.isArray(meta)) return -1;
    for (var i = 0; i < meta.length; i++) if (meta[i] && meta[i].id === 'void') return i;
    return -1;
  }
  var QUIET = { silent: true, noSave: true, skipTransition: true, preserveCamera: true };
  function quietStage() {
    var v = voidPresetIndex(), set = fn('setPreset'), f = global.fx;
    if (v < 0 || !set || !f || Number(f.preset) === v) return;
    if (savedPreset === null) savedPreset = Number(f.preset);
    try { set(v, QUIET); } catch (_) {}
  }
  function restoreStage() {
    var v = voidPresetIndex(), set = fn('setPreset'), f = global.fx, back = savedPreset;
    savedPreset = null;
    if (back === null || back === v || !set || !f || Number(f.preset) !== v) return;
    try { set(back, QUIET); } catch (_) {}
  }
  function restart() {
    // grow again from the star each time the tree is chosen
    t0 = 0; burstT = 99; idle = 0; dive = null; lineIdx = -2; lyricKey = '';
    clearRibbons(); setCentre('', '');
    targetDist = dist = homeDist * zoomOut; lookY = targetLook = -0.2;
  }
  function setActive(on) {
    on = !!on;
    if (on && !build()) { toast('This device can\u2019t draw Christmas Galaxy', '这台设备暂时画不了圣诞星河'); return; }
    if (on === active) { markCard(); return; }
    active = on;
    document.documentElement.classList.toggle('dm-tree-visual', on);
    try { global.localStorage.setItem(SAVED_KEY, on ? '1' : '0'); } catch (_) {}
    if (on) quietStage(); else restoreStage();
    global.clearTimeout(stopTimer);
    if (on) {
      restart();
      if (!running) { running = true; lastFrame = 0; global.requestAnimationFrame(frame); }
    } else {
      stopTimer = global.setTimeout(function () { if (!active) running = false; }, 700);
    }
    markCard();
  }

  // ---------- Visual presets → Winter Tree ----------
  var ICON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M12 2.5l1.1 2.2 2.4.35-1.75 1.7.4 2.4L12 8l-2.15 1.15.4-2.4L8.5 5.05l2.4-.35z"/><path d="M12 9.5l-4 5h2.2L6.5 19h11l-3.7-4.5H16z"/><path d="M12 19v2.5"/></svg>';
  function card() { return document.querySelector('#preset-grid [data-preset-id="winter-tree"]'); }
  var marking = false;
  function markCard() {
    var mine = card();
    if (!mine || marking) return;
    marking = true;
    if (mine.classList.contains('active') !== active) mine.classList.toggle('active', active);
    if (mine.getAttribute('aria-pressed') !== String(active)) mine.setAttribute('aria-pressed', String(active));
    if (active) {
      document.querySelectorAll('#preset-grid .preset-card').forEach(function (other) {
        if (other === mine) return;
        if (other.classList.contains('active')) other.classList.remove('active');
        if (other.getAttribute('aria-pressed') === 'true') other.setAttribute('aria-pressed', 'false');
      });
    }
    marking = false;
  }
  function presetCard() {
    var grid = document.getElementById('preset-grid');
    if (!grid) return false;
    if (card()) { markCard(); return true; }
    var mine = document.createElement('div');
    mine.className = 'preset-card dm-tree-preset';
    mine.setAttribute('role', 'button');
    mine.setAttribute('tabindex', '0');
    mine.setAttribute('aria-pressed', 'false');
    mine.setAttribute('data-preset-id', 'winter-tree');
    mine.innerHTML = '<div class="pc-icon">' + ICON + '</div><div class="pc-name"></div><div class="pc-desc"></div>';
    function label() {
      mine.querySelector('.pc-name').textContent = t('Christmas Galaxy', '圣诞星河');
      mine.querySelector('.pc-desc').textContent = t('Particle Christmas tree · lyrics swirl around it', '粒子圣诞树 · 歌词环绕');
    }
    label();
    new global.MutationObserver(label).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
    function choose(event) {
      event.preventDefault(); event.stopPropagation();
      var first = !active; setActive(true);
      if (first) toast('Drag to turn · double-tap to burst · pinch to zoom', '拖动旋转 · 双击炸开重组 · 双指缩放');
    }
    mine.addEventListener('click', choose, true);
    mine.addEventListener('keydown', function (event) { if (event.key === 'Enter' || event.key === ' ') choose(event); });
    // Right under Emily Cover (the first preset).
    var emily = Array.prototype.find.call(grid.querySelectorAll('.preset-card'), function (other) {
      return /emily/i.test(other.getAttribute('data-preset-id') || '') || /emily/i.test((other.querySelector('.pc-name') || {}).textContent || '');
    }) || grid.querySelector('.preset-card');
    grid.insertBefore(mine, emily ? emily.nextSibling : grid.firstChild);
    markCard();
    return true;
  }
  // Choosing any other preset switches the tree off (that preset then draws as usual).
  document.addEventListener('click', function (event) {
    var other = event.target && event.target.closest && event.target.closest('#preset-grid .preset-card');
    if (other && other.getAttribute('data-preset-id') !== 'winter-tree' && active) { savedPreset = null; setActive(false); }
  }, true);
  (function keepPresetCard(tries) {
    if (presetCard()) {
      new global.MutationObserver(function () { if (marking) return; if (!card()) presetCard(); else if (active) markCard(); })
        .observe(document.getElementById('preset-grid'), { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
      return;
    }
    if (tries < 60) global.setTimeout(function () { keepPresetCard(tries + 1); }, 500);
  })(0);
  // The tree stays chosen after the app restarts.
  try { if (global.localStorage.getItem(SAVED_KEY) === '1') global.setTimeout(function () { setActive(true); }, 400); } catch (_) {}

  global.DailyMusicWinterTree = Object.freeze({
    open: function () { setActive(true); }, close: function () { setActive(false); },
    isOpen: function () { return active; }, burst: function () { if (active) burst(); },
    view: function () { return { dist: dist, targetDist: targetDist, homeDist: homeDist, zoom: zoomOut, pitch: pitch, lookY: lookY, aspect: camera && camera.aspect }; }
  });
})(typeof window !== 'undefined' ? window : globalThis);
