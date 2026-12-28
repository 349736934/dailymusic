(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.MineRadioLrclib = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  // Optional online lyrics from LRCLIB (lrclib.net), a free community lyrics database.
  // Off by default. When the person turns it on, Chrome asks for access to lrclib.net
  // only; the request carries the song's title, artist, album and length, nothing else.
  var API = 'https://lrclib.net/api/';
  var ORIGIN_PATTERN = 'https://lrclib.net/*';
  var PREF_KEY = 'mineradio-online-lyrics-v1';
  var SYNC_TOLERANCE = 4; // seconds a timed version may differ from the song
  var LOOSE_TOLERANCE = 2; // stricter, for matches found without the artist
  var TIMED_TAG = /\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/g;

  // ---------- Names ----------

  function trim(value) { return String(value == null ? '' : value).replace(/\s+/g, ' ').trim(); }

  function cleanedTitle(title) {
    var text = trim(title);
    [
      /\s*[([](?:feat\.?|ft\.?|featuring|with)\s[^)\]]*[)\]]/gi,
      /\s*[([][^)\]]*\b(?:remaster(?:ed)?|original|explicit|clean|radio edit|single version|album version|mono|stereo|bonus track)\b[^)\]]*[)\]]/gi,
      /\s+-\s+(?:\d{4}\s+)?(?:remaster(?:ed)?|single version|radio edit|mono|stereo)\b.*$/i,
      /\s+(?:feat\.?|ft\.?)\s.*$/i
    ].forEach(function (pattern) { text = text.replace(pattern, ''); });
    return text.trim();
  }

  function barestTitle(title) {
    return cleanedTitle(title)
      .replace(/\s*[([（【][^)\]）】]*[)\]）】]/g, '')
      .replace(/\s+-\s+.*$/, '')
      .trim();
  }

  function primaryArtist(artist) {
    var text = trim(artist);
    var parts = text.split(/\s*(?:,|&|＆|、|\/|;|\sx\s|\sand\s|\sfeat\.?\s|\sft\.?\s|\swith\s)\s*/i);
    return parts[0] ? parts[0].trim() : text;
  }

  function cleanedAlbum(album) {
    return trim(album)
      .replace(/\s+-\s+(?:Single|EP)$/i, '')
      .replace(/\s*[([][^)\]]*\b(?:deluxe|edition|version|remaster(?:ed)?|expanded|anniversary|bonus)\b[^)\]]*[)\]]/gi, '')
      .trim();
  }

  function comparable(title) {
    return barestTitle(title).toLowerCase().replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}]+/gu, '');
  }

  function sameNames(a, b) { return a.title === b.title && a.artist === b.artist && a.album === b.album; }

  /** The names as given, then cleaned up: no "(feat. …)", "(Original)", "- Single", one artist. */
  function variants(names) {
    var given = { title: trim(names.title), artist: trim(names.artist), album: trim(names.album) };
    if (!given.artist) {
      // Files without tags are often named "Title - Artist" or "Artist - Title".
      var bare = given.title.replace(/#[A-Za-z0-9]{3,8}$/, '').replace(/\.(?:mp3|m4a|flac|wav|aac|ogg|opus)$/i, '').trim();
      var parts = bare.split(/\s*-\s*/).filter(Boolean);
      if (parts.length === 2) {
        return [
          { title: parts[1], artist: parts[0], album: '' },
          { title: parts[0], artist: parts[1], album: '' },
          { title: bare, artist: '', album: '' }
        ];
      }
      return [{ title: bare, artist: '', album: '' }];
    }
    var list = [given];
    var tidy = { title: cleanedTitle(given.title), artist: primaryArtist(given.artist), album: cleanedAlbum(given.album) };
    if (!list.some(function (item) { return sameNames(item, tidy); })) list.push(tidy);
    var bareTitle = barestTitle(given.title);
    var bare2 = { title: bareTitle, artist: tidy.artist, album: '' };
    if (bareTitle && bareTitle !== tidy.title && !list.some(function (item) { return sameNames(item, bare2); })) list.push(bare2);
    return list;
  }

  // ---------- Matching ----------

  function found(item) {
    if (!item || typeof item !== 'object') return null;
    var synced = String(item.syncedLyrics || '');
    var plain = String(item.plainLyrics || '');
    var instrumental = item.instrumental === true;
    if (!synced && !plain && !instrumental) return null;
    var length = Number(item.duration);
    return { synced: synced, plain: plain, instrumental: instrumental, duration: isFinite(length) && length > 0 ? length : null, title: String(item.trackName || '') };
  }

  function score(item, duration) {
    var value = 0;
    if (item.syncedLyrics) value += 20;
    if (item.plainLyrics) value += 1;
    if (duration > 0 && Number(item.duration) > 0) value -= Math.min(15, Math.abs(Number(item.duration) - duration));
    return value;
  }

  function best(list, duration) {
    var winner = null;
    list.forEach(function (item) { if (!winner || score(item, duration) > score(winner, duration)) winner = item; });
    return winner;
  }

  function stripTimestamps(text) {
    return String(text || '').split(/\r?\n/).map(function (line) { return line.replace(TIMED_TAG, '').trim(); }).join('\n').trim();
  }

  // ---------- Client ----------

  function create(options) {
    options = options || {};
    var fetchImpl = options.fetch || (root && typeof root.fetch === 'function' ? root.fetch.bind(root) : null);
    var sleep = options.sleep || function (ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); };
    var cache = new Map();
    var queue = Promise.resolve();

    // One request at a time; patient when LRCLIB asks to slow down.
    function request(path, params) {
      var url = API + path + '?' + Object.keys(params).filter(function (key) { return params[key] !== '' && params[key] != null; })
        .map(function (key) { return encodeURIComponent(key) + '=' + encodeURIComponent(params[key]); }).join('&');
      var run = queue.then(async function () {
        for (var attempt = 0; attempt < 3; attempt += 1) {
          var controller = typeof AbortController === 'function' ? new AbortController() : null;
          var timer = controller ? setTimeout(function () { controller.abort(); }, 8000) : 0;
          var response;
          try {
            response = await fetchImpl(url, { credentials: 'omit', cache: 'no-store', signal: controller ? controller.signal : undefined });
          } finally { if (timer) clearTimeout(timer); }
          if (response.status === 404) return null;
          if ((response.status === 429 || response.status >= 500) && attempt < 2) {
            var retryAfter = Number(response.headers && response.headers.get && response.headers.get('Retry-After')) || 0;
            await sleep(Math.min(4000, Math.max(retryAfter * 1000, 1000 * (attempt + 1))));
            continue;
          }
          if (!response.ok) throw new Error('LRCLIB_' + response.status);
          return response.json();
        }
        throw new Error('LRCLIB_BUSY');
      });
      queue = run.then(function () { return sleep(120); }, function () { return sleep(120); });
      return run;
    }

    function exactMatch(names, duration) {
      return request('get', {
        track_name: names.title,
        artist_name: names.artist,
        album_name: names.album,
        duration: duration > 0 ? Math.round(duration) : ''
      }).then(found);
    }

    function searchMatch(names, duration) {
      return request('search', { track_name: names.title, artist_name: names.artist }).then(function (list) {
        if (!Array.isArray(list)) return null;
        var wanted = comparable(names.title);
        var sameSong = list.filter(function (item) {
          var title = comparable(item && item.trackName);
          return title && (!wanted || title === wanted || title.indexOf(wanted) === 0 || wanted.indexOf(title) === 0);
        });
        return found(best(sameSong, duration));
      });
    }

    function looseMatch(params, title, duration) {
      return request('search', params).then(function (list) {
        if (!Array.isArray(list)) return null;
        var close = list.filter(function (item) {
          return item && item.syncedLyrics && Number(item.duration) > 0 && Math.abs(Number(item.duration) - duration) <= LOOSE_TOLERANCE;
        });
        if (title) {
          var wanted = comparable(title);
          close = close.filter(function (item) { return comparable(item.trackName) === wanted; });
        }
        return found(best(close, duration));
      });
    }

    async function resolve(names, duration) {
      var plainFallback = null;
      var failures = 0;

      function accept(hit, tolerance) {
        if (!hit) return null;
        if (hit.instrumental && !hit.synced && !hit.plain) return { synced: '', plain: '', instrumental: true };
        var lengthMatches = !(duration > 0) || hit.duration == null || Math.abs(hit.duration - duration) <= tolerance;
        if (hit.synced && lengthMatches) return { synced: hit.synced, plain: hit.plain, instrumental: false };
        var words = hit.plain || stripTimestamps(hit.synced);
        if (!plainFallback && words) plainFallback = words;
        return null;
      }
      async function attempt(work) {
        try { return await work(); } catch (_) { failures += 1; return null; }
      }

      var list = variants(names);
      var withArtist = list.filter(function (item) { return item.artist; });
      var answer;
      for (var i = 0; i < withArtist.length; i += 1) {
        answer = accept(await attempt(function () { return exactMatch(withArtist[i], duration); }), SYNC_TOLERANCE);
        if (answer) return answer;
      }
      for (var j = 0; j < withArtist.length; j += 1) {
        answer = accept(await attempt(function () { return searchMatch(withArtist[j], duration); }), SYNC_TOLERANCE);
        if (answer) return answer;
      }
      if (duration > 0) {
        var queries = [];
        withArtist.forEach(function (item) { var q = item.title + ' ' + item.artist; if (queries.indexOf(q) < 0) queries.push(q); });
        for (var k = 0; k < Math.min(2, queries.length); k += 1) {
          answer = accept(await attempt(function () { return looseMatch({ q: queries[k] }, '', duration); }), LOOSE_TOLERANCE);
          if (answer) return answer;
        }
        var titles = [];
        list.forEach(function (item) { if (titles.indexOf(item.title) < 0) titles.push(item.title); });
        for (var m = 0; m < Math.min(3, titles.length); m += 1) {
          answer = accept(await attempt(function () { return looseMatch({ track_name: titles[m] }, titles[m], duration); }), LOOSE_TOLERANCE);
          if (answer) return answer;
        }
      }
      if (plainFallback) return { synced: '', plain: plainFallback, instrumental: false };
      // Some lookups failed (busy or offline), so "no lyrics" isn't certain: try again next time.
      if (failures > 0) throw new Error('LRCLIB_UNAVAILABLE');
      return { synced: '', plain: '', instrumental: false };
    }

    /** Looks up lyrics for { title, artist, album, duration }. Resolves to { synced, plain, instrumental }. */
    function lookup(track) {
      if (!fetchImpl) return Promise.reject(new Error('LRCLIB_FETCH_UNAVAILABLE'));
      var names = { title: trim(track && (track.title || track.name)), artist: trim(track && track.artist), album: trim(track && track.album) };
      var duration = Math.max(0, Number(track && track.duration) || 0);
      if (!names.title) return Promise.resolve({ synced: '', plain: '', instrumental: false });
      var key = [names.title, names.artist, names.album, Math.round(duration)].join('\u001f').toLowerCase();
      if (cache.has(key)) return cache.get(key);
      var pending = resolve(names, duration);
      cache.set(key, pending);
      pending.catch(function () { cache.delete(key); });
      return pending;
    }

    return Object.freeze({ lookup: lookup });
  }

  /** Untimed lyrics spread across the song (longer lines get more time), so they still scroll. */
  function spreadPlain(plain, duration) {
    var lines = String(plain || '').split(/\r?\n/).map(function (line) { return line.trim(); }).filter(Boolean);
    duration = Number(duration) || 0;
    if (!lines.length || duration <= 0) return '';
    var start = Math.min(12, duration * 0.06);
    var end = Math.max(start + 1, duration * 0.94);
    var weights = lines.map(function (line) { return line.length + 6; });
    var total = weights.reduce(function (sum, w) { return sum + w; }, 0);
    var at = start;
    return lines.map(function (line, index) {
      var stamp = '[' + String(Math.floor(at / 60)).padStart(2, '0') + ':' + (at % 60).toFixed(2).padStart(5, '0') + ']';
      at += (end - start) * weights[index] / total;
      return stamp + line;
    }).join('\n');
  }

  // ---------- The person's choice ----------

  function readPreference() {
    try { return root.localStorage && root.localStorage.getItem(PREF_KEY) === 'on'; } catch (_) { return false; }
  }

  function writePreference(on) {
    try { if (root.localStorage) root.localStorage.setItem(PREF_KEY, on ? 'on' : 'off'); } catch (_) {}
  }

  function permissionsApi() {
    return root && root.chrome && root.chrome.permissions ? root.chrome.permissions : null;
  }

  /** True when the person turned online lyrics on and Chrome still allows lrclib.net. */
  function isEnabled() {
    if (!readPreference()) return Promise.resolve(false);
    var permissions = permissionsApi();
    if (!permissions) return Promise.resolve(true);
    return new Promise(function (resolve) {
      try { permissions.contains({ origins: [ORIGIN_PATTERN] }, function (granted) { resolve(!!granted); }); }
      catch (_) { resolve(false); }
    });
  }

  /** Must run from a click: Chrome only shows its permission prompt for a user action. */
  function setEnabled(on) {
    var permissions = permissionsApi();
    if (!on) {
      writePreference(false);
      if (permissions) { try { permissions.remove({ origins: [ORIGIN_PATTERN] }, function () {}); } catch (_) {} }
      return Promise.resolve(false);
    }
    if (!permissions) { writePreference(true); return Promise.resolve(true); }
    return new Promise(function (resolve) {
      try {
        permissions.request({ origins: [ORIGIN_PATTERN] }, function (granted) {
          writePreference(!!granted);
          resolve(!!granted);
        });
      } catch (_) { writePreference(false); resolve(false); }
    });
  }

  return Object.freeze({
    create: create,
    spreadPlain: spreadPlain,
    isEnabled: isEnabled,
    setEnabled: setEnabled,
    readPreference: readPreference,
    ORIGIN_PATTERN: ORIGIN_PATTERN,
    _private: Object.freeze({ variants: variants, cleanedTitle: cleanedTitle, barestTitle: barestTitle, primaryArtist: primaryArtist, cleanedAlbum: cleanedAlbum, comparable: comparable })
  });
});
