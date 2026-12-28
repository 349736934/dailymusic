'use strict';

// Daily Music 小彩蛋: double-tap the Apple Music logo ("AM") anywhere and a wish card opens,
// writing 世界和平 (world peace) into its four boxes, one character at a time.
// Its own small card in the style of MineRadio's 心愿是 card; it never touches sign-in.
(function (global) {
  var document = global.document;
  if (!document) return;
  // Chinese: 心愿是 · 世界和平 in four boxes. English: My wish is · WORLD / PEACE, letter by letter.
  function wish() { return zh() ? { title: '心愿是', rows: [['世', '界', '和', '平']] } : { title: 'My wish is', rows: [['W', 'O', 'R', 'L', 'D'], ['P', 'E', 'A', 'C', 'E']] }; }
  var TAP_GAP = 380, timers = [];

  function zh() { return /^zh/i.test(document.documentElement.lang || global.navigator.language || ''); }

  function build() {
    var mask = document.getElementById('dm-peace');
    if (mask) return mask;
    mask = document.createElement('div');
    mask.id = 'dm-peace';
    mask.hidden = true;
    mask.innerHTML =
      '<div class="dm-peace-card" role="dialog" aria-modal="true" aria-labelledby="dm-peace-title">' +
        '<button class="dm-peace-close" type="button" aria-label="Close">×</button>' +
        '<span class="dm-peace-eyes" aria-hidden="true"><i class="big"></i><i class="small"></i></span>' +
        '<h1 id="dm-peace-title"></h1>' +
        '<div class="dm-peace-rows"></div>' +
        '<p class="dm-peace-line"></p>' +
      '</div>';
    document.body.appendChild(mask);
    mask.addEventListener('click', function (event) {
      if (event.target === mask || event.target.closest('.dm-peace-close')) close();
    });
    document.addEventListener('keydown', function (event) { if (event.key === 'Escape' && !mask.hidden) close(); });
    return mask;
  }

  function clearTimers() { timers.forEach(global.clearTimeout); timers = []; }

  function open() {
    var mask = build();
    clearTimers();
    var w = wish();
    mask.querySelector('#dm-peace-title').textContent = w.title;
    mask.querySelector('.dm-peace-close').setAttribute('aria-label', zh() ? '关闭' : 'Close');
    var rows = mask.querySelector('.dm-peace-rows');
    rows.innerHTML = '';
    rows.classList.toggle('letters', !zh());
    var chars = [];
    w.rows.forEach(function (row) {
      var line = document.createElement('div');
      line.className = 'dm-peace-cells';
      line.style.gridTemplateColumns = 'repeat(' + row.length + ', 1fr)';
      row.forEach(function (char) {
        var cell = document.createElement('span');
        cell.className = 'dm-peace-cell';
        line.appendChild(cell);
        chars.push({ cell: cell, char: char });
      });
      rows.appendChild(line);
    });
    mask.classList.remove('done');
    mask.querySelector('.dm-peace-line').textContent = '';
    mask.hidden = false;
    global.requestAnimationFrame(function () { mask.classList.add('show'); });
    // The wish writes itself, one character at a time (quicker for the ten English letters).
    var step = chars.length > 4 ? 190 : 420;
    chars.forEach(function (entry, index) {
      timers.push(global.setTimeout(function () {
        if (chars[index - 1]) chars[index - 1].cell.classList.remove('typing');
        entry.cell.classList.add('typing', 'filled');
        entry.cell.textContent = entry.char;
      }, 650 + index * step));
    });
    timers.push(global.setTimeout(function () {
      chars.forEach(function (entry) { entry.cell.classList.remove('typing'); });
      mask.classList.add('done');
      mask.querySelector('.dm-peace-line').textContent = zh() ? '愿世界和平，愿你被音乐温柔以待。' : 'World peace, and good music for everyone.';
      if (global.navigator.vibrate) { try { global.navigator.vibrate(18); } catch (_) {} }
    }, 650 + chars.length * step + 200));
  }

  function close() {
    var mask = document.getElementById('dm-peace');
    if (!mask || mask.hidden) return;
    clearTimers();
    mask.classList.remove('show');
    global.setTimeout(function () { mask.hidden = true; }, 220);
  }

  // A double tap (or double click) on the Apple Music logo (the Google logo in the Chrome extension), wherever it shows. The first tap
  // may open the Account page over the logo, so the second tap only has to land in the same spot.
  var first = null;
  function onAppleLogo(event) {
    var logos = document.querySelectorAll('.provider-logo.apple-music, .provider-logo.google');
    for (var i = 0; i < logos.length; i++) {
      var r = logos[i].getBoundingClientRect();
      if (r.width > 0 && event.clientX >= r.left - 6 && event.clientX <= r.right + 6 && event.clientY >= r.top - 6 && event.clientY <= r.bottom + 6) return true;
    }
    return false;
  }
  document.addEventListener('pointerdown', function (event) {
    var now = Date.now();
    if (first && now - first.at < TAP_GAP && Math.abs(event.clientX - first.x) < 30 && Math.abs(event.clientY - first.y) < 30) {
      first = null;
      event.preventDefault(); event.stopPropagation();
      global.setTimeout(open, 60);
      return;
    }
    first = onAppleLogo(event) ? { at: now, x: event.clientX, y: event.clientY } : null;
  }, true);

  global.DailyMusicPeace = Object.freeze({ open: open, close: close });
})(typeof window !== 'undefined' ? window : globalThis);
