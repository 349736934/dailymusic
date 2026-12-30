'use strict';
// If Daily Music can't start, say so and offer a way out instead of leaving the intro on screen.
// Loaded before everything else, and depends on nothing else.
(function (global) {
  var document = global.document, LIMIT = 15, seen = 0, firstError = '', card = null;
  global.addEventListener('error', function (event) {
    if (!firstError && event && event.message) firstError = String(event.message).slice(0, 200);
  });
  function zh() { return /^zh/i.test(document.documentElement.lang || global.navigator.language || ''); }
  function started() {
    var splash = document.getElementById('splash');
    return !!document.body && !document.body.classList.contains('splash-active') && typeof global.dismissSplash === 'function'
      && (!splash || splash.classList.contains('hide') || splash.classList.contains('exiting') || splash.style.display === 'none');
  }
  // Settings that could stop the app from drawing. Music, playlists, sign-ins and choices are kept.
  function resetSettings() {
    try {
      Object.keys(global.localStorage).forEach(function (key) {
        if (!/consent|privacy|google|sync|lyrics|apple|playlist|library|track|listen|stat|locale|lang/i.test(key)) global.localStorage.removeItem(key);
      });
    } catch (_) {}
    global.location.reload();
  }
  function button(text, quiet, run) {
    var b = document.createElement('button');
    b.type = 'button'; b.textContent = text; if (quiet) b.className = 'quiet';
    b.addEventListener('click', run);
    return b;
  }
  function show() {
    card = document.createElement('section');
    card.id = 'dm-start-failed'; card.className = 'dm-note'; card.setAttribute('role', 'alert');
    var title = document.createElement('strong'), body = document.createElement('p'), row = document.createElement('div');
    title.textContent = zh() ? 'Daily Music 未能启动' : 'Daily Music couldn’t start';
    body.textContent = (zh() ? '请先重试。如果仍无法打开，请重置视觉设置，您的音乐和歌单会保留。' : 'Try again first. If it still won’t open, reset the visual settings. Your music and playlists are kept.')
      + (firstError ? ' (' + firstError + ')' : '');
    row.className = 'dm-note-row';
    row.append(button(zh() ? '重试' : 'Try again', false, function () { global.location.reload(); }), button(zh() ? '重置设置' : 'Reset settings', true, resetSettings));
    card.append(title, body, row);
    document.body.appendChild(card);
  }
  var timer = global.setInterval(function () {
    if (started()) { if (card) card.remove(); global.clearInterval(timer); return; }
    if (document.hidden || card || !document.body) return;
    seen += 1;
    if (seen >= LIMIT) show();
  }, 1000);
})(window);
