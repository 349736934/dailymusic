(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.MineRadioLrclib = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  // Online lyrics from LRCLIB (lrclib.net), a free community lyrics database, looked up
  // the way the Mac app does. Nothing is sent until the person agrees (or after they turn it
  // off); a request carries the song's title, artist, album and length, nothing else.
  var API = 'https://lrclib.net/api/';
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

  /** Found lyrics are kept on this computer, so a song is only looked up once. */
  function diskStore() {
    var opening = null, KEEP = 600;
    function open() {
      if (!root || !root.indexedDB) return Promise.reject(new Error('NO_INDEXED_DB'));
      if (!opening) {
        opening = new Promise(function (resolve, reject) {
          var ask = root.indexedDB.open('daily-music-lyrics', 1);
          ask.onupgradeneeded = function () { ask.result.createObjectStore('lyrics', { keyPath: 'key' }).createIndex('at', 'at'); };
          ask.onsuccess = function () { ask.result.onversionchange = function () { ask.result.close(); opening = null; }; resolve(ask.result); };
          ask.onerror = function () { reject(ask.error); };
          ask.onblocked = function () { reject(new Error('BLOCKED')); };
        });
        opening.catch(function () { opening = null; });
      }
      return opening;
    }
    return {
      get: function (key) {
        return open().then(function (db) {
          return new Promise(function (resolve, reject) {
            var ask = db.transaction('lyrics').objectStore('lyrics').get(key);
            ask.onsuccess = function () { resolve(ask.result || null); };
            ask.onerror = function () { reject(ask.error); };
          });
        }).catch(function () { return null; });
      },
      put: function (key, answer) {
        return open().then(function (db) {
          return new Promise(function (resolve) {
            var work = db.transaction('lyrics', 'readwrite'), store = work.objectStore('lyrics');
            store.put({ key: key, at: Date.now(), answer: answer });
            var count = store.count();
            count.onsuccess = function () {
              var extra = count.result - KEEP;
              if (extra <= 0) return;
              store.index('at').openCursor().onsuccess = function (event) {
                var cursor = event.target.result;
                if (cursor && extra-- > 0) { cursor.delete(); cursor.continue(); }
              };
            };
            work.oncomplete = work.onerror = work.onabort = function () { resolve(); };
          });
        }).catch(function () {});
      }
    };
  }
  var EMPTY_AGE = 3 * 24 * 3600 * 1000; // "no lyrics" is checked again after a few days

  function create(options) {
    options = options || {};
    // The extension blocks outside requests; this is its one opening for lyrics (extension-local.js).
    var fetchImpl = options.fetch || function (url, init) {
      var open = root && root.MineradioLocal && root.MineradioLocal.lyricsFetch;
      return open ? open(url, init) : Promise.reject(new Error('LRCLIB_FETCH_UNAVAILABLE'));
    };
    var disk = options.store === undefined ? diskStore() : options.store;
    var simplified = options.simplified || root && root.MineRadioSimplified || function (text) { return text; };
    var sleep = options.sleep || function (ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); };
    var cache = new Map();
    var nextAt = 0;

    // Requests go out a little apart, and wait when LRCLIB asks to slow down.
    async function takeTurn() {
      var now = Date.now(), at = Math.max(now, nextAt);
      nextAt = at + 50;
      if (at > now) await sleep(at - now);
    }
    function request(path, params) {
      var url = API + path + '?' + Object.keys(params).filter(function (key) { return params[key] !== '' && params[key] != null; })
        .map(function (key) { return encodeURIComponent(key) + '=' + encodeURIComponent(params[key]); }).join('&');
      return (async function () {
        for (var attempt = 0; attempt < 3; attempt += 1) {
          await takeTurn();
          var controller = typeof AbortController === 'function' ? new AbortController() : null;
          var timer = controller ? setTimeout(function () { controller.abort(); }, 8000) : 0;
          var response;
          try {
            response = await fetchImpl(url, { credentials: 'omit', cache: 'no-store', signal: controller ? controller.signal : undefined });
          } finally { if (timer) clearTimeout(timer); }
          if (response.status === 404) return null;
          if ((response.status === 429 || response.status >= 500) && attempt < 2) {
            var retryAfter = Number(response.headers && response.headers.get && response.headers.get('Retry-After')) || 0;
            nextAt = Math.max(nextAt, Date.now() + Math.min(4000, Math.max(retryAfter * 1000, 1000 * (attempt + 1))));
            continue;
          }
          if (!response.ok) throw new Error('LRCLIB_' + response.status);
          return response.json();
        }
        throw new Error('LRCLIB_BUSY');
      })();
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

    async function resolve(names, duration, alternateNames) {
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
      function known(list, item) { return list.some(function (other) { return sameNames(other, item); }); }

      var list = variants(names);
      // The same names in simplified characters.
      list.slice().forEach(function (item) {
        var plainer = { title: simplified(item.title), artist: simplified(item.artist), album: simplified(item.album) };
        if (!known(list, plainer)) list.push(plainer);
      });
      var withArtist = list.filter(function (item) { return item.artist; });
      var answer, i;

      // 1. Search by title and artist: as given, then cleaned up. The version whose length is
      //    closest wins, so this finds what an exact lookup would.
      for (i = 0; i < withArtist.length; i += 1) {
        answer = accept(await attempt(function () { return searchMatch(withArtist[i], duration); }), SYNC_TOLERANCE);
        if (answer) return answer;
      }
      // 2. LRCLIB's own exact lookup, in case the search missed it.
      if (withArtist.length) {
        answer = accept(await attempt(function () { return exactMatch(withArtist[0], duration); }), SYNC_TOLERANCE);
        if (answer) return answer;
      }
      // 3. Other spellings of the song (Chinese names for songs Apple lists in English).
      var extraTitles = [];
      if (alternateNames) {
        var others = await Promise.resolve().then(alternateNames).catch(function () { return []; }) || [];
        others = others.concat(others.map(function (o) { return { title: simplified(o.title), artist: simplified(o.artist), album: simplified(o.album) }; }));
        for (var n = 0; n < others.length; n += 1) {
          var other = { title: trim(others[n].title), artist: trim(others[n].artist), album: trim(others[n].album) };
          if (!other.title || !other.artist) continue;
          if (extraTitles.indexOf(other.title) < 0) extraTitles.push(other.title);
          var spellings = variants(other);
          for (i = 0; i < spellings.length; i += 1) {
            if (known(list, spellings[i])) continue;
            list.push(spellings[i]); withArtist.push(spellings[i]);
            answer = accept(await attempt(function () { return searchMatch(spellings[i], duration); }), SYNC_TOLERANCE);
            if (answer) return answer;
          }
        }
      }
      // 4. Free text, then the title alone. Only a timed version of the same length is trusted.
      if (duration > 0) {
        var queries = [];
        withArtist.forEach(function (item) { var q = item.title + ' ' + item.artist; if (queries.indexOf(q) < 0) queries.push(q); });
        for (var k = 0; k < Math.min(2, queries.length); k += 1) {
          answer = accept(await attempt(function () { return looseMatch({ q: queries[k] }, '', duration); }), LOOSE_TOLERANCE);
          if (answer) return answer;
        }
        var titles = [];
        list.forEach(function (item) { if (titles.indexOf(item.title) < 0) titles.push(item.title); });
        extraTitles.forEach(function (title) { if (titles.indexOf(title) < 0) titles.push(title); });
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

    /**
     * Looks up lyrics for { title, artist, album, duration }. Resolves to { synced, plain, instrumental }.
     * more.alternateNames gives other spellings, and is only asked for when the names find nothing.
     */
    function lookup(track, more) {
      var names = { title: trim(track && (track.title || track.name)), artist: trim(track && track.artist), album: trim(track && track.album) };
      var duration = Math.max(0, Number(track && track.duration) || 0);
      if (!names.title) return Promise.resolve({ synced: '', plain: '', instrumental: false });
      var key = [names.title, names.artist, names.album, Math.round(duration)].join('\u001f').toLowerCase();
      if (cache.has(key)) return cache.get(key);
      var pending = (async function () {
        var saved = disk ? await disk.get(key) : null;
        var kept = saved && saved.answer;
        if (kept && (kept.synced || kept.plain || kept.instrumental || Date.now() - saved.at < EMPTY_AGE)) return kept;
        var answer = await resolve(names, duration, more && more.alternateNames);
        if (disk) disk.put(key, answer);
        return answer;
      })();
      cache.set(key, pending);
      if (cache.size > 300) cache.delete(cache.keys().next().value);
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

  function choice() {
    try { return root.localStorage && root.localStorage.getItem(PREF_KEY) || ''; } catch (_) { return ''; }
  }
  function readPreference() { return choice() === 'on'; }
  /** True once the person has said yes or no to online lyrics. */
  function hasChosen() { return choice() === 'on' || choice() === 'off'; }
  function isEnabled() { return Promise.resolve(readPreference()); }

  function setEnabled(on) {
    try { if (root.localStorage) root.localStorage.setItem(PREF_KEY, on ? 'on' : 'off'); } catch (_) {}
    var now = readPreference();
    try { root.dispatchEvent(new CustomEvent('daily-music-lyrics', { detail: { on: now } })); } catch (_) {}
    return Promise.resolve(now);
  }

  return Object.freeze({
    create: create,
    spreadPlain: spreadPlain,
    isEnabled: isEnabled,
    setEnabled: setEnabled,
    readPreference: readPreference,
    hasChosen: hasChosen,
    _private: Object.freeze({ variants: variants, cleanedTitle: cleanedTitle, barestTitle: barestTitle, primaryArtist: primaryArtist, cleanedAlbum: cleanedAlbum, comparable: comparable })
  });
});
