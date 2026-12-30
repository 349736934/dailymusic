'use strict';
/* Daily Music website: runs before the app's own code.
   The page shows the app's visual engine only, so there is no account, no library and no network. */
(function (g) {
  try { g.localStorage.setItem('mineradio-startup-fast-skip-v1', '1'); g.localStorage.setItem('mineradio-visual-guide-seen-v2', '1'); if (!/\/web\//.test(g.location.pathname)) g.localStorage.removeItem('dm-visual-winter-tree'); } catch (_) {}
  var json = function (o) { return new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } }); };
  var realFetch = g.fetch.bind(g);
  g.fetch = function (url, opts) {
    var u = String(url && url.url || url);
    if (u.indexOf('skull-decimation-points.bin') >= 0) return realFetch('assets/skull-points.json').then(function (r) { return r.json(); }).then(function (j) {
      return new Response(Uint8Array.from(atob(j.data), function (c) { return c.charCodeAt(0); }).buffer);
    });
    /* web version: lyrics, which extension-local.js lets through only after the person agrees */
    if (/\/web\//.test(g.location.pathname) && /^https:\/\/lrclib\.net\/api\//.test(u)) return realFetch(url, opts);
    if (/^\/|^https?:/.test(u) && u.indexOf(g.location.origin) !== 0) return Promise.resolve(json({}));
    if (u.charAt(0) === '/') return Promise.resolve(json({}));
    return realFetch(url, opts);
  };
  /* hold every animation frame while the page has the stage covered */
  var raf = g.requestAnimationFrame.bind(g), held = [], paused = false;
  g.requestAnimationFrame = function (f) { if (paused) { held.push(f); return -held.length; } return raf(f); };
  g.DMStageHold = function (p) { if (p === paused) return; paused = p; if (!p) { var h = held; held = []; h.forEach(function (f) { raf(f); }); } };
})(window);
