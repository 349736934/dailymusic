'use strict';
/* Daily Music web version: a still now-playing card for Apple Music songs, which play without the visuals. */
(function (g) {
  var d = g.document, card, shown = '';
  var css = d.createElement('style');
  css.textContent = 'body.am-connected::before{content:none!important}html #dm-apple-playback-notice{bottom:150px}#dm-now{display:none}html.dm-apple-playback #dm-now{position:fixed;inset:0;z-index:4;pointer-events:none;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;padding:24px 24px 150px;text-align:center;color:#f3f7ff;font-family:Onest,system-ui,-apple-system,"PingFang SC",sans-serif;background:radial-gradient(900px 620px at 50% 38%,#17356f,#070d1f 70%)}' +
    'body.empty-home-active #dm-now{display:none!important}#dm-now[hidden]{display:none!important}' +
    '#dm-now img{width:min(300px,56vw,38vh);aspect-ratio:1;object-fit:cover;border-radius:18px;margin-bottom:20px;box-shadow:0 24px 70px #000a}#dm-now b{font-weight:600;font-size:clamp(22px,3vw,30px);line-height:1.25;max-width:24ch;overflow-wrap:anywhere}#dm-now span{font-size:17px;color:#c9d8f7}';
  d.head.appendChild(css);
  function song() { try { return playQueue[currentIdx]; } catch (_) { return null; } }
  setInterval(function () {
    if (!d.documentElement.classList.contains('dm-apple-playback')) return;
    var s = song(); if (!s) return;
    var art = String(s.cover || s.artworkUrl || ''), key = [s.name, s.artist, art].join('|');
    if (key === shown) return; shown = key;
    if (!card) { card = d.createElement('div'); card.id = 'dm-now'; d.body.appendChild(card); }
    card.textContent = '';
    if (/^https:/.test(art)) { var i = new Image(); i.alt = ''; i.referrerPolicy = 'no-referrer'; i.onerror = function () { i.remove(); }; i.src = art; card.appendChild(i); }
    var n = d.createElement('b'); n.textContent = s.name || ''; var a = d.createElement('span'); a.textContent = s.artist || '';
    card.append(n, a);
  }, 400);
})(window);
