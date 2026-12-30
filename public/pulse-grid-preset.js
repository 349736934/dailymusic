'use strict';
// Pulse Grid (脉冲网格), visual preset 8. Original Daily Music work, GPL-3.0-only.
//
// A wide city of square towers seen from a slowly circling camera. The spectrum is folded around
// the centre, so the bass lives in the middle and the treble at the outskirts. Every kick sends a
// front of light through the streets, bright passages drop sparks that splash where they land, and
// without music the city breathes. It has its own canvas behind the stage and its own camera.
(function (global) {
  var PRESET = 8, SIDE = 150, SPACING = 1, BINS = 64, FRONTS = 6, SPARKS = 10;
  var THREE = global.THREE, document = global.document;
  var view = { layer: null, renderer: null, scene: null, camera: null, city: null, sparks: null, spectrum: null, levels: new Float32Array(BINS), shown: 0, clock: 0, orbit: 2.4, front: 0, spark: 0, wait: 0, beatWas: 0, brightWas: 0, idle: 0, colours: null, size: '' };

  function clamp(value, low, high, fallback) { value = Number(value); return !isFinite(value) ? fallback : Math.max(low, Math.min(high, value)); }
  function choice(fx, key, low, high, fallback) { return fx && fx[key] != null ? clamp(fx[key], low, high, fallback) : fallback; }
  function ease(from, to, perSecond, dt) { return from + (to - from) * (1 - Math.exp(-perSecond * dt)); }
  function isActive(fx) { return !!fx && Number(fx.preset) === PRESET; }

  // ---------- Shaders ----------
  var CITY_VERTEX = [
    'attribute vec3 tower;', // x, z, a random number per tower
    'uniform sampler2D uSpectrum; uniform float uTime, uHalf, uReach, uIdle;',
    'uniform vec4 uFront[' + FRONTS + '];', // x, z, radius, strength
    'varying float vUp, vTall, vFront, vMiddle, vFog, vSide; varying vec3 vNormal;',
    'void main(){',
    '  vec2 at = tower.xy; float away = length(at) / uHalf;',
    '  float where = clamp(away / uReach, 0.0, 1.0);',
    // Four mirrored quarters, each reading the spectrum along slightly bent streets.
    '  float bend = 0.045 * sin(abs(at.x) * 0.13 + uTime * 0.35) + 0.045 * cos(abs(at.y) * 0.11 - uTime * 0.28);',
    '  float heard = texture2D(uSpectrum, vec2(clamp(where + bend, 0.01, 0.99), 0.5)).r;',
    '  float block = 0.55 + 0.45 * fract(tower.z * 17.0);',
    '  float breath = (0.5 + 0.5 * sin(at.x * 0.10 + uTime * 0.8) * sin(at.y * 0.12 - uTime * 0.6)) * uIdle;',
    '  vFront = 0.0;',
    '  for (int i = 0; i < ' + FRONTS + '; i++) {',
    '    float gap = (length(at - uFront[i].xy) - uFront[i].z) / 2.6;',
    '    vFront += exp(-gap * gap) * uFront[i].w;',
    '  }',
    '  vTall = heard * heard * 7.5 * block * (1.0 - away * 0.45) + breath * 2.4 + vFront * 1.8 + 0.35;',
    '  vec3 p = vec3(at.x + position.x * 0.84, position.y * vTall, at.y + position.z * 0.84);',
    '  vUp = position.y; vMiddle = 1.0 - smoothstep(0.0, 0.42, away); vNormal = normal;',
    '  vSide = normal.x * 0.5 + 0.5;',
    '  vec4 seen = modelViewMatrix * vec4(p, 1.0);',
    '  vFog = smoothstep(uHalf * 0.85, uHalf * 2.0, -seen.z);',
    '  gl_Position = projectionMatrix * seen;',
    '}'
  ].join('\n');
  var CITY_FRAGMENT = [
    'uniform vec3 uBase, uWarm, uCool, uRipple, uPeak; uniform float uPeakAmount, uEnergy;',
    'varying float vUp, vTall, vFront, vMiddle, vFog, vSide; varying vec3 vNormal;',
    'void main(){',
    '  float roof = step(0.5, vNormal.y), high = clamp(vTall / 7.5, 0.0, 1.0);',
    '  vec3 body = mix(uWarm, uCool, smoothstep(0.15, 0.95, high));',
    '  float shade = roof > 0.5 ? 1.0 : 0.30 + 0.34 * vSide;',
    '  vec3 colour = mix(uBase, body, (0.12 + 0.66 * high) * (roof > 0.5 ? 1.0 : 0.25 + 0.75 * vUp * vUp)) * shade;',
    '  colour += uPeak * vMiddle * high * uPeakAmount * (roof * 0.45 + pow(vUp, 6.0) * 0.4);',
    '  colour += uRipple * vFront * (0.35 + 0.65 * roof) * 0.9;',
    '  colour += body * pow(vUp, 9.0) * high * 0.5 * (1.0 - roof);',
    '  colour = colour / (1.0 + 0.6 * max(colour.r, max(colour.g, colour.b)));',
    '  colour = mix(colour, uBase * 0.5, vFog);',
    '  gl_FragColor = vec4(colour * (0.88 + uEnergy * 0.3), 1.0);',
    '}'
  ].join('\n');
  var SPARK_VERTEX = [
    'attribute float point; uniform vec4 uSpark[' + SPARKS + '];', // x, z, height, brightness
    'attribute float owner; varying float vLight;',
    'void main(){',
    '  vec4 spark = uSpark[0];',
    '  for (int i = 0; i < ' + SPARKS + '; i++) if (abs(owner - float(i)) < 0.5) spark = uSpark[i];',
    // Each spark is a short trail of points above its head.
    '  vec4 seen = modelViewMatrix * vec4(spark.x - point * 1.8, spark.z + point * 7.0, spark.y, 1.0);',
    '  vLight = spark.w * (1.0 - point) * (1.0 - point);',
    '  gl_PointSize = (1.0 - point * 0.8) * 260.0 / max(8.0, -seen.z);',
    '  gl_Position = projectionMatrix * seen;',
    '}'
  ].join('\n');
  var SPARK_FRAGMENT = 'uniform vec3 uRipple; varying float vLight; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0 || vLight < 0.004) discard; gl_FragColor = vec4(uRipple, (1.0 - d) * vLight); }';

  // ---------- Building ----------
  function vectors(count) { var out = []; for (var i = 0; i < count; i++) out.push(new THREE.Vector4(0, 0, 9999, 0)); return out; }
  function build() {
    if (view.layer) return true;
    if (!THREE || !document || !document.body) return false;
    var renderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' }); }
    catch (_) { return false; } // no 3D graphics: the rest of the app explains it
    var layer = document.createElement('div');
    layer.id = 'pulse-grid-layer';
    layer.setAttribute('aria-hidden', 'true');
    layer.appendChild(renderer.domElement);
    var stage = document.getElementById('canvas-container');
    if (stage && stage.parentNode) stage.parentNode.insertBefore(layer, stage); else document.body.insertBefore(layer, document.body.firstChild);

    var half = SIDE * SPACING / 2, places = new Float32Array(SIDE * SIDE * 3), n = 0;
    for (var row = 0; row < SIDE; row++) for (var column = 0; column < SIDE; column++) {
      var x = (column - SIDE / 2 + 0.5) * SPACING, z = (row - SIDE / 2 + 0.5) * SPACING;
      if (x * x + z * z > half * half) continue;
      places[n++] = x; places[n++] = z; places[n++] = Math.abs(Math.sin(row * 45.16 + column * 94.67) * 2437.3) % 1;
    }
    var box = new THREE.BoxBufferGeometry(1, 1, 1); box.translate(0, 0.5, 0);
    var towers = new THREE.InstancedBufferGeometry();
    towers.index = box.index;
    towers.setAttribute('position', box.attributes.position);
    towers.setAttribute('normal', box.attributes.normal);
    towers.setAttribute('tower', new THREE.InstancedBufferAttribute(places.slice(0, n), 3));
    towers.instanceCount = n / 3;
    view.spectrum = new THREE.DataTexture(new Uint8Array(BINS * 4), BINS, 1, THREE.RGBAFormat);
    view.spectrum.magFilter = view.spectrum.minFilter = THREE.LinearFilter;
    var ripple = { value: new THREE.Color('#ffffff') };
    view.city = new THREE.Mesh(towers, new THREE.ShaderMaterial({
      uniforms: {
        uSpectrum: { value: view.spectrum }, uTime: { value: 0 }, uHalf: { value: half }, uReach: { value: 1 }, uIdle: { value: 1 }, uFront: { value: vectors(FRONTS) },
        uBase: { value: new THREE.Color('#0b0c0e') }, uWarm: { value: new THREE.Color('#d9dde3') }, uCool: { value: new THREE.Color('#ffffff') }, uRipple: ripple, uPeak: { value: new THREE.Color('#f2f5f8') }, uPeakAmount: { value: 0.6 }, uEnergy: { value: 0 }
      },
      vertexShader: CITY_VERTEX, fragmentShader: CITY_FRAGMENT
    }));
    var trail = 18, points = new Float32Array(SPARKS * trail), owners = new Float32Array(SPARKS * trail);
    for (var i = 0; i < points.length; i++) { points[i] = (i % trail) / trail; owners[i] = Math.floor(i / trail); }
    var sparkle = new THREE.BufferGeometry();
    sparkle.setAttribute('position', new THREE.BufferAttribute(new Float32Array(points.length * 3), 3));
    sparkle.setAttribute('point', new THREE.BufferAttribute(points, 1));
    sparkle.setAttribute('owner', new THREE.BufferAttribute(owners, 1));
    view.sparks = new THREE.Points(sparkle, new THREE.ShaderMaterial({ uniforms: { uSpark: { value: vectors(SPARKS) }, uRipple: ripple }, vertexShader: SPARK_VERTEX, fragmentShader: SPARK_FRAGMENT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    view.sparks.material.uniforms.uSpark.value.forEach(function (spark) { spark.z = -1; });
    view.city.frustumCulled = view.sparks.frustumCulled = false;
    view.scene = new THREE.Scene();
    view.scene.add(view.city, view.sparks);
    view.camera = new THREE.PerspectiveCamera(42, 1, 1, 400);
    view.renderer = renderer;
    view.layer = layer;
    view.size = '';
    view.colours = null;
    return true;
  }
  function clear() {
    if (document && document.body) document.body.classList.remove('pulse-grid-active');
    view.shown = 0;
    if (!view.layer) return;
    [view.city, view.sparks].forEach(function (mesh) { mesh.geometry.dispose(); mesh.material.dispose(); });
    view.spectrum.dispose();
    view.renderer.dispose();
    if (view.renderer.forceContextLoss) view.renderer.forceContextLoss();
    if (view.layer.parentNode) view.layer.parentNode.removeChild(view.layer);
    view.layer = view.renderer = view.scene = view.camera = view.city = view.sparks = view.spectrum = null;
  }

  // ---------- Every frame ----------
  function fit() {
    var width = global.innerWidth || 1, height = global.innerHeight || 1, dense = Math.min(1.5, global.devicePixelRatio || 1);
    var size = width + 'x' + height + '@' + dense;
    if (size === view.size) return;
    view.size = size;
    view.renderer.setPixelRatio(dense);
    view.renderer.setSize(width, height, false);
    view.camera.aspect = width / height;
    view.camera.updateProjectionMatrix();
  }
  function chosenColours() {
    var read = typeof global.sonicWorkshopRegionHex === 'function' ? global.sonicWorkshopRegionHex : null;
    return { uBase: read ? read('base') : '#0b0c0e', uWarm: read ? read('warm') : '#d9dde3', uCool: read ? read('cool') : '#ffffff', uRipple: read ? read('ripple') : '#ffffff', uPeak: read ? read('peak') : '#f2f5f8' };
  }
  function pushProperties(force) { if (force || !view.colours) view.colours = chosenColours(); }

  // The spectrum in BINS steps, low to high, spaced like pitch.
  function hear(fx, audio, dt) {
    var data = global.frequencyData, playing = !!(global.audio && !global.audio.paused);
    var press = choice(fx, 'sonicWorkshopInputGain', 40, 100, 82) / 100, answer = choice(fx, 'sonicWorkshopAudioIntensity', 0.3, 2.5, 1.15);
    var pixels = view.spectrum.image.data;
    for (var i = 0; i < BINS; i++) {
      var level = 0;
      if (playing && data && data.length) {
        var from = Math.floor(Math.pow(data.length * 0.72, i / BINS)), to = Math.max(from + 1, Math.floor(Math.pow(data.length * 0.72, (i + 1) / BINS)));
        for (var b = from; b < to; b++) level = Math.max(level, data[b] / 255);
        // Loud recordings are pressed down so that peaks still stand out.
        level = Math.pow(level, 0.8 + press * 1.4) * answer * (0.75 + i / BINS * 0.7);
      } else if (playing) level = (i < BINS / 3 ? audio.bass : i < BINS * 2 / 3 ? audio.mid : audio.treble) * answer || 0;
      level = Math.min(1, level);
      view.levels[i] = ease(view.levels[i], level, level > view.levels[i] ? 22 : 6, dt);
      pixels[i * 4] = Math.round(view.levels[i] * 255);
      pixels[i * 4 + 3] = 255;
    }
    view.spectrum.needsUpdate = true;
    return playing;
  }
  function sendFront(x, z, strength) {
    view.city.material.uniforms.uFront.value[view.front].set(x, z, 0, strength);
    view.front = (view.front + 1) % FRONTS;
  }

  function update(dt, ctx) {
    ctx = ctx || {};
    var fx = ctx.fx || global.fx || {}, audio = ctx.audio || {}, active = isActive(fx);
    dt = Math.max(0.001, Math.min(0.1, dt || 1 / 60));
    if (active && !build()) return;
    if (!view.layer) return;
    view.shown = ease(view.shown, active ? 1 : 0, active ? 5 : 6, dt);
    document.body.classList.toggle('pulse-grid-active', active || view.shown > 0.05);
    view.layer.style.opacity = view.shown.toFixed(3);
    if (!active && view.shown < 0.01) { clear(); return; }
    if (document.hidden) return;
    fit();
    view.clock += dt;
    var playing = hear(fx, audio, dt), city = view.city.material.uniforms, sparks = view.sparks.material.uniforms.uSpark.value;
    var beat = clamp(audio.beat, 0, 1, 0), bright = clamp(audio.treble, 0, 1, 0);

    if (playing && beat > view.beatWas + 0.14) sendFront(0, 0, 0.45 + beat * 0.8);
    view.beatWas = beat;
    city.uFront.value.forEach(function (front) { front.z += dt * 42; front.w *= Math.exp(-dt * 1.35); });

    view.wait -= dt;
    if (playing && view.wait <= 0 && bright > view.brightWas * 1.18 + 0.03) {
      var turn = Math.random() * 6.283, far = 12 + Math.random() * 38;
      sparks[view.spark].set(Math.cos(turn) * far, Math.sin(turn) * far, 46, 1);
      view.spark = (view.spark + 1) % SPARKS;
      view.wait = 0.5;
    }
    view.brightWas = ease(view.brightWas, bright, 3, dt);
    sparks.forEach(function (spark) {
      if (spark.z > 0) { spark.z -= dt * 48; if (spark.z <= 0) sendFront(spark.x, spark.y, 0.7); }
      else spark.w *= Math.exp(-dt * 6);
    });

    city.uTime.value = view.clock;
    city.uIdle.value = view.idle = ease(view.idle, playing ? 0.18 : 1, 1.6, dt);
    city.uReach.value = 0.35 + choice(fx, 'sonicWorkshopResponseRange', 0.3, 2, 1.3) * 0.5;
    city.uPeakAmount.value = choice(fx, 'sonicWorkshopPeakIntensity', 0, 1.4, 0.62) * 1.3;
    city.uEnergy.value = ease(city.uEnergy.value, clamp(audio.energy, 0, 1, 0), 6, dt);
    if (!view.colours || Math.floor(view.clock) !== Math.floor(view.clock - dt)) pushProperties(true);
    Object.keys(view.colours).forEach(function (name) { city[name].value.lerp(new THREE.Color(view.colours[name]), 1 - Math.exp(-2.4 * dt)); });
    view.renderer.setClearColor(new THREE.Color().copy(city.uBase.value).multiplyScalar(0.5), 1);

    view.orbit += dt * 0.055;
    var distance = 66, height = 30 + Math.sin(view.clock * 0.11) * 3;
    view.camera.position.set(Math.sin(view.orbit) * distance, height, Math.cos(view.orbit) * distance);
    view.camera.lookAt(0, 3, 0);
    view.renderer.render(view.scene, view.camera);
  }

  function onPresetChange(previous, next) {
    if (Number(next) === PRESET) { if (build()) { document.body.classList.add('pulse-grid-active'); pushProperties(true); } }
  }

  global.DailyMusicPulseGrid = { INDEX: PRESET, isActive: isActive, update: update, clear: clear, pushProperties: pushProperties, onPresetChange: onPresetChange };
})(typeof window !== 'undefined' ? window : globalThis);
