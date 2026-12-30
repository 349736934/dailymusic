'use strict';

(function initializeMineRadioProviderRoutes(global) {
  var OPAQUE_ID = /^[A-Za-z0-9._~-]{1,128}$/;
  var NETWORK_DISABLED = Object.freeze({ qq: true, qishui: true });

  function routeError(code, message) {
    var error = new Error(message);
    error.code = code;
    return error;
  }

  function cleanObject(value) {
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  }

  function opaqueId(providerId, value) {
    var prefix = String(providerId || '') + ':';
    var id = String(value == null ? '' : value);
    if (id.indexOf(prefix) === 0) id = id.slice(prefix.length);
    if (!OPAQUE_ID.test(id)) throw routeError('INVALID_PARAMETERS', 'Invalid provider identifier');
    return id;
  }

  function pagination(params, defaults) {
    var limit = params.limit == null ? defaults : Number(params.limit);
    var offset = params.offset == null ? 0 : Number(params.offset);
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100 || !Number.isSafeInteger(offset) || offset < 0 || offset > 10000) {
      throw routeError('INVALID_PARAMETERS', 'Invalid pagination');
    }
    return { limit: limit, offset: offset };
  }

  function queryString(values) {
    var query = new URLSearchParams();
    Object.keys(values).forEach(function (key) { query.set(key, String(values[key])); });
    return '?' + query.toString();
  }

  function describeNetease(operation, rawParams) {
    var params = cleanObject(rawParams);
    if (operation === 'getCapabilities') return { method: 'GET', path: '/api/netease/capabilities' };
    if (operation === 'getSession') return { method: 'GET', path: '/api/netease/session' };
    if (operation === 'startAuth') {
      var locale = params.locale === 'zh-CN' ? 'zh-CN' : params.locale === 'en-US' ? 'en-US' : null;
      var installationToken = String(params.installationToken || '');
      if (!locale) throw routeError('INVALID_PARAMETERS', 'Invalid locale');
      if (installationToken && !/^[A-Za-z0-9_-]{43}$/.test(installationToken)) {
        throw routeError('INVALID_PARAMETERS', 'Invalid installation identity');
      }
      return {
        method: 'POST',
        path: '/api/netease/auth/start',
        body: Object.assign({ locale: locale }, installationToken ? { installationToken: installationToken } : {})
      };
    }
    if (operation === 'checkAuth') return { method: 'GET', path: '/api/netease/auth/status' };
    if (operation === 'inspectOfficialContract') return { method: 'GET', path: '/api/netease/contract' };
    if (operation === 'getProfile') return { method: 'GET', path: '/api/netease/profile' };
    if (operation === 'getPlaylists' || operation === 'getLikedSongs') {
      var page = pagination(params, 50);
      var path = operation === 'getPlaylists' ? '/api/netease/playlists' : '/api/netease/liked';
      return { method: 'GET', path: path + queryString(page) };
    }
    if (operation === 'getPlaylist') return { method: 'GET', path: '/api/netease/playlists/' + encodeURIComponent(opaqueId('netease', params.playlistId)) };
    if (operation === 'search') {
      var query = String(params.query == null ? '' : params.query).trim();
      var type = params.type == null ? 'song' : String(params.type);
      var searchPage = pagination(params, 20);
      if (!query || query.length > 200 || ['song', 'playlist', 'album', 'artist'].indexOf(type) < 0 || searchPage.limit > 50) {
        throw routeError('INVALID_PARAMETERS', 'Invalid search');
      }
      return { method: 'GET', path: '/api/netease/search' + queryString({ q: query, type: type, limit: searchPage.limit, offset: searchPage.offset }) };
    }
    if (operation === 'getTrack' || operation === 'getLyrics' || operation === 'getPlayback') {
      var suffix = operation === 'getLyrics' ? '/lyrics' : operation === 'getPlayback' ? '/playback' : '';
      return { method: 'GET', path: '/api/netease/tracks/' + encodeURIComponent(opaqueId('netease', params.trackId)) + suffix };
    }
    if (operation === 'logout') return { method: 'POST', path: '/api/netease/logout', body: {} };
    throw routeError('UNKNOWN_OPERATION', 'Unknown NetEase operation');
  }

  function describeSpotify(operation, rawParams) {
    var params = cleanObject(rawParams);
    if (operation === 'getCapabilities') return { method: 'GET', path: '/api/spotify/capabilities' };
    if (operation === 'getSession') return { method: 'GET', path: '/api/spotify/session' };
    if (operation === 'startOAuth') return { method: 'POST', path: '/api/spotify/auth/start', body: {} };
    if (operation === 'completeOAuth') {
      var callbackUrl = String(params.callbackUrl == null ? '' : params.callbackUrl);
      if (!callbackUrl || callbackUrl.length > 4096 || /[\u0000-\u001f\u007f]/.test(callbackUrl)) {
        throw routeError('INVALID_PARAMETERS', 'Invalid Spotify callback');
      }
      return { method: 'POST', path: '/api/spotify/auth/complete', body: { callbackUrl: callbackUrl } };
    }
    if (operation === 'getProfile') return { method: 'GET', path: '/api/spotify/profile' };
    if (operation === 'getPlaylists' || operation === 'getSavedTracks') {
      var page = pagination(params, 20);
      if (page.limit > 50) throw routeError('INVALID_PARAMETERS', 'Invalid Spotify pagination');
      var pagePath = operation === 'getPlaylists' ? '/api/spotify/playlists' : '/api/spotify/saved-tracks';
      return { method: 'GET', path: pagePath + queryString(page) };
    }
    if (operation === 'getPlaylist') {
      var detailPage = pagination(params, 20);
      if (detailPage.limit > 50) throw routeError('INVALID_PARAMETERS', 'Invalid Spotify pagination');
      return {
        method: 'GET',
        path: '/api/spotify/playlists/' + encodeURIComponent(opaqueId('spotify', params.playlistId)) + queryString(detailPage)
      };
    }
    if (operation === 'search') {
      var query = String(params.query == null ? '' : params.query).trim();
      var type = params.type == null ? 'song' : String(params.type);
      var searchPage = pagination(params, 5);
      if (!query || query.length > 200 || ['song', 'track', 'playlist', 'album', 'artist'].indexOf(type) < 0 || searchPage.limit > 10) {
        throw routeError('INVALID_PARAMETERS', 'Invalid Spotify search');
      }
      return { method: 'GET', path: '/api/spotify/search' + queryString({ q: query, type: type, limit: searchPage.limit, offset: searchPage.offset }) };
    }
    if (operation === 'logout') return { method: 'POST', path: '/api/spotify/logout', body: {} };
    throw routeError('UNKNOWN_OPERATION', 'Unknown Spotify operation');
  }

  function describe(providerId, operation, params) {
    var provider = String(providerId || '').trim().toLowerCase();
    if (NETWORK_DISABLED[provider]) throw routeError('PROVIDER_NETWORK_DISABLED', 'This provider has no approved network integration');
    if (provider === 'netease') return describeNetease(String(operation || ''), params);
    if (provider === 'spotify') return describeSpotify(String(operation || ''), params);
    throw routeError('UNKNOWN_PROVIDER', 'Unknown music provider');
  }

  function officialAuthorizationUrl(providerId, operation, value) {
    if (providerId === 'spotify' && operation === 'startOAuth') {
      var expectedRedirect = String(arguments[3] || '');
      try {
        var spotifyUrl = new URL(String(value || ''));
        var keys = Array.from(spotifyUrl.searchParams.keys());
        var required = ['response_type', 'client_id', 'redirect_uri', 'scope', 'state', 'code_challenge_method', 'code_challenge'];
        if (spotifyUrl.protocol !== 'https:' || spotifyUrl.hostname !== 'accounts.spotify.com' || spotifyUrl.port
            || spotifyUrl.username || spotifyUrl.password || spotifyUrl.pathname !== '/authorize' || spotifyUrl.hash
            || spotifyUrl.href.length > 4096 || keys.length !== required.length
            || new Set(keys).size !== keys.length || required.some(function (key) { return keys.indexOf(key) < 0; })) return '';
        if (spotifyUrl.searchParams.get('response_type') !== 'code'
            || spotifyUrl.searchParams.get('redirect_uri') !== expectedRedirect
            || spotifyUrl.searchParams.get('code_challenge_method') !== 'S256'
            || !/^[A-Za-z0-9_-]{16,128}$/.test(String(spotifyUrl.searchParams.get('client_id') || ''))
            || !/^[A-Za-z0-9_-]{32,256}$/.test(String(spotifyUrl.searchParams.get('state') || ''))
            || !/^[A-Za-z0-9_-]{43,128}$/.test(String(spotifyUrl.searchParams.get('code_challenge') || ''))
            || spotifyUrl.searchParams.get('scope') !== 'user-read-private user-library-read playlist-read-private playlist-read-collaborative') return '';
        return spotifyUrl.href;
      } catch (_) { return ''; }
    }
    if (providerId !== 'netease' || operation !== 'startAuth') return '';
    try {
      var url = new URL(String(value || ''));
      var hostname = String(url.hostname || '').toLowerCase();
      if (url.protocol !== 'https:' || hostname !== '163cn.tv' || url.username || url.password || url.port) return '';
      if (url.href.length > 4096 || /%(?:00|0a|0d)/i.test(url.href) || /[\u0000-\u001f\u007f]/.test(url.href)) return '';
      return url.href;
    } catch (_) {
      return '';
    }
  }

  function officialCallbackUrl(providerId, value, expectedRedirect, expectedState) {
    if (providerId !== 'spotify') return '';
    try {
      var callback = new URL(String(value || ''));
      var expected = new URL(String(expectedRedirect || ''));
      if (callback.origin !== expected.origin || callback.pathname !== expected.pathname || callback.hash || expected.search
          || callback.href.length > 4096) return '';
      var keys = Array.from(callback.searchParams.keys());
      var allowed = callback.searchParams.has('error') ? ['error', 'state'] : ['code', 'state'];
      if (keys.length !== 2 || new Set(keys).size !== 2 || keys.some(function (key) { return allowed.indexOf(key) < 0; })) return '';
      var callbackState = String(callback.searchParams.get('state') || '');
      if (!callbackState || callbackState !== String(expectedState || '')) return '';
      if (allowed[0] === 'code' && !callback.searchParams.get('code')) return '';
      if (allowed[0] === 'error' && !callback.searchParams.get('error')) return '';
      return callback.href;
    } catch (_) { return ''; }
  }

  global.MineRadioProviderRoutes = Object.freeze({
    describe: describe,
    officialAuthorizationUrl: officialAuthorizationUrl,
    officialCallbackUrl: officialCallbackUrl,
    networkDisabledProviderIds: Object.freeze(Object.keys(NETWORK_DISABLED))
  });
})(globalThis);
