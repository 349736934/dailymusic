'use strict';

// Apple Music inside Daily Music's own home screen. The existing home cards
// (Library, Recent, Browse Albums, Browse Artists) open Apple Music pages that
// take the dashboard's place, with chips for Home, New, Radio and the library.
// Apple Music playlists join "My playlists". Everything plays in Daily Music.
(function installDailyMusicAppleMusicBrowse(global) {
  var Native = global.DailyMusicNative;
  var Apple = global.DailyMusicAppleMusic;
  if (!Native || !Native.available || !Apple) return;

  function t(key, fallback, params) {
    if (typeof global.mineRadioT === 'function') return global.mineRadioT(key, fallback, params);
    return String(fallback || key).replace(/\{(\w+)\}/g, function (_, name) { return params && params[name] != null ? params[name] : ''; });
  }
  function toast(text) { if (typeof global.showToast === 'function') global.showToast(text); }
  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }
  function coverUrl(url) { return url || ''; }
  function fix(value) { return typeof Apple.fixText === 'function' ? Apple.fixText(value) : String(value || ''); }
  function formatDuration(seconds) {
    var total = Math.round(Number(seconds) || 0);
    return Math.floor(total / 60) + ':' + String(total % 60).padStart(2, '0');
  }

  var ICONS = {
    search: '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/>',
    home: '<path d="M4 11l8-6.5 8 6.5"/><path d="M6 9.5V20h12V9.5"/><path d="M10 20v-5h4v5"/>',
    new: '<rect x="4" y="4" width="7" height="7" rx="1.6"/><rect x="13" y="4" width="7" height="7" rx="1.6"/><rect x="4" y="13" width="7" height="7" rx="1.6"/><rect x="13" y="13" width="7" height="7" rx="1.6"/>',
    radio: '<circle cx="12" cy="12" r="1.6"/><path d="M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8"/>',
    recentlyAdded: '<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/>',
    artists: '<path d="M14.5 4.5l5 5-7.5 6-3.5-3.5z"/><path d="M8.8 12.3L4 19l1 1 6.7-4.8"/>',
    albums: '<rect x="5" y="7" width="14" height="13" rx="2"/><path d="M7 4.5h10"/>',
    songs: '<path d="M10 17.5V5l8-1.5v12"/><circle cx="7.5" cy="17.5" r="2.5"/><circle cx="15.5" cy="15.5" r="2.5"/>',
    playlists: '<rect x="4" y="4" width="4" height="4" rx="1"/><rect x="10" y="4" width="4" height="4" rx="1"/><rect x="16" y="4" width="4" height="4" rx="1"/><rect x="4" y="10" width="4" height="4" rx="1"/><rect x="10" y="10" width="4" height="4" rx="1"/><rect x="16" y="10" width="4" height="4" rx="1"/><rect x="4" y="16" width="4" height="4" rx="1"/><rect x="10" y="16" width="4" height="4" rx="1"/><rect x="16" y="16" width="4" height="4" rx="1"/>'
  };
  function icon(name) {
    return '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + (ICONS[name] || '') + '</svg>';
  }

  var NAV = [
    { group: '', items: [
      { id: 'home', key: 'appleMusic.nav.home', label: 'Home' },
      { id: 'new', key: 'appleMusic.nav.new', label: 'New' },
      { id: 'radio', key: 'appleMusic.nav.radio', label: 'Radio' }
    ] },
    { group: 'appleMusic.nav.library', groupLabel: 'Library', items: [
      { id: 'recentlyAdded', key: 'appleMusic.nav.recentlyAdded', label: 'Recently Added' },
      { id: 'artists', key: 'appleMusic.nav.artists', label: 'Artists' },
      { id: 'albums', key: 'appleMusic.nav.albums', label: 'Albums' },
      { id: 'songs', key: 'appleMusic.nav.songs', label: 'Songs' }
    ] },
    { group: 'appleMusic.nav.playlists', groupLabel: 'Playlists', items: [
      { id: 'playlists', key: 'appleMusic.nav.allPlaylists', label: 'All Playlists' }
    ] }
  ];
  // The same browser shows Spotify's library when Spotify is the service in use.
  var NAV_SPOTIFY = [
    { group: '', items: [
      { id: 'home', key: 'spotify.nav.home', label: zh() ? '主页' : 'Home' },
      { id: 'recent', key: 'spotify.nav.recent', label: zh() ? '最近播放' : 'Recently Played' }
    ] },
    { group: '', items: [
      { id: 'artists', key: 'spotify.nav.artists', label: zh() ? '艺人' : 'Artists' },
      { id: 'albums', key: 'spotify.nav.albums', label: zh() ? '专辑' : 'Albums' },
      { id: 'songs', key: 'spotify.nav.songs', label: zh() ? '歌曲' : 'Liked Songs' },
      { id: 'playlists', key: 'spotify.nav.playlists', label: zh() ? '歌单' : 'Playlists' }
    ] }
  ];
  function zh() { return /^zh/i.test(document.documentElement.lang || global.navigator.language || ''); }
  function nav() {
    if (provider() !== 'spotify') return NAV;
    NAV_SPOTIFY[0].items[0].label = zh() ? '主页' : 'Home';
    NAV_SPOTIFY[0].items[1].label = zh() ? '最近播放' : 'Recently Played';
    NAV_SPOTIFY[1].items[0].label = zh() ? '艺人' : 'Artists';
    NAV_SPOTIFY[1].items[1].label = zh() ? '专辑' : 'Albums';
    NAV_SPOTIFY[1].items[2].label = zh() ? '歌曲' : 'Liked Songs';
    NAV_SPOTIFY[1].items[3].label = zh() ? '歌单' : 'Playlists';
    return NAV_SPOTIFY;
  }
  function navLabel(id) {
    var groups = nav();
    for (var g = 0; g < groups.length; g++) for (var i = 0; i < groups[g].items.length; i++) {
      if (groups[g].items[i].id === id) return provider() === 'spotify' ? groups[g].items[i].label : t(groups[g].items[i].key, groups[g].items[i].label);
    }
    return '';
  }

  // ---------- State ----------
  var view = { page: '', stack: [], data: null, loading: false, error: '', serial: 0, songsMore: false };
  var cache = {};
  var cacheTime = {};
  var CACHE_MS = 5 * 60 * 1000;
  var browser = null;

  function appleConnected() {
    var account = Apple.getAccount();
    // iPhone: permission alone isn't "signed in" (it's one tap, with or without a
    // subscription); the Apple Music pages need an active Apple Music subscription.
    if (global.__MINERADIO_IOS_APP__) return account.authorization === 'authorized' && account.canPlayCatalog === true;
    return account.authorization === 'authorized';
  }
  function spotifyConnected() { return !!global.__DM_SPOTIFY_ACCOUNT__; }
  // Which library the browser shows: the service in use when both are signed in.
  function provider() {
    var apple = appleConnected(), spotify = spotifyConnected();
    if (apple && spotify) return global.DailyMusicSource && global.DailyMusicSource.get() === 'apple' ? 'apple' : 'spotify';
    return spotify ? 'spotify' : apple ? 'apple' : '';
  }
  function connected() { return !!provider(); }
  function spotifyPage(page) {
    if (page === 'recentlyAdded') return 'recent';
    if (page === 'new' || page === 'radio') return 'home';
    return page;
  }
  function lang() { return zh() ? 'zh' : 'en'; }

  // ---------- Loading ----------
  function failure(error) {
    if (error && error.code === 'MUSICKIT_NOT_REGISTERED') return t('appleMusic.browse.notRegistered', 'Apple Music 曲库暂时无法使用。');
    if (error && error.code === 'APPLE_MUSIC_RADIO_UNAVAILABLE') return t('appleMusic.browse.radioUnavailable', '电台暂时无法使用。');
    return t('appleMusic.browse.failed', '无法载入这个页面，请稍后再试。');
  }

  async function loadPage(page, more) {
    var serial = ++view.serial;
    var key = provider() + ':' + page;
    // A page seen in the last few minutes opens straight from memory.
    if (!more && cache[key] && Date.now() - (cacheTime[key] || 0) < CACHE_MS) {
      view.data = cache[key]; view.loading = false; view.error = '';
      render();
      return;
    }
    view.loading = true; view.error = '';
    if (!more) view.data = cache[key] || null;
    render();
    try {
      var data;
      if (provider() === 'spotify') {
        var offsetSp = 0;
        if (more && view.data && view.data.sections[0]) offsetSp = page === 'songs' ? view.data.sections[0].songs.length : view.data.sections[0].items.length;
        var got = await Native.call('spotify.browse', { section: page, offset: offsetSp, lang: lang() });
        if (more && view.data && view.data.sections[0] && got && got.sections && got.sections[0]) {
          got.sections[0].songs = (view.data.sections[0].songs || []).concat(got.sections[0].songs || []);
          got.sections[0].items = (view.data.sections[0].items || []).concat(got.sections[0].items || []);
        }
        data = got;
        view.songsMore = !!(got && got.hasMore);
      } else if (page === 'songs') {
        var offset = more && view.data ? view.data.sections[0].songs.length : 0;
        var result = await Native.call('appleMusic.librarySongs', { limit: 200, offset: offset });
        var songs = result && Array.isArray(result.songs) ? result.songs : [];
        var previous = more && view.data ? view.data.sections[0].songs : [];
        data = { sections: [{ title: '', items: [], songs: previous.concat(songs) }] };
        view.songsMore = songs.length === 200;
      } else if (page === 'playlists') {
        var lists = await Native.call('appleMusic.libraryPlaylists', { limit: 500 });
        var items = (lists && lists.playlists || []).map(function (p) {
          return { kind: 'playlist', id: p.id, title: p.title || p.name, subtitle: p.subtitle || p.curator || '', artwork: p.artwork };
        });
        data = { sections: [{ title: '', items: items, songs: [] }] };
      } else {
        data = await Native.call('appleMusic.browse', { section: page });
      }
      if (serial !== view.serial) return;
      view.data = data || { sections: [] };
      cache[key] = view.data;
      cacheTime[key] = Date.now();
    } catch (error) {
      if (serial !== view.serial) return;
      view.error = failure(error);
    }
    view.loading = false;
    render();
  }

  async function openItem(item) {
    if (provider() === 'spotify' && item.kind !== 'album' && item.kind !== 'playlist' && item.kind !== 'artist') return;
    if (item.kind === 'station') {
      Apple.playItems([item], 0);
      return;
    }
    var serial = ++view.serial;
    view.stack.push({ kind: item.kind, id: item.id, title: item.title, subtitle: item.subtitle, artwork: item.artwork, detail: null });
    view.loading = true; view.error = '';
    render();
    scrollTop();
    try {
      var detail = provider() === 'spotify'
        ? await Native.call('spotify.collection', { kind: item.kind, id: item.id, lang: lang() })
        : await Native.call('appleMusic.collection', { kind: item.kind, id: item.id });
      if (serial !== view.serial) return;
      view.stack[view.stack.length - 1].detail = detail;
    } catch (error) {
      if (serial !== view.serial) return;
      view.error = failure(error);
    }
    view.loading = false;
    render();
  }

  // ---------- Navigation ----------
  function open(page) {
    if (!mount()) return;
    if (provider() === 'spotify') page = spotifyPage(page);
    view.page = page;
    view.stack = [];
    document.body.classList.add('am-browser-open');
    loadPage(page, false);
    scrollTop();
  }

  function close() {
    view.page = '';
    view.stack = [];
    view.serial++;
    document.body.classList.remove('am-browser-open');
    if (browser) browser.textContent = '';
  }

  function back() {
    if (view.stack.length) { view.stack.pop(); view.serial++; view.loading = false; view.error = ''; render(); scrollTop(); }
    else close();
  }


  function scrollTop() { var body = browser && browser.querySelector('.amb-scroll'); if (body) body.scrollTop = 0; }

  // ---------- Rendering ----------
  function tile(item) {
    var card = el('button', 'amb-tile amb-' + item.kind);
    card.type = 'button';
    var art = el('span', 'amb-art');
    if (item.artwork) {
      var img = el('img'); img.src = coverUrl(item.artwork); img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; art.appendChild(img);
    } else {
      art.classList.add('amb-art-empty');
      art.appendChild(el('span', '', (fix(item.title).trim().charAt(0) || '♪').toUpperCase()));
    }
    if (item.kind === 'station') {
      var play = el('span', 'amb-tile-play');
      play.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/></svg>';
      art.appendChild(play);
    }
    card.appendChild(art);
    var fallbackTitle = item.kind === 'album' ? t('appleMusic.browse.unknownAlbum', '未知专辑') : item.kind === 'artist' ? t('appleMusic.browse.unknownArtist', '未知艺人') : '';
    card.appendChild(el('span', 'amb-tile-title', fix(item.title) || fallbackTitle));
    if (item.subtitle) card.appendChild(el('span', 'amb-tile-sub', item.subtitle === 'Live' ? t('appleMusic.browse.live', '直播') : item.subtitle === 'Station' ? t('appleMusic.browse.station', '电台') : fix(item.subtitle)));
    card.addEventListener('click', function () { openItem(item); });
    return card;
  }

  // Plays from a song list: Apple Music songs through Apple Music, Spotify songs through
  // Spotify (from the album / playlist itself when one is open, so it carries on after).
  function playSongs(songs, index, shuffled) {
    var song = songs[index];
    if (!song) return;
    if (song.uri && /^spotify:/.test(song.uri)) {
      var top = view.stack[view.stack.length - 1];
      var context = !shuffled && top && top.detail && top.kind !== 'artist' ? (top.detail.contextURI || '') : '';
      var uris = songs.slice(index).map(function (s) { return s.uri; }).filter(Boolean);
      if (global.DailyMusicSource) global.DailyMusicSource.set('spotify');
      Native.call('spotify.playTrack', { uri: song.uri, contextURI: context, uris: uris }).then(function () {
        if (global.DailyMusicDrive && typeof global.DailyMusicDrive.followSpotify === 'function') global.DailyMusicDrive.followSpotify();
      }).catch(function (error) { toast(String(error && error.message || 'Spotify')); });
      return;
    }
    Apple.playItems(songs, index);
  }

  function songList(songs, numbered) {
    var list = el('div', 'amb-songs');
    songs.forEach(function (song, index) {
      var row = el('button', 'amb-song' + (song.playable === false ? ' amb-unplayable' : ''));
      row.type = 'button';
      row.appendChild(el('span', 'amb-song-index', numbered ? String(index + 1) : ''));
      var art = el('span', 'amb-song-art');
      if (song.artwork) { var img = el('img'); img.src = coverUrl(song.artwork); img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; art.appendChild(img); }
      row.appendChild(art);
      var copy = el('span', 'amb-song-copy');
      copy.appendChild(el('strong', '', fix(song.title)));
      copy.appendChild(el('small', '', [fix(song.artist), fix(song.album)].filter(Boolean).join(' · ')));
      row.appendChild(copy);
      row.appendChild(el('span', 'amb-song-time', song.duration ? formatDuration(song.duration) : ''));
      row.addEventListener('click', function () { playSongs(songs, index); });
      list.appendChild(row);
    });
    return list;
  }

  function playButtons(songs) {
    var actions = el('div', 'amb-actions');
    var play = el('button', 'amb-btn amb-btn-primary', t('appleMusic.browse.play', '播放'));
    play.type = 'button';
    play.addEventListener('click', function () { playSongs(songs, 0); });
    var shuffle = el('button', 'amb-btn', t('appleMusic.browse.shuffle', '随机播放'));
    shuffle.type = 'button';
    shuffle.addEventListener('click', function () {
      var copy = songs.slice();
      for (var i = copy.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var tmp = copy[i]; copy[i] = copy[j]; copy[j] = tmp; }
      playSongs(copy, 0, true);
    });
    actions.appendChild(play);
    actions.appendChild(shuffle);
    return actions;
  }

  function sectionNode(section) {
    var node = el('section', 'amb-section');
    if (section.title) node.appendChild(el('h3', 'amb-section-title', section.title));
    if (section.items && section.items.length) {
      // Titled rows (Home, New, Radio) scroll sideways; library pages are grids.
      var grid = el('div', section.title && !section.grid ? 'amb-row' : 'amb-grid');
      section.items.forEach(function (item) { grid.appendChild(tile(item)); });
      node.appendChild(grid);
    }
    if (section.songs && section.songs.length) node.appendChild(songList(section.songs, !!section.title));
    return node;
  }

  function emptyText(page) {
    if (page === 'songs') return t('appleMusic.noSongs', '资料库中还没有歌曲');
    if (page === 'playlists') return t('appleMusic.noPlaylists', '资料库中还没有歌单');
    if (page === 'artists') return t('appleMusic.browse.noArtists', '资料库中还没有艺人');
    if (page === 'albums' || page === 'recentlyAdded') return t('appleMusic.browse.noAlbums', '资料库中还没有专辑');
    return t('appleMusic.browse.nothing', '这里暂时没有内容');
  }

  function render() {
    if (!browser) return;
    var scroll = browser.querySelector('.amb-scroll');
    var keep = scroll ? scroll.scrollTop : 0;
    browser.textContent = '';
    if (!view.page) return;
    var head = el('div', 'amb-head');
    var backButton = el('button', 'amb-back', view.stack.length ? '‹ ' + t('appleMusic.back', '返回') : '‹ ' + t('appleMusic.browse.dashboard', '首页'));
    backButton.type = 'button';
    backButton.addEventListener('click', back);
    head.appendChild(backButton);
    var chips = el('div', 'amb-chips');
    chips.setAttribute('role', 'tablist');
    // Signed in to both: a switch between the two libraries, in front of the tabs.
    // Only one service is signed in at a time now, so there's no switch between them.
    if (false) {
      [['apple', 'Apple Music'], ['spotify', 'Spotify']].forEach(function (entry) {
        var sw = el('button', 'amb-chip amb-source ' + entry[0] + (provider() === entry[0] ? ' active' : ''), entry[1]);
        sw.type = 'button';
        sw.addEventListener('click', function () {
          if (provider() === entry[0]) return;
          if (global.DailyMusicSource) global.DailyMusicSource.set(entry[0]);
          open('home');
        });
        chips.appendChild(sw);
      });
    }
    nav().forEach(function (group) {
      group.items.forEach(function (entry) {
        var chip = el('button', 'amb-chip' + (view.page === entry.id && !view.stack.length ? ' active' : ''), provider() === 'spotify' ? entry.label : t(entry.key, entry.label));
        chip.type = 'button';
        chip.setAttribute('role', 'tab');
        chip.addEventListener('click', function () { open(entry.id); });
        chips.appendChild(chip);
      });
    });
    head.appendChild(chips);
    browser.appendChild(head);
    var body = el('div', 'amb-scroll');
    browser.appendChild(body);

    var top = view.stack[view.stack.length - 1];
    if (top) {
      var hero = el('div', 'amb-hero');
      var art = el('span', 'amb-hero-art' + (top.kind === 'artist' ? ' amb-round' : ''));
      var artwork = (top.detail && top.detail.artwork) || top.artwork;
      if (artwork) { var img = el('img'); img.src = coverUrl(artwork); img.alt = ''; art.appendChild(img); }
      else { art.classList.add('amb-art-empty'); art.appendChild(el('span', '', String(top.title || '?').charAt(0).toUpperCase())); }
      hero.appendChild(art);
      var copy = el('div', 'amb-hero-copy');
      copy.appendChild(el('div', 'amb-kicker', top.kind === 'album' ? t('appleMusic.browse.album', '专辑') : top.kind === 'playlist' ? t('appleMusic.browse.playlist', '歌单') : t('appleMusic.browse.artist', '艺人')));
      copy.appendChild(el('h2', 'amb-hero-title', fix(top.title) || (top.kind === 'album' ? t('appleMusic.browse.unknownAlbum', '未知专辑') : '')));
      var subtitle = (top.detail && top.detail.subtitle) || top.subtitle;
      if (subtitle) copy.appendChild(el('div', 'amb-hero-sub', subtitle));
      var songs = top.detail && top.detail.songs || [];
      if (songs.length) copy.appendChild(playButtons(songs));
      hero.appendChild(copy);
      body.appendChild(hero);
      if (top.detail) {
        var isCatalogArtist = top.kind === 'artist' && !!top.detail.singles;
        // An artist from search: top songs first, then every album and single as a grid.
        if (isCatalogArtist && songs.length) body.appendChild(sectionNode({ title: t('appleMusic.browse.topSongs', '热门歌曲'), songs: songs.slice(0, 10) }));
        if (top.detail.albums && top.detail.albums.length) body.appendChild(sectionNode({ title: t('appleMusic.nav.albums', 'Albums'), items: top.detail.albums, grid: true }));
        if (top.detail.singles && top.detail.singles.length) body.appendChild(sectionNode({ title: t('appleMusic.browse.singles', '单曲与 EP'), items: top.detail.singles, grid: true }));
        if (songs.length && !isCatalogArtist) body.appendChild(sectionNode({ title: top.kind === 'artist' ? t('appleMusic.nav.songs', 'Songs') : '', songs: songs }));
        else if (!view.loading && !view.error) body.appendChild(el('p', 'amb-empty', t('appleMusic.emptyPlaylist', '这个歌单是空的')));
      }
    } else {
      body.appendChild(el('h2', 'amb-title', navLabel(view.page)));
      var sections = view.data && view.data.sections || [];
      sections.forEach(function (section) { body.appendChild(sectionNode(section)); });
      var hasContent = sections.some(function (s) { return (s.items && s.items.length) || (s.songs && s.songs.length); });
      if (!hasContent && !view.loading && !view.error) body.appendChild(el('p', 'amb-empty', emptyText(view.page)));
      if ((view.page === 'songs' || (provider() === 'spotify' && view.page === 'albums')) && view.songsMore && !view.loading) {
        var more = el('button', 'amb-btn amb-more', t('appleMusic.loadMore', '加载更多'));
        more.type = 'button';
        more.addEventListener('click', function () { loadPage(view.page, true); });
        body.appendChild(more);
      }
      var allSongs = view.page === 'songs' && sections[0] ? sections[0].songs : null;
      if (allSongs && allSongs.length) body.insertBefore(playButtons(allSongs), body.children[1] || null);
    }
    if (view.error) body.appendChild(el('p', 'amb-empty amb-error', view.error));
    if (view.loading) body.appendChild(el('div', 'amb-loading', t('appleMusic.loading', '正在加载…')));
    body.scrollTop = keep;
  }

  // ---------- Mounting ----------
  function mount() {
    var home = document.getElementById('empty-home');
    if (!home) return false;
    if (!browser) {
      browser = el('div', 'amb-browser');
      browser.setAttribute('aria-label', 'Music library');
      home.appendChild(browser);
    }
    return true;
  }

  function sync() {
    mount();
    var on = connected();
    document.body.classList.toggle('am-connected', on);
    if (!on && view.page) close();
    relabelHomeCards();
    refreshPlaylists();
  }

  // ---------- The existing home cards open Apple Music pages ----------
  function relabelHomeCards() {
    var on = connected();
    var sp = provider() === 'spotify';
    // The service's wording when signed in; the card's own words back when not.
    function swap(node, text) {
      if (!node) return;
      if (!node.hasAttribute('data-amb-original')) node.setAttribute('data-amb-original', node.textContent);
      var next = on ? text : node.getAttribute('data-amb-original');
      if (node.textContent !== next) node.textContent = next;
    }
    function set(card, titleSel, subSel, title, sub) {
      if (!card) return;
      swap(card.querySelector(titleSel), title);
      swap(card.querySelector(subSel), sub);
    }
    if (sp) {
      set(document.querySelector('.home-card[data-home-tone="library"]'), '.home-card-title', '.home-card-sub',
        zh() ? '音乐库' : 'Library', zh() ? 'Spotify 歌曲、专辑与歌单' : 'Your Spotify songs, albums and playlists');
      set(document.querySelector('.home-card[data-home-tone="playlist"]'), '.home-card-title', '.home-card-sub',
        zh() ? '最近播放' : 'Recently Played', zh() ? '你最近在 Spotify 播放的内容' : 'What you played lately on Spotify');
    } else {
      set(document.querySelector('.home-card[data-home-tone="library"]'), '.home-card-title', '.home-card-sub',
        t('appleMusic.home.libraryTitle', '音乐库'), t('appleMusic.home.librarySub', 'Apple Music 资料库与歌单'));
      set(document.querySelector('.home-card[data-home-tone="playlist"]'), '.home-card-title', '.home-card-sub',
        t('appleMusic.nav.recentlyAdded', '最近添加'), t('appleMusic.home.recentSub', '您最近添加到 Apple Music 的专辑'));
    }
    var discover = document.querySelectorAll('.home-ranking-entry:not(.mineradio-netease-home)');
    set(discover[0], '.home-ranking-entry-title', '.home-ranking-entry-sub',
      t('home.browseAlbums', '浏览专辑'), sp ? (zh() ? '你在 Spotify 收藏的专辑' : 'Albums saved on Spotify') : t('appleMusic.home.albumsSub', '您的 Apple Music 专辑'));
    set(discover[1], '.home-ranking-entry-title', '.home-ranking-entry-sub',
      t('home.browseArtists', '浏览歌手'), sp ? (zh() ? '你在 Spotify 常听的艺人' : 'Artists you play most on Spotify') : t('appleMusic.home.artistsSub', '您的 Apple Music 艺人'));
    if (discover[1]) {
      swap(discover[1].querySelector('.home-insight-kicker'), sp ? (zh() ? '艺人 · SPOTIFY' : 'ARTISTS · SPOTIFY') : t('appleMusic.home.artistsKicker', '艺人 · APPLE MUSIC'));
    }
    var strip = document.querySelector('.home-discovery-strip');
    if (strip && sp) { var oldLinks = strip.querySelector('.amb-strip-links'); if (oldLinks) oldLinks.remove(); }
    if (strip && on && !sp && !strip.querySelector('.amb-strip-links')) {
      var links = el('div', 'amb-strip-links');
      [['home', 'appleMusic.nav.home', 'Home'], ['new', 'appleMusic.nav.new', 'New'], ['radio', 'appleMusic.nav.radio', 'Radio']].forEach(function (entry) {
        var link = el('button', 'amb-strip-link', t(entry[1], entry[2]));
        link.type = 'button';
        link.dataset.ambPage = entry[0];
        link.addEventListener('click', function (event) { event.stopPropagation(); open(entry[0]); });
        links.appendChild(link);
      });
      var copy = strip.querySelector('.home-discovery-copy') || strip;
      copy.appendChild(links);
    }
    if (strip && !on) { var old = strip.querySelector('.amb-strip-links'); if (old) old.remove(); }
    if (strip && on && !sp) strip.querySelectorAll('.amb-strip-link').forEach(function (link) {
      var key = { home: 'appleMusic.nav.home', new: 'appleMusic.nav.new', radio: 'appleMusic.nav.radio' }[link.dataset.ambPage];
      link.textContent = t(key, link.textContent);
    });
  }

  function wrapHome(name, page) {
    var original = global[name];
    if (typeof original !== 'function' || original.__dailyMusicAppleBrowse) return;
    var wrapped = function () {
      if (connected()) { open(page); return; }
      return original.apply(this, arguments);
    };
    wrapped.__dailyMusicAppleBrowse = true;
    global[name] = wrapped;
  }

  (function wrapDashboard() {
    var original = global.renderHomeDashboard;
    if (typeof original !== 'function' || original.__dailyMusicAppleBrowse) return;
    var wrapped = function () {
      var result = original.apply(this, arguments);
      try { relabelHomeCards(); } catch (_) {}
      return result;
    };
    wrapped.__dailyMusicAppleBrowse = true;
    global.renderHomeDashboard = wrapped;
  })();

  // ---------- Apple Music playlists in "My playlists" ----------
  var applePlaylists = null;
  var playlistsLoading = false;

  async function refreshPlaylists() {
    if (!appleConnected()) { applePlaylists = null; appendPlaylists(); return; }
    if (playlistsLoading) return;
    playlistsLoading = true;
    try {
      var result = await Native.call('appleMusic.libraryPlaylists', { limit: 500 });
      applePlaylists = result && Array.isArray(result.playlists) ? result.playlists : [];
    } catch (_) { applePlaylists = applePlaylists || []; }
    playlistsLoading = false;
    appendPlaylists();
  }

  function appendPlaylists() {
    var root = document.getElementById('pl-list');
    if (!root) return;
    var old = root.querySelector('.amb-pl-section');
    if (old) old.remove();
    if (!appleConnected() || !applePlaylists) return;
    var section = el('div', 'amb-pl-section');
    var bar = el('div', 'local-playlist-toolbar amb-pl-toolbar');
    bar.appendChild(el('span', '', t('appleMusic.home.playlistsTitle', 'Apple Music 歌单')));
    section.appendChild(bar);
    if (!applePlaylists.length) section.appendChild(el('div', 'amb-pl-empty', t('appleMusic.noPlaylists', '资料库中还没有歌单')));
    applePlaylists.forEach(function (playlist) {
      var card = el('button', 'pl-card amb-pl-card');
      card.type = 'button';
      var art = el('span', 'amb-pl-art');
      if (playlist.artwork) { var img = el('img'); img.src = coverUrl(playlist.artwork); img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; art.appendChild(img); }
      card.appendChild(art);
      var copy = el('span', 'amb-pl-copy');
      var name = el('span', 'pl-name', playlist.title || playlist.name || '');
      var tag = el('span', 'tag-source apple-music', 'APPLE MUSIC');
      name.appendChild(tag);
      copy.appendChild(name);
      copy.appendChild(el('span', 'pl-sub', playlist.subtitle || playlist.curator || 'Apple Music'));
      card.appendChild(copy);
      card.addEventListener('click', function () {
        if (typeof global.togglePlaylistPanel === 'function') { try { global.togglePlaylistPanel(false); } catch (_) {} }
        if (typeof global.goHome === 'function' && !document.body.classList.contains('empty-home-active')) { try { global.goHome(); } catch (_) {} }
        view.page = 'playlists';
        document.body.classList.add('am-browser-open');
        mount();
        openItem({ kind: 'playlist', id: playlist.id, title: playlist.title || playlist.name, subtitle: playlist.subtitle || playlist.curator, artwork: playlist.artwork });
      });
      section.appendChild(card);
    });
    root.appendChild(section);
  }

  (function wrapPlaylistList() {
    var original = global.renderUserPlaylistsList;
    if (typeof original !== 'function' || original.__dailyMusicAppleBrowse) return;
    var wrapped = function () {
      var result = original.apply(this, arguments);
      try { appendPlaylists(); } catch (_) {}
      return result;
    };
    wrapped.__dailyMusicAppleBrowse = true;
    global.renderUserPlaylistsList = wrapped;
  })();

  if (typeof Apple.subscribe === 'function') Apple.subscribe(sync);
  if (typeof global.addEventListener === 'function') global.addEventListener('dm-source-change', function () {
    sync();
    if (view.page) open(view.page === 'recent' ? 'recentlyAdded' : view.page);
  });
  if (Native && typeof Native.on === 'function') Native.on('spotify.account', function (payload) {
    global.__DM_SPOTIFY_ACCOUNT__ = !!(payload && payload.connected);
    sync();
  });
  if (global.MineRadioI18n && typeof global.MineRadioI18n.subscribe === 'function') {
    global.MineRadioI18n.subscribe(function () { render(); relabelHomeCards(); appendPlaylists(); });
  }
  wrapHome('openHomeDashboardLibrary', 'songs');
  wrapHome('playHomeRecent', 'recentlyAdded');
  wrapHome('openHomeDashboardCharts', 'albums');
  wrapHome('openHomeDashboardRadio', 'artists');
  // The home button returns to the Daily Music dashboard.
  document.addEventListener('click', function (event) {
    if (view.page && event.target.closest && event.target.closest('#home-btn')) close();
  }, true);
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && view.page && document.body.classList.contains('empty-home-active')) back();
  });

  function start() { sync(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();

  // From the top search bar: show an artist's page on the home screen.
  function openArtist(artist) {
    if (!artist || !mount()) return;
    var results = document.getElementById('search-results');
    if (results) results.classList.remove('show');
    var input = document.getElementById('search-input');
    if (input) input.blur();
    if (!document.body.classList.contains('empty-home-active') && typeof global.goHome === 'function') {
      try { global.goHome(); } catch (_) {}
    }
    view.page = 'artists';
    view.stack = [];
    document.body.classList.add('am-browser-open');
    openItem({ kind: 'artist', id: artist.id, title: artist.title, subtitle: 'Apple Music', artwork: artist.artwork });
  }

  global.DailyMusicAppleMusicBrowse = Object.freeze({ refresh: sync, open: open, close: close, openArtist: openArtist, getView: function () { return { page: view.page, depth: view.stack.length, loading: view.loading, error: view.error }; } });
})(typeof window !== 'undefined' ? window : globalThis);
