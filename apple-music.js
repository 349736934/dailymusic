'use strict';
// Daily Music: Apple Music for the Chrome extension and the web version.
//
// Chrome extensions can't load Apple's MusicKit script themselves, so the extension shows this
// page in a frame and talks to it with messages. Apple's player signs in, lists and plays the
// music here; the extension only receives song names, artwork links and the playback position.
(function (global) {
  var ALLOWED = ['chrome-extension://ebedknclnfgfbfdbcefeaoebaaokffah'].concat(global.location.origin, global.DAILY_MUSIC_TEST_ORIGINS || []);
  var SCRIPT = 'https://js-cdn.music.apple.com/musickit/v3/musickit.js';
  var $ = function (id) { return document.getElementById(id); };
  // Firefox has no ancestorOrigins; there, only a page on this same site can be read.
  var parentOrigin = global.location.ancestorOrigins && global.location.ancestorOrigins[0] || (function () { try { return global.parent.location.origin; } catch (_) { return ''; } })();

  if (global.parent === global || ALLOWED.indexOf(parentOrigin) < 0) {
    if (global.parent === global) { document.body.classList.add('page'); $('about').hidden = false; }
    return;
  }

  var music = null, loading = null, subscription = null, current = '', timer = null, lang = 'en';
  var stations = Object.create(null);

  function fail(code, message) { var e = new Error(message || code); e.code = code; return e; }
  function send(message) { global.parent.postMessage(Object.assign({ dailyMusic: 1 }, message), parentOrigin); }
  function emit(event, payload) { send({ event: event, payload: payload }); }

  // ---------- Starting Apple's player ----------
  function start() {
    if (loading) return loading;
    loading = new Promise(function (resolve, reject) {
      if (!global.DAILY_MUSIC_APPLE_TOKEN) return reject(fail('MUSICKIT_NOT_REGISTERED', 'No Apple Music token'));
      var give = setTimeout(function () { reject(fail('APPLE_MUSIC_UNREACHABLE', 'Apple Music did not answer')); }, 20000);
      function ready() {
        Promise.resolve(global.MusicKit.configure({ developerToken: global.DAILY_MUSIC_APPLE_TOKEN, app: { name: 'Daily Music', build: '1.6.4' } }))
          .then(function (instance) {
            clearTimeout(give);
            music = instance || global.MusicKit.getInstance();
            music.addEventListener('playbackStateDidChange', publish);
            music.addEventListener('nowPlayingItemDidChange', publish);
            music.addEventListener('authorizationStatusDidChange', function () { subscription = null; emit('appleMusic.account', {}); });
            resolve(music);
          }, function (error) { clearTimeout(give); reject(fail('MUSICKIT_NOT_REGISTERED', error && error.message)); });
      }
      if (global.MusicKit) return ready();
      document.addEventListener('musickitloaded', ready, { once: true });
      var tag = document.createElement('script');
      tag.src = SCRIPT; tag.async = true;
      tag.onerror = function () { clearTimeout(give); reject(fail('APPLE_MUSIC_UNREACHABLE', 'Apple Music could not be reached')); };
      document.head.appendChild(tag);
    });
    loading.catch(function (error) { if (error.code === 'APPLE_MUSIC_UNREACHABLE') loading = null; });
    return loading;
  }

  async function api(path, params) {
    try {
      var answer = await music.api.music(path, params || {});
      return answer && answer.data || {};
    } catch (error) {
      var status = error && (error.status || error.response && error.response.status || error.data && error.data.status);
      if (Number(status) === 401) throw fail('MUSICKIT_NOT_REGISTERED', 'Apple refused the token');
      throw fail('APPLE_MUSIC_REQUEST_FAILED', error && error.message);
    }
  }
  function signedIn() { if (!music || !music.isAuthorized) throw fail('APPLE_MUSIC_NOT_AUTHORIZED', 'Connect Apple Music first'); }
  function store(path) { return '/v1/catalog/{{storefrontId}}/' + path; }
  function isLibrary(id) { return /^[ilpr]\./.test(id); }

  // Follows Apple's pages until there are enough items.
  async function pages(path, params, max) {
    var list = [], offset = Number(params && params.offset) || 0;
    while (list.length < max) {
      var size = Math.min(Number(params && params.limit) || 100, max - list.length);
      var page = await api(path, Object.assign({}, params, { limit: size, offset: offset }));
      var data = Array.isArray(page.data) ? page.data : [];
      list = list.concat(data);
      offset += data.length;
      if (!page.next || !data.length) break;
    }
    return list;
  }

  // ---------- Shapes the extension understands ----------
  function art(artwork, size) {
    var url = artwork && artwork.url || '';
    if (!/^https:/.test(url)) return '';
    return url.replace('{w}', size).replace('{h}', size).replace('{c}', 'bb').replace('{f}', 'jpg');
  }
  function catalogTwin(item) {
    var related = item.relationships && item.relationships.catalog && item.relationships.catalog.data;
    return related && related[0] || null;
  }
  function song(item) {
    var a = item.attributes || {}, twin = catalogTwin(item), b = twin && twin.attributes || {};
    var preview = (a.previews && a.previews[0] || b.previews && b.previews[0] || {}).url || '';
    return {
      id: String(item.id), title: a.name || '', artist: a.artistName || '', album: a.albumName || '',
      duration: (Number(a.durationInMillis) || 0) / 1000, artwork: art(a.artwork, 600) || art(b.artwork, 600),
      playable: !!a.playParams, previewUrl: preview, isrc: a.isrc || b.isrc || ''
    };
  }
  function songs(list) { return (list || []).filter(function (x) { return /songs$/.test(x.type); }).map(song); }
  function album(item) { var a = item.attributes || {}; return { kind: 'album', id: String(item.id), title: a.name || '', subtitle: a.artistName || '', artwork: art(a.artwork, 400) }; }
  function playlist(item) {
    var a = item.attributes || {};
    return { kind: 'playlist', id: String(item.id), title: a.name || '', name: a.name || '', subtitle: a.curatorName || '', curator: a.curatorName || '', artwork: art(a.artwork, 400) };
  }
  function artist(item) { var a = item.attributes || {}; return { kind: 'artist', id: String(item.id), title: a.name || '', subtitle: '', artwork: art(a.artwork, 400) }; }
  function station(item) {
    var a = item.attributes || {}; stations[item.id] = true;
    return { kind: 'station', id: String(item.id), title: a.name || '', subtitle: a.isLive ? 'Live' : 'Station', artwork: art(a.artwork, 400) };
  }
  function tile(item) {
    if (/albums$/.test(item.type)) return album(item);
    if (/playlists$/.test(item.type)) return playlist(item);
    if (item.type === 'stations') return station(item);
    return null;
  }
  function section(title, items, list) { return { title: title || '', items: (items || []).filter(Boolean), songs: list || [] }; }
  function byName(a, b) { return a.title.localeCompare(b.title); }
  function newest(a, b) { return String(b.attributes && b.attributes.releaseDate || '').localeCompare(String(a.attributes && a.attributes.releaseDate || '')); }

  // ---------- Account ----------
  async function status() {
    try { await start(); }
    catch (error) {
      if (error.code === 'MUSICKIT_NOT_REGISTERED') return { authorization: 'notDetermined', canPlayCatalog: false, canBecomeSubscriber: false, storefront: '', catalogReady: false };
      throw error;
    }
    if (!music.isAuthorized) return { authorization: 'notDetermined', canPlayCatalog: false, canBecomeSubscriber: false, storefront: '' };
    if (subscription === null) {
      try {
        var meta = (await api('/v1/me/account', { meta: 'subscription' })).meta;
        subscription = !!(meta && meta.subscription && meta.subscription.active);
      } catch (_) { subscription = null; }
    }
    // When Apple doesn't say, let the song try; playing reports a missing subscription itself.
    return { authorization: 'authorized', canPlayCatalog: subscription !== false, canBecomeSubscriber: subscription === false, storefront: music.storefrontId || '', catalogReady: true };
  }

  // Apple opens its sign-in window from a click, and that click has to happen on this page.
  var text = {
    en: { go: 'Continue with Apple Music', wait: 'Finish signing in in Apple’s window…', no: 'Sign-in was closed. You can try again.', off: 'Apple Music isn’t available right now.' },
    zh: { go: '继续使用 Apple Music', wait: '请在 Apple 的窗口中完成登录…', no: '登录窗口已关闭，可以重试。', off: 'Apple Music 暂时无法使用。' }
  };
  function say(key) { $('note').textContent = key ? text[lang][key] : ''; }
  async function showSignIn(params) {
    lang = /^zh/i.test(params.lang || '') ? 'zh' : 'en';
    document.documentElement.lang = lang;
    $('go').textContent = text[lang].go;
    $('signin').hidden = false;
    $('go').disabled = true; say('');
    try { await start(); } catch (_) { say('off'); }
    $('go').disabled = false; // also after a failure, so it can be tried again
    return {};
  }
  $('go').addEventListener('click', function () {
    if (!music) { showSignIn({ lang: lang }); return; }
    var done = false;
    $('go').disabled = true; say('wait');
    // Closing Apple's window doesn't always report back, so the button comes back by itself.
    setTimeout(function () { if (!done) $('go').disabled = false; }, 6000);
    music.authorize().then(function () {
      done = true; say(''); $('signin').hidden = true; subscription = null;
      emit('appleMusic.account', {});
    }, function () { done = true; say('no'); }).then(function () { $('go').disabled = false; });
  });

  // ---------- Browsing ----------
  async function search(p) {
    signedIn();
    var term = String(p.term || '').trim(), offset = Math.max(0, Number(p.offset) || 0);
    if (!term) return { songs: [], hasMore: false };
    var r = (await api(store('search'), { term: term, types: offset ? 'songs' : 'songs,artists', limit: Math.min(25, Number(p.limit) || 25), offset: offset })).results || {};
    var out = { songs: songs(r.songs && r.songs.data), hasMore: !!(r.songs && r.songs.next) };
    if (!offset) out.artists = (r.artists && r.artists.data || []).slice(0, 6).map(artist);
    return out;
  }
  async function home() {
    var both = await Promise.all([
      api('/v1/me/recent/played', { limit: 10 }).catch(function () { return {}; }),
      api('/v1/me/recommendations', { limit: 30 })
    ]);
    var out = [], recent = (both[0].data || []).map(tile).filter(Boolean);
    if (recent.length) out.push(section('Recently Played', recent));
    (both[1].data || []).forEach(function (r) {
      var title = r.attributes && r.attributes.title && r.attributes.title.stringForDisplay || '';
      var items = (r.relationships && r.relationships.contents && r.relationships.contents.data || []).map(tile).filter(Boolean);
      if (title) out = out.filter(function (s) { return s.title !== title; });
      if (items.length) out.push(section(title, items));
    });
    return out;
  }
  async function charts() {
    var r = (await api(store('charts'), { types: 'songs,albums,playlists', chart: 'most-played', limit: 20 })).results || {};
    return (r.songs || []).map(function (c) { return section(c.name, [], songs(c.data)); })
      .concat((r.albums || []).concat(r.playlists || []).map(function (c) { return section(c.name, (c.data || []).map(tile)); }))
      .filter(function (s) { return s.items.length || s.songs.length; });
  }
  async function radio() {
    var names = ['Hits', 'Chill', 'Hip-Hop', 'Pop', 'Rock', 'Jazz'];
    var asks = [api(store('stations'), { 'filter[identity]': 'personal' }), api(store('stations'), { 'filter[featured]': 'apple-music-live-radio' })]
      .concat(names.map(function (n) { return api(store('search'), { term: n + ' radio', types: 'stations', limit: 12 }).then(function (r) { return r.results && r.results.stations || {}; }); }));
    var found = await Promise.all(asks.map(function (x) { return x.catch(function () { return {}; }); }));
    var out = ['Your Station', 'Live Radio'].concat(names).map(function (n, i) { return section(n, (found[i].data || []).map(station)); }).filter(function (s) { return s.items.length; });
    if (!out.length) throw fail('APPLE_MUSIC_RADIO_UNAVAILABLE');
    return out;
  }
  var kept = Object.create(null);
  async function browse(p) {
    signedIn();
    var name = String(p.section || ''), old = kept[name];
    if (old && Date.now() - old.at < 180000) return old.value;
    var out;
    if (name === 'home') out = await home();
    else if (name === 'new') out = await charts();
    else if (name === 'radio') out = await radio();
    else if (name === 'recentlyAdded') out = [section('', (await pages('/v1/me/library/recently-added', { limit: 25 }, 100)).map(tile))];
    else if (name === 'albums') out = [section('', (await pages('/v1/me/library/albums', { limit: 100 }, 1000)).map(album).sort(byName))];
    else if (name === 'artists') out = [section('', (await pages('/v1/me/library/artists', { limit: 100 }, 500)).map(artist).sort(byName))];
    else throw fail('BAD_REQUEST', 'Unknown Apple Music section');
    kept[name] = { at: Date.now(), value: { sections: out } };
    return kept[name].value;
  }
  function base(kind, id) { return isLibrary(id) ? '/v1/me/library/' + kind + '/' + id : store(kind + '/' + id); }
  async function tracks(kind, id) {
    var library = isLibrary(id);
    return songs(await pages(base(kind, id) + '/tracks', library ? { limit: 100, include: 'catalog' } : { limit: 100 }, 2000));
  }
  async function collection(p) {
    signedIn();
    var kind = String(p.kind || ''), id = String(p.id || '');
    if (!/^[\w.\-]+$/.test(id)) throw fail('BAD_REQUEST', 'Unknown Apple Music item');
    if (kind === 'album' || kind === 'playlist') {
      var both = await Promise.all([api(base(kind + 's', id)), tracks(kind + 's', id)]);
      var info = (both[0].data || [])[0] || {}, head = kind === 'album' ? album(info) : playlist(info);
      return { kind: kind, title: head.title, subtitle: head.subtitle, artwork: head.artwork, songs: both[1] };
    }
    if (kind !== 'artist') throw fail('BAD_REQUEST', 'Unknown Apple Music item');
    if (isLibrary(id)) {
      var mine = await Promise.all([api(base('artists', id)), pages(base('artists', id) + '/albums', { limit: 100 }, 300)]);
      var lists = await Promise.all(mine[1].slice(0, 12).map(function (a) { return tracks('albums', a.id).catch(function () { return []; }); }));
      return { kind: 'artist', title: artist((mine[0].data || [])[0] || {}).title, subtitle: '', artwork: '', albums: mine[1].sort(newest).map(album), songs: [].concat.apply([], lists) };
    }
    var view = function (name, max) { return pages(store('artists/' + id + '/view/' + name), { limit: 100 }, max).catch(function () { return []; }); };
    var all = await Promise.all([api(store('artists/' + id)), pages(store('artists/' + id + '/view/top-songs'), { limit: 20 }, 20).catch(function () { return []; }), view('full-albums', 300), view('singles', 200)]);
    var who = artist((all[0].data || [])[0] || {});
    return { kind: 'artist', title: who.title, subtitle: 'Apple Music', artwork: who.artwork, songs: songs(all[1]), albums: all[2].sort(newest).map(album), singles: all[3].sort(newest).map(album) };
  }
  // Chinese songs often carry English names outside China; lyrics are listed under the Chinese ones.
  async function localizedNames(p) {
    signedIn();
    var id = String(p.id || '');
    if (!/^\d+$/.test(id)) {
      var hits = (await search({ term: (p.title || '') + ' ' + (p.artist || ''), limit: 10 })).songs;
      var hit = hits.find(function (s) { return s.title === p.title && (!(p.duration > 0) || Math.abs(s.duration - p.duration) <= 2); });
      id = hit ? hit.id : '';
    }
    if (!id) return { names: [] };
    var found = await Promise.all(['cn', 'tw', 'hk'].map(function (s) { return api('/v1/catalog/' + s + '/songs/' + id).catch(function () { return {}; }); }));
    return { names: found.map(function (r) { return (r.data || [])[0]; }).filter(Boolean).map(function (x) { return { title: x.attributes.name, artist: x.attributes.artistName, album: x.attributes.albumName || '' }; }) };
  }

  // ---------- Playing ----------
  function stateName() {
    var s = global.MusicKit.PlaybackStates, now = music.playbackState;
    if (now === s.playing) return 'playing';
    if (now === s.paused) return 'paused';
    if (now === s.seeking) return 'seeking';
    if (now === s.loading || now === s.waiting || now === s.stalled) return 'loading';
    return 'stopped';
  }
  // MusicKit can round the position to whole seconds. Its media element knows the exact one, which keeps
  // lyrics in time. Only the position is read.
  function position() {
    var time = isFinite(music.currentPlaybackTime) ? Number(music.currentPlaybackTime) || 0 : 0;
    var exact = Array.prototype.find.call(document.querySelectorAll('audio, video'), function (media) {
      return !media.paused && isFinite(media.currentTime) && Math.abs(media.currentTime - time) <= 1.5;
    });
    return exact ? exact.currentTime : time;
  }
  function publish() {
    if (!music) return;
    var event = { id: current, status: current ? stateName() : 'stopped', time: position(), at: Date.now() };
    var item = music.nowPlayingItem;
    if (current.indexOf('station:') === 0 && item) event.nowPlaying = { title: item.title || '', artist: item.artistName || '', artwork: art(item.artwork || item.attributes && item.attributes.artwork, 400) };
    emit('appleMusic.playback', event);
  }
  function poll(on) { clearInterval(timer); timer = on ? setInterval(publish, 250) : null; }
  function playError(error) {
    var code = String(error && (error.errorCode || error.name || error.message) || '');
    if (/SUBSCRIPTION/i.test(code)) { subscription = false; emit('appleMusic.account', {}); return fail('APPLE_MUSIC_SUBSCRIPTION_REQUIRED', 'Full songs need an Apple Music subscription'); }
    if (/CONTENT|NOT_FOUND|RESTRICTED|UNAVAILABLE/i.test(code)) return fail('APPLE_MUSIC_NOT_PLAYABLE', 'This song is not available');
    return fail('APPLE_MUSIC_PLAYBACK_FAILED', code);
  }
  var turn = 0;
  async function play(p) {
    signedIn();
    var id = String(p.id || ''), mine = ++turn, at = Number(p.startTime) || 0;
    try {
      if (id.indexOf('station:') === 0) await music.setQueue({ station: id.slice(8) });
      else await music.setQueue({ song: id });
      if (mine !== turn) return {};
      await music.play();
      if (mine !== turn) return {};
      if (at > 0.5) await music.seekToTime(at);
    } catch (error) { if (mine !== turn) return {}; throw playError(error); }
    current = id; poll(true); publish();
    return {};
  }
  async function stop() { turn += 1; if (!current) return {}; current = ''; poll(false); try { await music.stop(); } catch (_) {} publish(); return {}; }

  var METHODS = {
    'appleMusic.status': status,
    'appleMusic.showSignIn': showSignIn,
    'appleMusic.hideSignIn': async function () { $('signin').hidden = true; return {}; },
    'appleMusic.signOut': async function () { await start(); await stop(); if (music.isAuthorized) await music.unauthorize(); subscription = null; kept = Object.create(null); return status(); },
    'appleMusic.search': search,
    'appleMusic.librarySongs': async function (p) { signedIn(); return { songs: songs(await pages('/v1/me/library/songs', { limit: 100, offset: Number(p.offset) || 0, include: 'catalog' }, Math.min(500, Number(p.limit) || 200))) }; },
    'appleMusic.libraryPlaylists': async function (p) { signedIn(); return { playlists: (await pages('/v1/me/library/playlists', { limit: 100 }, Math.min(500, Number(p.limit) || 100))).map(playlist) }; },
    'appleMusic.playlistTracks': async function (p) { return { songs: (await collection({ kind: 'playlist', id: p.id })).songs }; },
    'appleMusic.browse': browse,
    'appleMusic.collection': collection,
    'appleMusic.localizedNames': localizedNames,
    'appleMusic.play': play,
    'appleMusic.pause': async function () { if (current) await music.pause(); return {}; },
    'appleMusic.resume': async function () { try { if (current) await music.play(); } catch (error) { throw playError(error); } return {}; },
    'appleMusic.seek': async function (p) { if (current && current.indexOf('station:') !== 0) await music.seekToTime(Math.max(0, Number(p.time) || 0)); publish(); return {}; },
    'appleMusic.stop': stop
  };
  global.addEventListener('message', function (event) {
    var m = event.data;
    if (event.source !== global.parent || event.origin !== parentOrigin || !m || m.dailyMusic !== 1 || !m.id) return;
    var run = Object.prototype.hasOwnProperty.call(METHODS, m.method) ? METHODS[m.method] : null;
    Promise.resolve().then(function () { if (!run) throw fail('UNKNOWN_METHOD'); return run(m.params || {}); }).then(function (data) {
      send({ id: m.id, ok: true, data: data });
    }, function (error) { send({ id: m.id, ok: false, code: error && error.code || 'APPLE_MUSIC_REQUEST_FAILED', message: String(error && error.message || '').slice(0, 200) }); });
  });
  send({ event: 'ready' });
})(window);
