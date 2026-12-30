'use strict';

// Daily Music (Mac and iPhone): a shorter, smoother intro, and a switch to turn it off.
// On: the intro plays about 1.8x faster and fades straight into the app (no tap needed).
// Off: the app opens directly (the app's own "instant start"), from the next launch.
// Visual settings → 系统 → 开场动画.
(function (global) {
  var document = global.document;
  if (!document) return;
  var SKIP_KEY = 'mineradio-startup-fast-skip-v1';
  var SPEED = 1.8;

  function introOn() {
    try { return global.localStorage.getItem(SKIP_KEY) !== '1'; } catch (_) { return true; }
  }
  function setIntro(on) {
    try { global.localStorage.setItem(SKIP_KEY, on ? '0' : '1'); } catch (_) {}
    try { global.startupFastSkipPreference = !on; } catch (_) {}
  }

  // ---------- Faster, smoother intro ----------
  function splash() { return document.getElementById('splash'); }
  function splashShowing() { var s = splash(); return !!(s && !s.classList.contains('hide') && !s.classList.contains('exiting')); }

  // The drawn background runs on the same faster clock as the wordmark.
  if (typeof global.splashTimelineElapsed === 'function') {
    global.splashTimelineElapsed = function (elapsed) { return elapsed * SPEED; };
  }
  function speedUp() {
    var s = splash();
    if (!s || typeof s.getAnimations !== 'function') return;
    try {
      s.getAnimations({ subtree: true }).forEach(function (a) { if (a.playbackRate !== SPEED) a.playbackRate = SPEED; });
    } catch (_) {}
  }
  if (splashShowing()) {
    speedUp();
    var ticks = 0;
    (function again() { speedUp(); if (splashShowing() && ++ticks < 40) global.requestAnimationFrame(again); })();
  }

  // When the wordmark has finished, go in by itself with the app's own fade.
  var original = global.markSplashReadyToEnter;
  if (typeof original === 'function') {
    global.markSplashReadyToEnter = function () {
      var result = original.apply(this, arguments);
      global.setTimeout(function () {
        if (splashShowing() && typeof global.dismissSplash === 'function') global.dismissSplash();
      }, 120);
      return result;
    };
  }
  // Safety net: never stuck on the intro.
  global.setTimeout(function () {
    if (splashShowing() && typeof global.dismissSplash === 'function') global.dismissSplash();
  }, Math.ceil(5400 / SPEED) + 600);

  // ---------- Visual settings → 系统 → 开场动画 ----------
  function zh() { return /^zh/i.test(document.documentElement.lang || global.navigator.language || ''); }
  function t(en, cn) { return zh() ? cn : en; }
  function mount() {
    var page = document.getElementById('fx-console-page-system');
    if (!page) return false;
    if (document.getElementById('dm-intro-group')) return true;
    var fold = document.createElement('section');
    fold.id = 'dm-intro-group';
    fold.className = 'fx-fold fx-console-group open';
    fold.setAttribute('data-fx-console-tab', 'system');
    var head = document.createElement('button');
    head.type = 'button';
    head.className = 'fx-fold-head fx-console-group-head';
    head.setAttribute('aria-expanded', 'true');
    head.innerHTML = '<span class="fx-fold-title"><strong></strong><small></small></span><span class="arrow">▶</span>';
    var body = document.createElement('div');
    body.className = 'fx-fold-body fx-console-group-body';
    var seg = document.createElement('div');
    seg.className = 'fx-seg dm-intro-seg';
    seg.setAttribute('role', 'group');
    [true, false].forEach(function (value) {
      var b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('data-dm-intro', value ? 'on' : 'off');
      b.addEventListener('click', function (event) {
        event.preventDefault();
        event.stopPropagation();
        setIntro(value);
        paint();
      });
      seg.appendChild(b);
    });
    body.appendChild(seg);
    head.addEventListener('click', function () {
      var open = !fold.classList.contains('open');
      fold.classList.toggle('open', open);
      head.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    fold.appendChild(head);
    fold.appendChild(body);
    var after = document.getElementById('dm-fullscreen-group');
    if (after && after.parentNode === page) page.insertBefore(fold, after.nextSibling);
    else page.insertBefore(fold, page.firstChild);
    function paint() {
      var on = introOn();
      head.querySelector('strong').textContent = t('Intro', '开场动画');
      head.querySelector('small').textContent = t('The Daily Music animation when the app opens', '打开 App 时的 Daily Music 动画');
      Array.prototype.forEach.call(seg.querySelectorAll('button'), function (b) {
        var mine = b.getAttribute('data-dm-intro') === 'on';
        var active = mine === on;
        b.classList.toggle('active', active);
        b.setAttribute('aria-pressed', active ? 'true' : 'false');
        b.textContent = mine ? t('On', '开启') : t('Off', '关闭');
      });
    }
    paint();
    if (global.MineRadioI18n && typeof global.MineRadioI18n.subscribe === 'function') global.MineRadioI18n.subscribe(paint);
    return true;
  }
  var tries = 0;
  (function wait() { if (mount() || ++tries > 120) return; global.setTimeout(wait, 500); })();
  global.setInterval(function () { if (document.getElementById('fx-console-page-system') && !document.getElementById('dm-intro-group')) mount(); }, 2000);
})(typeof window !== 'undefined' ? window : globalThis);
