'use strict';
// Sound Terrain (声浪地形), visual preset 7. Original Daily Music work, GPL-3.0-only.
//
// A round field of hexagonal columns. Each of the eight frequency bands shapes its own part of it:
// deep bass lifts the middle, bass sends rings outwards, the middle bands roll across it as slow
// waves and streaks, and the highest bands make single columns spark. Kicks and clicks drop a ring
// into the field, and small hexagonal shards drift up from it.
(function (global) {
  var PRESET = 7, RINGS = 8, MAX_COLUMNS = 26000, MAX_SHARDS = 160;
  var THREE = global.THREE;
  var view = { root: null, field: null, shards: null, shape: '', shown: 0, spin: 0, clock: 0, nextRing: 0, beatWas: 0, colours: null };

  function setting(fx, key, fallback) {
    var value = Number(fx && fx[key]);
    return Math.max(0, Math.min(100, fx && fx[key] != null && isFinite(value) ? value : fallback)) / 100;
  }
  function ease(from, to, perSecond, dt) { return from + (to - from) * (1 - Math.exp(-perSecond * dt)); }
  function isActive(fx) { return !!fx && Number(fx.preset) === PRESET; }

  // ---------- Shaders ----------
  var FIELD_VERTEX = [
    'attribute vec3 place;', // x, z, a random number per column
    'uniform float uTime, uRadius, uHeight, uCell, uGlow, uKick;',
    'uniform float uBand[8];',
    'uniform vec4 uRing[' + RINGS + '];', // x, z, age, strength
    'varying vec3 vNormal; varying float vRise, vUp, vEdge, vSpark, vRing, vHeat, vFar;',
    'float hill(float distance, float width){ return exp(-distance * distance / (width * width)); }',
    'void main(){',
    '  vec2 at = place.xy; float chance = place.z;',
    '  float far = length(at) / uRadius, turn = atan(at.y, at.x);',
    '  float calm = 0.5 + 0.5 * sin(at.x * 0.9 + uTime * 0.7) * cos(at.y * 0.8 - uTime * 0.5);',
    '  float middle = hill(far, 0.24) * uBand[0] * 1.15;',
    '  float wave = 0.5 + 0.5 * sin(far * 15.0 - uTime * 3.6);',
    '  float rings = wave * wave * hill(far - 0.26, 0.26) * uBand[1] * 0.75;',
    '  float swell = (0.5 + 0.5 * sin(at.x * 0.62 - at.y * 0.44 + uTime * 1.1)) * uBand[2] * 0.42;',
    '  float streak = pow(0.5 + 0.5 * sin(turn * 5.0 + far * 6.0 - uTime * 1.3), 3.0) * smoothstep(0.12, 0.55, far) * uBand[3] * 0.62;',
    '  float peak = step(0.90, fract(chance * 7.31 + floor(uTime * 1.6 + chance * 5.0) * 0.137)) * uBand[4] * 0.85 * hill(far, 0.45);',
    '  vSpark = step(0.965, fract(chance * 13.7 + floor(uTime * 5.0 + chance * 3.0) * 0.271)) * uBand[5];',
    '  float shimmer = smoothstep(0.62, 0.98, far) * step(0.8, fract(chance * 29.3 + floor(uTime * 9.0) * 0.413)) * uBand[6];',
    '  float grain = (fract(chance * 91.7 + floor(uTime * 12.0) * 0.619) - 0.5) * uBand[7] * 0.12;',
    '  vSpark = max(vSpark, shimmer * 0.8);',
    '  vRing = 0.0;',
    '  for (int i = 0; i < ' + RINGS + '; i++) {',
    '    vec4 ring = uRing[i];',
    '    if (ring.w > 0.001) vRing += hill(length(at - ring.xy) - ring.z * 3.4, 0.20 + ring.z * 0.16) * ring.w * exp(-ring.z * 1.5);',
    '  }',
    '  vRise = 0.10 + calm * 0.10 + middle + rings + swell + streak + peak + grain + vRing * 0.75 + vSpark * 0.22;',
    '  vHeat = clamp(middle * 0.9 + rings * 0.8 + peak * 0.7 + uKick * hill(far, 0.5) * 0.5, 0.0, 1.0);',
    '  float edge = 1.0 - smoothstep(0.80, 1.0, far);',
    '  float tall = max(0.02, vRise * uHeight * edge);',
    '  vec3 p = vec3(position.x * uCell + at.x, position.y * tall, position.z * uCell + at.y);',
    '  vUp = position.y; vEdge = edge; vFar = far; vNormal = normal;',
    '  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);',
    '}'
  ].join('\n');
  var FIELD_FRAGMENT = [
    'uniform vec3 uBase, uCool, uWarm, uAccent; uniform float uGlow, uShown;',
    'varying vec3 vNormal; varying float vRise, vUp, vEdge, vSpark, vRing, vHeat, vFar;',
    'void main(){',
    '  float top = step(0.5, vNormal.y);',
    '  float light = top > 0.5 ? 1.0 : 0.34 + 0.40 * max(0.0, dot(normalize(vNormal), normalize(vec3(-0.5, 0.0, 0.85))));',
    '  float rise = clamp(vRise * 0.62, 0.0, 1.0);',
    '  vec3 body = mix(uCool, uWarm, vHeat);',
    '  vec3 colour = mix(uBase, body, 0.05 + rise * (0.25 + rise * 0.75)) * light;',
    // The upper rim of every column carries the light, fading down its sides.
    '  float rim = top > 0.5 ? 0.55 : pow(vUp, 5.0);',
    '  colour += body * rim * rise * (0.35 + uGlow * 2.0);',
    '  colour += uAccent * (vRing * 0.75 + vSpark * 1.25) * (0.35 + rim) * (0.5 + uGlow);',
    '  colour *= mix(0.30 + 0.70 * vUp, 1.0, top);',
    '  colour = colour / (1.0 + 0.55 * max(colour.r, max(colour.g, colour.b)));',
    '  gl_FragColor = vec4(colour * (0.35 + 0.65 * vEdge), uShown * vEdge);',
    '}'
  ].join('\n');
  var SHARD_VERTEX = [
    'attribute vec4 seed;', // angle, distance, start time, size
    'uniform float uTime, uRadius, uSpeed, uSmall, uLarge, uEnergy;',
    'varying float vLife, vSide;',
    'void main(){',
    '  float life = fract(seed.z + uTime * uSpeed * (0.6 + seed.w * 0.8));',
    '  float turn = uTime * (0.4 + seed.w) + seed.z * 6.283;',
    '  float size = mix(uSmall, uLarge, seed.w) * sin(life * 3.1416);',
    '  vec3 p = position * size;',
    '  p.xz = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * p.xz;',
    '  p.yz = mat2(cos(turn * 0.7), -sin(turn * 0.7), sin(turn * 0.7), cos(turn * 0.7)) * p.yz;',
    '  float away = uRadius * (0.12 + 0.80 * seed.y);',
    '  p += vec3(cos(seed.x + life * 0.5) * away, 0.25 + life * (2.2 + uEnergy * 0.9), sin(seed.x + life * 0.5) * away);',
    '  vLife = life; vSide = 0.55 + 0.45 * normal.y;',
    '  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);',
    '}'
  ].join('\n');
  var SHARD_FRAGMENT = [
    'uniform vec3 uCool, uAccent; uniform float uShown, uBright, uEnergy; varying float vLife, vSide;',
    'void main(){',
    '  float fade = sin(vLife * 3.1416);',
    '  gl_FragColor = vec4(mix(uCool, uAccent, vLife) * vSide * (0.5 + uEnergy) , fade * uShown * uBright);',
    '}'
  ].join('\n');

  // ---------- Building ----------
  function hexagon(sides) {
    var shape = new THREE.CylinderBufferGeometry(1, 1, 1, sides, 1, false);
    shape.translate(0, 0.5, 0);
    return shape;
  }
  function instanced(shape, name, values, size) {
    var geometry = new THREE.InstancedBufferGeometry();
    geometry.index = shape.index;
    geometry.setAttribute('position', shape.attributes.position);
    geometry.setAttribute('normal', shape.attributes.normal);
    geometry.setAttribute(name, new THREE.InstancedBufferAttribute(values, size));
    geometry.instanceCount = values.length / size;
    return geometry;
  }
  // Columns on a honeycomb, so neighbours touch along whole sides.
  function columnPlaces(radius, cell) {
    var places = [], across = cell * Math.sqrt(3), down = cell * 1.5, rows = Math.ceil(radius / down);
    for (var row = -rows; row <= rows; row++) {
      var z = row * down, shift = row & 1 ? across / 2 : 0, half = Math.ceil(radius / across) + 1;
      for (var column = -half; column <= half; column++) {
        var x = column * across + shift;
        if (x * x + z * z <= radius * radius) places.push(x, z, Math.abs(Math.sin(row * 12.9 + column * 78.2) * 4375.5) % 1);
      }
    }
    return new Float32Array(places);
  }
  function build(scene, fx) {
    var radius = 3.6 + setting(fx, 'sonicGroundRange', 82) * 3.6;
    var wanted = Math.round(1500 + Math.pow(setting(fx, 'sonicGroundDensity', 46), 1.15) * (MAX_COLUMNS - 1500));
    var cell = Math.sqrt(Math.PI * radius * radius / wanted / 2.598);
    var shape = radius.toFixed(2) + '/' + wanted;
    if (view.root && view.shape === shape && view.root.parent === scene) return;
    clear();
    var rings = [];
    for (var i = 0; i < RINGS; i++) rings.push(new THREE.Vector4(0, 0, 99, 0));
    var colours = { uBase: { value: new THREE.Color('#05070c') }, uCool: { value: new THREE.Color('#0066ff') }, uWarm: { value: new THREE.Color('#ff3c19') }, uAccent: { value: new THREE.Color('#33e6ff') } };
    var shared = { uTime: { value: 0 }, uRadius: { value: radius }, uShown: { value: 0 }, uEnergy: { value: 0 } };
    var prism = hexagon(6), places = columnPlaces(radius, cell);
    view.field = new THREE.Mesh(instanced(prism, 'place', places, 3), new THREE.ShaderMaterial({
      uniforms: Object.assign({ uHeight: { value: 1 }, uCell: { value: cell * 0.93 }, uGlow: { value: 0.2 }, uKick: { value: 0 }, uBand: { value: [0, 0, 0, 0, 0, 0, 0, 0] }, uRing: { value: rings } }, shared, colours),
      vertexShader: FIELD_VERTEX, fragmentShader: FIELD_FRAGMENT, transparent: true
    }));
    var seeds = new Float32Array(MAX_SHARDS * 4);
    for (var s = 0; s < seeds.length; s += 4) { seeds[s] = Math.random() * 6.283; seeds[s + 1] = Math.sqrt(Math.random()); seeds[s + 2] = Math.random(); seeds[s + 3] = Math.random(); }
    var small = hexagon(6); small.scale(1, 0.55, 1);
    view.shards = new THREE.Mesh(instanced(small, 'seed', seeds, 4), new THREE.ShaderMaterial({
      uniforms: Object.assign({ uSpeed: { value: 0.1 }, uSmall: { value: 0.02 }, uLarge: { value: 0.06 }, uBright: { value: 0.4 } }, shared, { uCool: colours.uCool, uAccent: colours.uAccent }),
      vertexShader: SHARD_VERTEX, fragmentShader: SHARD_FRAGMENT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    }));
    view.field.frustumCulled = view.shards.frustumCulled = false;
    view.field.renderOrder = -3; view.shards.renderOrder = -2;
    view.root = new THREE.Group();
    view.root.name = 'sound-terrain';
    view.root.add(view.field, view.shards);
    view.shape = shape;
    view.nextRing = 0;
    scene.add(view.root);
  }
  function clear() {
    if (!view.root) return;
    if (view.root.parent) view.root.parent.remove(view.root);
    [view.field, view.shards].forEach(function (mesh) { mesh.geometry.dispose(); mesh.material.dispose(); });
    view.root = view.field = view.shards = null;
    view.shape = '';
    view.shown = 0;
  }

  // ---------- Every frame ----------
  function ring(x, z, strength) {
    if (!view.field) return;
    view.field.material.uniforms.uRing.value[view.nextRing].set(x, z, 0, Math.max(0, Math.min(3, strength)));
    view.nextRing = (view.nextRing + 1) % RINGS;
  }
  function colourChoices(fx) {
    var cover = fx.sonicGroundColorMode !== 'custom' && typeof global.sonicGroundCoverPreviewColors === 'function' ? global.sonicGroundCoverPreviewColors() : fx;
    return {
      uBase: cover.sonicGroundBaseColor || '#05070c', uCool: cover.sonicGroundCoolColor || '#0066ff',
      uWarm: cover.sonicGroundWarmColor || '#ff3c19', uAccent: cover.sonicGroundAccentColor || '#33e6ff'
    };
  }
  var BANDS = [['subBass', 'sonicGroundSubBass', 90], ['bass', 'sonicGroundBass', 92], ['lowMid', 'sonicGroundLowMid', 50], ['mid', 'sonicGroundMid', 50], ['highMid', 'sonicGroundHighMid', 50], ['presence', 'sonicGroundPresence', 25], ['brilliance', 'sonicGroundBrilliance', 50], ['air', 'sonicGroundAir', 48]];
  // Older callers only know bass, mid and treble.
  var STAND_IN = { subBass: 'bass', lowMid: 'mid', highMid: 'mid', presence: 'treble', brilliance: 'treble', air: 'treble' };

  function update(dt, ctx) {
    ctx = ctx || {};
    var fx = ctx.fx || {}, audio = ctx.audio || {}, active = isActive(fx);
    dt = Math.max(0.001, Math.min(0.1, dt || 1 / 60));
    view.shown = ease(view.shown, active ? 1 : 0, active ? 3 : 5, dt);
    if (!active && view.shown < 0.01) { if (view.root) clear(); return; }
    if (active && ctx.scene) build(ctx.scene, fx);
    if (!view.root) return;
    view.clock += dt * (0.35 + setting(fx, 'sonicGroundMotionSpeed', 50) * 1.5);

    var field = view.field.material.uniforms, shards = view.shards.material.uniforms;
    BANDS.forEach(function (band, index) {
      var heard = audio[band[0]] == null ? audio[STAND_IN[band[0]]] : audio[band[0]];
      field.uBand.value[index] = ease(field.uBand.value[index], Math.max(0, Math.min(1, Number(heard) || 0)) * setting(fx, band[1], band[2]), 18, dt);
    });
    var energy = Math.max(0, Math.min(1, Number(audio.energy) || 0)), kick = Math.max(0, Math.min(1, Number(audio.triggerPulse == null ? audio.beat : audio.triggerPulse) || 0));
    if (active && kick > view.beatWas + 0.16) ring((Math.random() - 0.5) * 1.6, (Math.random() - 0.5) * 1.6, 0.35 + kick * 0.9);
    view.beatWas = kick;
    field.uRing.value.forEach(function (r) { r.z += dt; });
    field.uTime.value = shards.uTime.value = view.clock;
    field.uKick.value = kick;
    field.uHeight.value = 0.15 + setting(fx, 'sonicGroundAmplitude', 50) * 1.7;
    field.uGlow.value = setting(fx, 'sonicGroundGlow', 20);
    field.uShown.value = shards.uShown.value = view.shown;
    shards.uEnergy.value = ease(shards.uEnergy.value, energy, 6, dt);

    var colours = colourChoices(fx);
    Object.keys(colours).forEach(function (name) { field[name].value.lerp(new THREE.Color(colours[name]), 1 - Math.exp(-4 * dt)); });

    view.shards.visible = fx.sonicGroundFloatingEnabled !== false;
    view.shards.geometry.instanceCount = Math.round(setting(fx, 'sonicGroundFloatingCount', 80) * MAX_SHARDS);
    var small = setting(fx, 'sonicGroundFloatingMinSize', 9), large = setting(fx, 'sonicGroundFloatingMaxSize', 12);
    shards.uSmall.value = 0.01 + Math.min(small, large) * 0.22;
    shards.uLarge.value = 0.015 + Math.max(small, large) * 0.22;
    shards.uSpeed.value = 0.03 + setting(fx, 'sonicGroundFloatingSpeed', 59) * 0.16;
    shards.uBright.value = setting(fx, 'sonicGroundFloatingIntensity', 36) * 2.6;

    view.spin += dt * setting(fx, 'sonicGroundAutoRotate', 50) * 0.16;
    var turned = ctx.visualRotation || { x: 0, y: 0 };
    view.root.rotation.set(Math.max(-0.35, Math.min(0.35, (Number(turned.x) || 0) * 0.35)), view.spin + (Number(turned.y) || 0), 0);
    view.root.position.set(0, -1.15 - setting(fx, 'sonicGroundLower', 68) * 1.75, 2.0 - setting(fx, 'sonicGroundDepth', 62) * 4.2);
  }

  function onPresetChange(previous, next, ctx) {
    if (previous === PRESET && next !== PRESET) clear();
    if (next === PRESET && ctx && ctx.scene) build(ctx.scene, ctx.fx || {});
  }
  // A click: x and z run from -17 to 17 across the window.
  function pointerRipple(x, z, strength) {
    if (!view.root) return;
    var radius = view.field.material.uniforms.uRadius.value, turn = view.root.rotation.y, sx = x / 17 * radius, sz = -z / 17 * radius;
    ring(sx * Math.cos(turn) - sz * Math.sin(turn), sx * Math.sin(turn) + sz * Math.cos(turn), strength || 1);
  }

  global.DailyMusicSoundTerrain = { INDEX: PRESET, isActive: isActive, update: update, clear: clear, onPresetChange: onPresetChange, pointerRipple: pointerRipple };
})(typeof window !== 'undefined' ? window : globalThis);
