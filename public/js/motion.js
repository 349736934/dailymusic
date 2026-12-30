'use strict';
// Daily Motion: the small animation engine behind Daily Music's interface.
// Original code, GPL-3.0-only like the rest of the player. It animates numbers on plain objects
// and styles on elements, with only the features the interface uses:
//   to / fromTo / set / timeline / delayedCall / killTweensOf
//   x, y, scale, rotate, autoAlpha (opacity + visibility), filter, boxShadow, scrollTop, any style
//   duration, delay, ease, stagger, repeat, yoyo, overwrite, onComplete, clearProps
// One animation frame loop drives everything, and it stops when nothing is moving.
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DailyMotion = api.create();
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
  var OPTIONS = { duration: 1, delay: 1, ease: 1, stagger: 1, repeat: 1, yoyo: 1, overwrite: 1, onComplete: 1, onUpdate: 1, clearProps: 1, transformOrigin: 1 };
  var TRANSFORM = { x: 1, y: 1, scale: 1, rotate: 1 };

  // ---------- Easing ----------
  var IN = {
    none: function (t) { return t; },
    sine: function (t) { return 1 - Math.cos(t * Math.PI / 2); },
    power1: function (t) { return t * t; }, power2: function (t) { return t * t * t; },
    power3: function (t) { return Math.pow(t, 4); }, power4: function (t) { return Math.pow(t, 5); },
    expo: function (t) { return (Math.pow(2, 10 * t) - 1) / 1023; },
    back: function (t, overshoot) { var s = overshoot == null ? 1.7 : overshoot; return t * t * ((s + 1) * t - s); }
  };
  function elasticOut(t, amplitude, period) {
    if (t <= 0 || t >= 1) return t <= 0 ? 0 : 1;
    var a = Math.max(1, amplitude || 1), p = period || 0.3, shift = p / (2 * Math.PI) * Math.asin(1 / a);
    return a * Math.pow(2, -10 * t) * Math.sin((t - shift) * 2 * Math.PI / p) + 1;
  }
  function ease(name) {
    if (typeof name === 'function') return name;
    var match = /^([a-z]+\d?)(?:\.(inOut|in|out))?(?:\(([^)]*)\))?$/.exec(String(name || 'power1.out')) || [];
    var numbers = match[3] ? match[3].split(',').map(Number) : [];
    if (match[1] === 'elastic') return function (t) { return elasticOut(t, numbers[0], numbers[1]); };
    var curve = IN[match[1]] || IN.power1;
    var from = function (t) { return curve(t, numbers[0]); };
    if (match[1] === 'none' || match[2] === 'in') return from;
    if (match[2] === 'inOut') return function (t) { return t < 0.5 ? from(t * 2) / 2 : 1 - from((1 - t) * 2) / 2; };
    return function (t) { return 1 - from(1 - t); };
  }

  // ---------- Values that are more than one number ----------
  function rgba(text) {
    var hex = /^#([0-9a-f]{3,8})$/i.exec(text);
    if (hex) {
      var h = hex[1].length < 6 ? hex[1].replace(/./g, '$&$&') : hex[1];
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), h.length > 6 ? parseInt(h.slice(6, 8), 16) / 255 : 1];
    }
    var parts = (text.match(/-?[\d.]+/g) || []).map(Number);
    return /^rgb/i.test(text) ? [parts[0], parts[1], parts[2], parts.length > 3 ? parts[3] : 1] : [0, 0, 0, 0];
  }
  function shadows(text) {
    text = String(text || '');
    if (!text || text === 'none') return [];
    return text.split(/,(?![^(]*\))/).map(function (part) {
      var colour = (/(rgba?\([^)]*\)|#[0-9a-f]{3,8})/i.exec(part) || ['rgba(0,0,0,0)'])[0];
      var lengths = (part.replace(colour, '').match(/-?[\d.]+/g) || []).map(Number);
      return { inset: /inset/.test(part), numbers: [lengths[0] || 0, lengths[1] || 0, lengths[2] || 0, lengths[3] || 0].concat(rgba(colour)) };
    });
  }
  function shadowText(list) {
    return list.map(function (s) {
      var n = s.numbers;
      return (s.inset ? 'inset ' : '') + n.slice(0, 4).map(function (v) { return round(v) + 'px'; }).join(' ') +
        ' rgba(' + n.slice(4, 7).map(Math.round).join(',') + ',' + round(Math.max(0, n[7])) + ')';
    }).join(',') || 'none';
  }
  function mixShadows(from, to, t) {
    var a = shadows(from), b = shadows(to), out = [];
    for (var i = 0; i < Math.max(a.length, b.length); i++) {
      var end = b[i] || { inset: a[i].inset, numbers: [0, 0, 0, 0, a[i].numbers[4], a[i].numbers[5], a[i].numbers[6], 0] };
      var start = a[i] && a[i].inset === end.inset ? a[i] : { numbers: [0, 0, 0, 0, end.numbers[4], end.numbers[5], end.numbers[6], 0] };
      out.push({ inset: end.inset, numbers: end.numbers.map(function (value, n) { return start.numbers[n] + (value - start.numbers[n]) * t; }) });
    }
    return shadowText(out);
  }
  function filters(text) {
    var out = {};
    String(text || '').replace(/([a-z-]+)\((-?[\d.]+)([a-z%]*)\)/gi, function (_, name, value, unit) { out[name] = { value: Number(value), unit: unit }; return ''; });
    return out;
  }
  function mixFilters(from, to, t) {
    var a = filters(from), b = filters(to), names = Object.keys(Object.assign({}, a, b));
    return names.map(function (name) {
      var rest = /blur|rotate|grayscale|sepia|invert/.test(name) ? 0 : 1;
      var start = a[name] ? a[name].value : rest, end = b[name] ? b[name].value : rest;
      return name + '(' + round(start + (end - start) * t) + (b[name] || a[name]).unit + ')';
    }).join(' ') || 'none';
  }
  function round(value) { return Math.round(value * 10000) / 10000; }

  function create(options) {
    options = options || {};
    var request = options.requestFrame || function (fn) { return root.requestAnimationFrame(fn); };
    var clock = options.now || function () { return root.performance.now(); };
    var computed = options.computedStyle || function (el) { return root.getComputedStyle(el); };
    var tweens = [], poses = new WeakMap(), running = false, last = 0, time = 0;

    function isElement(target) { return !!(target && target.nodeType === 1 && target.style); }
    function list(targets) {
      if (!targets) return [];
      if (isElement(targets) || typeof targets.length !== 'number' || typeof targets === 'function') return [targets];
      return Array.prototype.slice.call(targets).filter(Boolean);
    }

    // ---------- Reading and writing ----------
    // The element's own transform, whatever set it: the stylesheet, a class, or an earlier tween.
    function pose(el) {
      var known = poses.get(el);
      if (known && el.style.transform === known.written) return known;
      var m = /matrix(3d)?\(([^)]+)\)/.exec(String(computed(el).transform || '')), v = m ? m[2].split(',').map(Number) : null;
      if (v && m[1]) v = [v[0], v[1], v[4], v[5], v[12], v[13]];
      known = v ? { x: v[4], y: v[5], scale: Math.sqrt(v[0] * v[0] + v[1] * v[1]), rotate: Math.atan2(v[1], v[0]) * 180 / Math.PI } : { x: 0, y: 0, scale: 1, rotate: 0 };
      known.written = el.style.transform;
      poses.set(el, known);
      return known;
    }
    function writePose(el, p) {
      el.style.transform = 'translate(' + round(p.x) + 'px,' + round(p.y) + 'px)' + (p.rotate ? ' rotate(' + round(p.rotate) + 'deg)' : '') + (p.scale !== 1 ? ' scale(' + round(p.scale) + ')' : '');
      p.written = el.style.transform;
    }
    function read(target, key) {
      if (!isElement(target)) return Number(target[key]) || 0;
      if (TRANSFORM[key]) return pose(target)[key];
      if (key === 'scrollTop' || key === 'scrollLeft') return target[key];
      var style = computed(target);
      if (key === 'autoAlpha') return style.visibility === 'hidden' ? 0 : Number(style.opacity);
      if (key === 'boxShadow' || key === 'filter') return style[key] || 'none';
      var value = parseFloat(style[key]);
      return Number.isFinite(value) ? value : 0;
    }
    function write(target, key, value) {
      if (!isElement(target)) { target[key] = value; return; }
      if (TRANSFORM[key]) { var p = pose(target); p[key] = value; writePose(target, p); return; }
      if (key === 'scrollTop' || key === 'scrollLeft') { target[key] = value; return; }
      if (key === 'autoAlpha') { target.style.opacity = String(round(value)); target.style.visibility = value > 0 ? 'inherit' : 'hidden'; return; }
      target.style[key] = typeof value === 'number' ? String(round(value)) : value;
    }
    function mix(key, from, to, t) {
      if (key === 'boxShadow') return t >= 1 ? to : mixShadows(from, to, t);
      if (key === 'filter') return t >= 1 ? to : mixFilters(from, to, t);
      return typeof to === 'number' ? from + (to - from) * t : (t >= 1 ? to : from);
    }
    function clear(target, names) {
      if (!isElement(target)) return;
      String(names).split(',').forEach(function (name) {
        name = name.trim();
        if (name === 'transform' || TRANSFORM[name]) { target.style.transform = ''; poses.delete(target); }
        else target.style[name] = '';
      });
    }
    function values(vars) {
      var out = {};
      Object.keys(vars || {}).forEach(function (key) { if (!OPTIONS[key]) out[key] = vars[key]; });
      return out;
    }

    // ---------- Running ----------
    function kill(tween) { tween.dead = true; }
    function killTweensOf(targets, names) {
      var chosen = list(targets), only = names ? String(names).split(',').map(function (n) { return n.trim(); }) : null;
      if (Array.isArray(targets) && !chosen.length) return;
      tweens.forEach(function (tween) {
        if (chosen.indexOf(tween.target) < 0) return;
        if (!only) { kill(tween); return; }
        only.forEach(function (key) { delete tween.to[key]; });
        if (!Object.keys(tween.to).length) kill(tween);
      });
    }
    function overwrite(tween, mode) {
      if (!mode) return;
      tweens.forEach(function (other) {
        if (other === tween || other.dead || other.target !== tween.target || other.group && other.group === tween.group) return;
        if (mode === true) { kill(other); return; }
        Object.keys(tween.to).forEach(function (key) { delete other.to[key]; });
        if (!Object.keys(other.to).length) kill(other);
      });
    }
    function begin(tween) {
      tween.begun = true;
      tween.start = {};
      Object.keys(tween.to).forEach(function (key) { tween.start[key] = tween.from && key in tween.from ? tween.from[key] : read(tween.target, key); });
    }
    function render(tween, now) {
      var since = now - tween.at;
      if (since < 0) return;
      if (!tween.begun) begin(tween);
      var length = Math.max(0.0001, tween.duration), turns = tween.repeat < 0 ? Infinity : tween.repeat + 1;
      var done = since >= length * turns, turn = done ? turns - 1 : Math.floor(since / length);
      var part = done ? 1 : (since - turn * length) / length;
      if (tween.yoyo && turn % 2 === 1) part = 1 - part;
      var t = part >= 1 ? 1 : part <= 0 ? 0 : tween.ease(part);
      if (part >= 1) t = 1;
      Object.keys(tween.to).forEach(function (key) { write(tween.target, key, mix(key, tween.start[key], tween.to[key], t)); });
      if (tween.onUpdate) tween.onUpdate();
      if (done) {
        kill(tween);
        if (tween.batch && --tween.batch.left === 0 && tween.batch.onComplete) tween.batch.onComplete();
      }
    }
    function frame() {
      var now = clock(), step = now - last;
      last = now;
      // After the tab was hidden or the computer was busy, carry on instead of jumping to the end.
      time += (step > 500 ? 33 : Math.max(0, step)) / 1000;
      tweens.slice().forEach(function (tween) { if (!tween.dead) render(tween, time); });
      tweens = tweens.filter(function (tween) { return !tween.dead; });
      if (tweens.length) request(frame); else running = false;
    }
    function wake() {
      if (running) return;
      running = true; last = clock(); request(frame);
    }

    function add(targets, from, vars, extra) {
      vars = Object.assign({}, vars);
      extra = extra || {};
      var chosen = list(targets), batch = { left: chosen.length, onComplete: vars.onComplete };
      var made = chosen.map(function (target, index) {
        if (vars.transformOrigin && isElement(target)) target.style.transformOrigin = vars.transformOrigin;
        var tween = {
          target: target, from: from ? values(from) : null, to: values(vars), group: extra.group || null, batch: batch,
          duration: vars.duration == null ? 0.5 : Math.max(0, vars.duration), ease: ease(vars.ease),
          repeat: vars.repeat || 0, yoyo: vars.yoyo === true, onUpdate: vars.onUpdate,
          at: time + (extra.after || 0) + (vars.delay || 0) + index * (vars.stagger || 0), begun: false, dead: false
        };
        // Values that only appear in "from" end where the element is now.
        if (tween.from) Object.keys(tween.from).forEach(function (key) { if (!(key in tween.to)) tween.to[key] = read(target, key); });
        overwrite(tween, vars.overwrite);
        if (tween.from && !extra.after) Object.keys(tween.from).forEach(function (key) { write(target, key, tween.from[key]); });
        tweens.push(tween);
        return tween;
      });
      if (!chosen.length && vars.onComplete) made.push(delayedCall(vars.duration || 0, vars.onComplete));
      wake();
      return { kill: function () { made.forEach(function (tween) { if (tween.kill) tween.kill(); else kill(tween); }); } };
    }

    function delayedCall(seconds, work) {
      return add({ progress: 0 }, null, { progress: 1, duration: seconds, onComplete: work });
    }

    return {
      to: function (targets, vars) { return add(targets, null, vars); },
      fromTo: function (targets, from, to) { return add(targets, from, to); },
      set: function (targets, vars) {
        list(targets).forEach(function (target) {
          var wanted = values(vars);
          Object.keys(wanted).forEach(function (key) { write(target, key, wanted[key]); });
          if (vars.clearProps) clear(target, vars.clearProps);
        });
      },
      // Steps play one after another.
      timeline: function (settings) {
        var defaults = settings && settings.defaults || {}, group = {}, length = 0;
        function step(targets, from, vars) {
          vars = Object.assign({}, defaults, vars);
          add(targets, from, vars, { group: group, after: length });
          length += (vars.delay || 0) + (vars.duration == null ? 0.5 : vars.duration);
          return line;
        }
        var line = {
          to: function (targets, vars) { return step(targets, null, vars); },
          fromTo: function (targets, from, to) { return step(targets, from, to); },
          kill: function () { tweens.forEach(function (tween) { if (tween.group === group) kill(tween); }); }
        };
        return line;
      },
      delayedCall: delayedCall,
      killTweensOf: killTweensOf,
      active: function () { return tweens.filter(function (tween) { return !tween.dead; }).length; }
    };
  }

  return { create: create, ease: ease };
});
