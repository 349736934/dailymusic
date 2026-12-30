'use strict';

(function activateMineRadioLocalOnlyMode() {
  var browserLocal = window.MineradioLocal;
  if (!browserLocal) throw new Error('MineRadio local browser platform did not initialize');
  var providerRegistry = window.MineRadioMusicProviders;
  var activeProvider = providerRegistry && providerRegistry.getActive();
  if (!activeProvider || activeProvider.id !== 'local') throw new Error('MineRadio LocalMusicProvider did not initialize');
  var providerReady = providerRegistry.ready();

  function localErrorMessage(code) {
    if (code === 'LOCAL_TRACK_MISSING') return mineRadioT('errors.localTrackMissing', '本地歌曲不存在');
    return mineRadioT('errors.networkBlocked', 'MineRadio 本地版会阻止所有外部网络请求');
  }

  function localTrackId(song) {
    return String(song && (song.localFileId || song.localKey || song.id) || '').replace(/^local:/, '');
  }

  function localPlaylistId(value) {
    return String(value || '').replace(/^local:/, '');
  }

  function localTracks() {
    return Array.isArray(persistentLocalLibraryTracks) ? persistentLocalLibraryTracks : [];
  }

  function playableLocalTracks() {
    return localTracks().filter(function (track) { return track && track.localUrl && !track.localMissing; });
  }

  // In-app confirmation (resolves true only when the person presses the Delete button).
  function confirmLibraryTrackDelete(song) {
    return new Promise(function (resolve) {
      var previous = document.getElementById('library-delete-confirm');
      if (previous) previous.remove();
      var previousFocus = document.activeElement;
      var mask = document.createElement('div');
      mask.id = 'library-delete-confirm';
      mask.className = 'modal-mask show';
      mask.setAttribute('role', 'alertdialog');
      mask.setAttribute('aria-modal', 'true');
      mask.setAttribute('aria-labelledby', 'library-delete-confirm-title');
      mask.setAttribute('aria-describedby', 'library-delete-confirm-desc');
      var box = document.createElement('div');
      box.className = 'modal library-delete-confirm-modal';
      var title = document.createElement('h2');
      title.id = 'library-delete-confirm-title';
      title.textContent = mineRadioT('dialogs.deleteLibraryTrackTitle', '删除这首歌曲？');
      var name = document.createElement('div');
      name.className = 'library-delete-confirm-name';
      name.textContent = String(song && song.name || '');
      var desc = document.createElement('div');
      desc.id = 'library-delete-confirm-desc';
      desc.className = 'desc';
      desc.textContent = mineRadioT('dialogs.deleteLibraryTrack', '确定从本地音乐库删除这首歌曲吗？电脑上的音频文件不会被删除。');
      var row = document.createElement('div');
      row.className = 'btn-row';
      var cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.className = 'modal-btn';
      cancel.textContent = mineRadioT('dialogs.cancel', '取消');
      var confirmBtn = document.createElement('button');
      confirmBtn.type = 'button';
      confirmBtn.className = 'modal-btn primary library-delete-confirm-btn';
      confirmBtn.textContent = mineRadioT('dialogs.deleteConfirm', '删除');
      row.appendChild(cancel);
      row.appendChild(confirmBtn);
      box.appendChild(title);
      if (name.textContent) box.appendChild(name);
      box.appendChild(desc);
      box.appendChild(row);
      mask.appendChild(box);
      var settled = false;
      function finish(result) {
        if (settled) return;
        settled = true;
        document.removeEventListener('keydown', onKey, true);
        mask.remove();
        try { if (previousFocus && previousFocus.focus) previousFocus.focus(); } catch (_) {}
        resolve(result);
      }
      function onKey(event) {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          finish(false);
        }
      }
      cancel.addEventListener('click', function (event) { event.stopPropagation(); finish(false); });
      confirmBtn.addEventListener('click', function (event) { event.stopPropagation(); finish(true); });
      mask.addEventListener('click', function (event) { if (event.target === mask) finish(false); });
      document.addEventListener('keydown', onKey, true);
      document.body.appendChild(mask);
      cancel.focus();
    });
  }

  window.deleteMineRadioLibraryTrack = async function (songOrId) {
    var id = typeof songOrId === 'object' ? localTrackId(songOrId) : localPlaylistId(songOrId);
    if (!id) return false;
    var songForDialog = typeof songOrId === 'object' ? songOrId : localTracks().find(function (track) { return localTrackId(track) === id; });
    if (!(await confirmLibraryTrackDelete(songForDialog))) return false;
    var currentKey = currentIdx >= 0 && playQueue[currentIdx] ? localTrackId(playQueue[currentIdx]) : '';
    var deletingCurrent = currentKey === id;
    try {
      var result = await browserLocal.deleteTrack(id);
      if (!result || result.ok !== true) throw new Error(result && result.error || 'LOCAL_TRACK_DELETE_FAILED');
      persistentLocalLibraryTracks = localTracks().filter(function (track) { return localTrackId(track) !== id; });
      var retainedQueue = [];
      var retainedCurrentIndex = -1;
      playQueue.forEach(function (track) {
        if (localTrackId(track) === id) return;
        if (localTrackId(track) === currentKey) retainedCurrentIndex = retainedQueue.length;
        retainedQueue.push(track);
      });
      playQueue = retainedQueue;
      if (deletingCurrent) {
        if (audio) {
          cancelPendingPause(); // also ends a start that is still under way
          try { audio.pause(); } catch (_) {}
          try { audio.removeAttribute('src'); audio.load(); } catch (_) {}
        }
        playing = false;
        currentIdx = -1;
        currentLocalSong = null;
        pendingPlaybackResumeAt = 0;
        restoredLastPlaybackSnapshot = null;
        try { localStorage.removeItem(LAST_PLAYBACK_STORE_KEY); } catch (_) {}
        if (typeof clearLocalCaptionProgressSubscription === 'function') clearLocalCaptionProgressSubscription();
        if (typeof resetLyricsForTrackSwitch === 'function') resetLyricsForTrackSwitch();
        applyRestoredPlaybackProgressUi({ currentTime: 0, duration: 0, current: null });
      } else {
        currentIdx = retainedCurrentIndex;
      }
      if (playlistPanelDetailState && Array.isArray(playlistPanelDetailState.tracks)) {
        playlistPanelDetailState.tracks = playlistPanelDetailState.tracks.filter(function (track) { return localTrackId(track) !== id; });
        playlistPanelDetailState.total = playlistPanelDetailState.tracks.length;
      }
      await refreshUserPlaylists();
      refreshLocalBodyState();
      if (typeof renderHomeDashboard === 'function') renderHomeDashboard();
      safeRenderQueuePanel('local-library-delete');
      safeShelfRebuild('local-library-delete', true);
      updateEmptyHomeVisibility({ forceLoad: false });
      showToast(mineRadioT('toasts.libraryTrackDeleted', '已从本地音乐库删除；电脑上的文件未被删除'));
      return true;
    } catch (error) {
      console.warn('[LocalLibraryDelete]', error);
      showToast(mineRadioT('toasts.libraryTrackDeleteFailed', '无法从本地音乐库删除歌曲'));
      return false;
    }
  };

  // ---- Song info editor (click the cover in the album / song detail window) ----
  var TRACK_INFO_FIELDS = [
    { key: 'name', label: 'trackDetail.currentTrack', fallback: '当前歌曲', max: 500 },
    { key: 'album', label: 'trackDetail.album', fallback: '专辑', max: 500 },
    { key: 'artist', label: 'trackDetail.artist', fallback: '歌手', max: 500 },
    { key: 'sourceLabel', label: 'trackDetail.source', fallback: '来源', max: 80 }
  ];

  function isEditableLocalSong(song) {
    return !!(song && (song.type === 'local' || song.provider === 'local') && localTrackId(song));
  }

  // Resolves with the edited values, or null when cancelled.
  function promptTrackInfo(song) {
    return new Promise(function (resolve) {
      var previous = document.getElementById('track-info-editor');
      if (previous) previous.remove();
      var previousFocus = document.activeElement;
      var mask = document.createElement('div');
      mask.id = 'track-info-editor';
      mask.className = 'modal-mask show';
      mask.setAttribute('role', 'dialog');
      mask.setAttribute('aria-modal', 'true');
      mask.setAttribute('aria-labelledby', 'track-info-editor-title');
      var form = document.createElement('form');
      form.className = 'modal track-info-editor-modal';
      form.noValidate = true;
      var title = document.createElement('h2');
      title.id = 'track-info-editor-title';
      title.textContent = mineRadioT('trackDetail.editInfo', '编辑歌曲信息');
      form.appendChild(title);
      var inputs = {};
      TRACK_INFO_FIELDS.forEach(function (field) {
        var label = document.createElement('label');
        label.className = 'track-info-editor-field';
        var caption = document.createElement('span');
        caption.textContent = mineRadioT(field.label, field.fallback);
        var input = document.createElement('input');
        input.type = 'text';
        input.name = field.key;
        input.maxLength = field.max;
        input.autocomplete = 'off';
        input.spellcheck = false;
        input.value = String(song && song[field.key] || '');
        if (field.key === 'sourceLabel') input.placeholder = mineRadioT('trackDetail.editSourcePlaceholder', '本地上传');
        label.appendChild(caption);
        label.appendChild(input);
        form.appendChild(label);
        inputs[field.key] = input;
      });
      var error = document.createElement('div');
      error.className = 'track-info-editor-error';
      error.setAttribute('role', 'alert');
      form.appendChild(error);
      var row = document.createElement('div');
      row.className = 'btn-row';
      var cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.className = 'modal-btn';
      cancel.textContent = mineRadioT('dialogs.cancel', '取消');
      var save = document.createElement('button');
      save.type = 'submit';
      save.className = 'modal-btn primary track-info-editor-save';
      save.textContent = mineRadioT('dialogs.save', '保存');
      row.appendChild(cancel);
      row.appendChild(save);
      form.appendChild(row);
      mask.appendChild(form);
      var settled = false;
      function finish(result) {
        if (settled) return;
        settled = true;
        document.removeEventListener('keydown', onKey, true);
        mask.remove();
        try { if (previousFocus && previousFocus.focus) previousFocus.focus(); } catch (_) {}
        resolve(result);
      }
      function onKey(event) {
        // Keep typing inside the editor away from the player's keyboard shortcuts.
        event.stopPropagation();
        if (event.key === 'Escape') {
          event.preventDefault();
          finish(null);
        }
      }
      form.addEventListener('submit', function (event) {
        event.preventDefault();
        event.stopPropagation();
        var values = {};
        TRACK_INFO_FIELDS.forEach(function (field) { values[field.key] = inputs[field.key].value.trim(); });
        if (!values.name) {
          error.textContent = mineRadioT('trackDetail.nameRequired', '歌曲名不能为空');
          inputs.name.focus();
          return;
        }
        finish(values);
      });
      cancel.addEventListener('click', function (event) { event.stopPropagation(); finish(null); });
      mask.addEventListener('click', function (event) { if (event.target === mask) finish(null); });
      document.addEventListener('keydown', onKey, true);
      document.body.appendChild(mask);
      inputs.name.focus();
      inputs.name.select();
    });
  }

  function applyTrackInfoToLoadedCopies(id, updated) {
    var patch = { name: updated.name, title: updated.name, artist: updated.artist, album: updated.album, sourceLabel: updated.sourceLabel || '' };
    var seen = new Set();
    function patchTrack(track) {
      if (!track || seen.has(track) || localTrackId(track) !== id) return;
      seen.add(track);
      Object.assign(track, patch);
    }
    localTracks().forEach(patchTrack);
    if (Array.isArray(playQueue)) playQueue.forEach(patchTrack);
    if (playlistPanelDetailState && Array.isArray(playlistPanelDetailState.tracks)) playlistPanelDetailState.tracks.forEach(patchTrack);
    patchTrack(currentLocalSong);
    var current = currentIdx >= 0 ? playQueue[currentIdx] : currentLocalSong;
    if (current && localTrackId(current) === id) {
      if (typeof updateControlTrackInfo === 'function') updateControlTrackInfo(current);
      try {
        if (navigator.mediaSession && navigator.mediaSession.metadata) {
          navigator.mediaSession.metadata.title = patch.name;
          navigator.mediaSession.metadata.artist = patch.artist;
          navigator.mediaSession.metadata.album = patch.album;
        }
      } catch (_) {}
    }
  }

  async function editLocalTrackInfo(song, detailType) {
    if (!isEditableLocalSong(song)) {
      showToast(mineRadioT('trackDetail.editLocalOnly', '只有本地音乐库中的歌曲可以编辑信息'));
      return false;
    }
    var id = localTrackId(song);
    var values = await promptTrackInfo(song);
    if (!values) return false;
    try {
      var updated = await browserLocal.updateTrackMetadata(id, values);
      applyTrackInfoToLoadedCopies(id, updated);
      safeRenderQueuePanel('local-track-info-edit');
      safeShelfRebuild('local-track-info-edit', true);
      if (typeof renderHomeDashboard === 'function') renderHomeDashboard();
      var refreshed = localTracks().find(function (track) { return localTrackId(track) === id; }) || Object.assign({}, song, updated);
      if (typeof openTrackDetailModal === 'function') openTrackDetailModal(detailType || 'album', refreshed);
      showToast(mineRadioT('toasts.trackInfoSaved', '歌曲信息已保存'));
      return true;
    } catch (error) {
      console.warn('[LocalTrackInfoEdit]', error);
      showToast(mineRadioT('toasts.trackInfoSaveFailed', '无法保存歌曲信息'));
      return false;
    }
  }
  window.editMineRadioLocalTrackInfo = editLocalTrackInfo;

  function detailCoverTarget(event) {
    var target = event.target && event.target.closest ? event.target.closest('#track-detail-body .detail-hero .detail-cover') : null;
    if (!target || target.classList.contains('detail-artist-avatar')) return null;
    return target;
  }

  function currentDetailType() {
    if (document.getElementById('album-song-list')) return 'album';
    if (document.getElementById('artist-hot-songs')) return 'artist';
    return 'track';
  }

  document.addEventListener('click', function (event) {
    var cover = detailCoverTarget(event);
    if (!cover) return;
    event.preventDefault();
    event.stopPropagation();
    var song = typeof detailCommentSong !== 'undefined' && detailCommentSong ? detailCommentSong : (typeof currentCoverSong === 'function' ? currentCoverSong() : null);
    editLocalTrackInfo(song, currentDetailType());
  }, true);

  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    var cover = detailCoverTarget(event);
    if (!cover) return;
    event.preventDefault();
    cover.click();
  }, true);

  // Make the cover discoverable as a button when the pointer or keyboard reaches it.
  document.addEventListener('pointerover', function (event) {
    var cover = detailCoverTarget(event);
    if (!cover || cover.dataset.trackInfoEditable === '1') return;
    cover.dataset.trackInfoEditable = '1';
    cover.title = mineRadioT('trackDetail.editCoverHint', '点击封面编辑歌曲信息');
  }, true);

  function refreshLocalBodyState() {
    document.body.classList.toggle('local-library-empty', !localTracks().length);
    var count = document.getElementById('mineradio-local-count');
    if (count) count.textContent = mineRadioT('library.trackCount', '{count} 首本地歌曲', { count: localTracks().length });
    var missing = localTracks().filter(function (track) { return track.localMissing; }).length;
    var notice = document.getElementById('mineradio-local-reconnect');
    if (notice) notice.hidden = !missing;
  }

  function legacyProviderLoginStatus(providerId, previous, suppliedState) {
    var state = suppliedState || providerRegistry.getProviderState(providerId) || {};
    var account = state.account && typeof state.account === 'object' ? state.account : {};
    var status = String(state.status || '');
    var unavailable = status === 'unconfigured' || status === 'unavailable' || status === 'coming_soon' || status === 'blocked_by_provider';
    return Object.assign({}, previous || {}, {
      provider: providerId,
      loggedIn: state.authenticated === true,
      configured: !unavailable,
      nickname: account.displayName || previous && previous.nickname || '',
      userId: account.id || '',
      avatar: account.avatarUrl || '',
      stale: status === 'offline',
      providerStatus: status,
      providerErrorCode: String(state.errorCode || '')
    });
  }

  function storeLegacyProviderLoginStatus(providerId, status) {
    if (providerId === 'netease') loginStatus = status;
    else if (providerId === 'qq') qqLoginStatus = status;
    else if (providerId === 'kugou') kugouLoginStatus = status;
    else if (providerId === 'qishui') qishuiLoginStatus = status;
    else if (providerId === 'spotify') spotifyLoginStatus = status;
    return status;
  }

  function syncLegacyProviderLoginStatus(providerId, previous, suppliedState) {
    var status = storeLegacyProviderLoginStatus(providerId, legacyProviderLoginStatus(providerId, previous, suppliedState));
    if (providerId === 'netease') {
      loginStatusChecked = status.providerStatus !== 'initializing';
      loginStatusCheckFailed = status.providerStatus === 'offline' || status.providerStatus === 'failed';
    }
    if (status.loggedIn && typeof activeAccountProvider !== 'undefined') activeAccountProvider = providerId;
    if (typeof renderUserBtn === 'function') renderUserBtn();
    return status;
  }

  function refreshLegacyProviderLoginStatus(providerId, previous) {
    var provider = providerRegistry.get(providerId);
    var ready = provider && typeof providerRegistry.initializeProvider === 'function'
      ? providerRegistry.initializeProvider(providerId, { timeoutMs: 10000 })
      : providerReady;
    return Promise.resolve(ready).catch(function () { return null; }).then(function () {
      return syncLegacyProviderLoginStatus(providerId, previous);
    });
  }

  refreshLoginStatus = function () { return refreshLegacyProviderLoginStatus('netease', loginStatus); };
  refreshQQLoginStatus = function () { return refreshLegacyProviderLoginStatus('qq', qqLoginStatus); };
  refreshKugouLoginStatus = function () { return refreshLegacyProviderLoginStatus('kugou', kugouLoginStatus); };
  refreshQishuiLoginStatus = function () { return refreshLegacyProviderLoginStatus('qishui', qishuiLoginStatus); };
  refreshSpotifyLoginStatus = function () { return refreshLegacyProviderLoginStatus('spotify', spotifyLoginStatus); };
  startQQLoginStatusAutoRefresh = function () {};
  startKugouLoginStatusAutoRefresh = function () {};
  startQishuiLoginStatusAutoRefresh = function () {};
  startSpotifyLoginStatusAutoRefresh = function () {};
  initUpdatePreview = function () {};
  onUserBtnClick = function () { openHomeDashboardLibrary(); };

  providerRegistry.subscribe(function (event) {
    var providerId = event.providerId;
    if (['netease', 'qq', 'kugou', 'qishui', 'spotify'].indexOf(providerId) < 0) return;
      var previous = providerId === 'netease' ? loginStatus
        : providerId === 'qq' ? qqLoginStatus
          : providerId === 'kugou' ? kugouLoginStatus
            : providerId === 'qishui' ? qishuiLoginStatus : spotifyLoginStatus;
      syncLegacyProviderLoginStatus(providerId, previous, event.state);
  });

  var inputFallback = triggerUploadInput;
  var pickerOpenedAt = 0;
  triggerUploadInput = async function (kind) {
    // One click can arrive twice (a Home card has two handlers). Opening the picker again
    // makes WebKit drop the files chosen in the first one, so ignore the repeat.
    if (Date.now() - pickerOpenedAt < 800) return;
    pickerOpenedAt = Date.now();
    if (kind === 'cover') return inputFallback(kind);
    try {
      keepUploadImportActive(kind === 'folder' ? 120000 : 45000);
      var files = await browserLocal.chooseLocalMusic(kind);
      if (files === null) return inputFallback(kind);
      if (!files.length) {
        finishUploadFilePicker(true);
        showToast(mineRadioT('import.noSupported', '没有找到支持的音频文件'));
        return;
      }
      await handleFiles(files, { mode: kind });
      await refreshLocalLibrarySnapshot(false);
    } catch (error) {
      finishUploadFilePicker(true);
      if (error && error.name === 'AbortError') return;
      console.warn('[LocalPicker]', error);
      showToast(mineRadioT('toasts.importFailed', '无法导入所选音乐'));
    }
  };

  // Every way of adding music (picker, folder, drag and drop) comes through here, with any lyrics files.
  var handleMusicFiles = handleFiles;
  handleFiles = async function (files, opts) {
    var list = Array.from(files || []);
    var lyricFiles = list.filter(function (file) { return file && /\.lrc$/i.test(file.name || ''); });
    if (!lyricFiles.length) return handleMusicFiles(files, opts);
    browserLocal.registerLyricFiles(lyricFiles);
    var rest = list.filter(function (file) { return lyricFiles.indexOf(file) < 0; });
    if (rest.length) return handleMusicFiles(rest, opts);
    finishUploadFilePicker(true);
    var attached = await browserLocal.attachWaitingLyrics();
    if (!attached.length) {
      showToast(mineRadioT('import.lyricsNoSong', '没有找到与歌词文件同名的歌曲'));
      return;
    }
    attached.forEach(function (item) {
      playQueue.forEach(function (song) {
        if (song && String(song.localFileId || '').replace(/^local:/, '') === item.localFileId) { song.lyric = item.lyric; song.lyricSource = item.lyricSource; }
      });
    });
    var current = playQueue[currentIdx];
    if (current && attached.some(function (item) { return String(current.localFileId || '').replace(/^local:/, '') === item.localFileId; })) applyLocalTrackLyricOnDemand(current, trackSwitchToken);
    showToast(mineRadioT('import.lyricsAdded', '已添加歌词'));
  };

  async function refreshLocalLibrarySnapshot(requestPermission) {
    var result = requestPermission
      ? await browserLocal.listTracks(true)
      : await activeProvider.getLibrary();
    persistentLocalLibraryTracks = (result.tracks || []).map(cloneSong);
    refreshLocalBodyState();
    if (typeof renderHomeDashboard === 'function') renderHomeDashboard();
    safeRenderQueuePanel('local-library-refresh');
    safeShelfRebuild('local-library-refresh', true);
    return result;
  }

  // Songs deleted on another computer leave the queue too. The one playing now finishes first.
  function dropDeletedFromQueue() {
    var kept = new Set(localTracks().map(localTrackId));
    var current = playQueue[currentIdx];
    var queue = playQueue.filter(function (song) { return song === current || !song || song.type !== 'local' || kept.has(localTrackId(song)); });
    if (queue.length === playQueue.length) return;
    playQueue = queue;
    currentIdx = current ? queue.indexOf(current) : -1;
    safeRenderQueuePanel('google-sync-deletions');
  }

  // Songs and settings arriving from Google sync appear without a reload.
  window.addEventListener('mineradio:google-sync-applied', function (event) {
    var detail = event && event.detail || {};
    var hadTracks = persistentLocalLibraryTracks.length;
    refreshLocalLibrarySnapshot(false).then(function () {
      dropDeletedFromQueue();
      if (detail.downloaded) {
        showToast(mineRadioT('toasts.googleSongsRestored', '已从 Google Drive 恢复 {count} 首歌曲', { count: detail.downloaded }));
        if (!hadTracks && playableLocalTracks().length && (!Array.isArray(playQueue) || !playQueue.length)) loadPersistedLocalLibraryIntoQueue();
      } else if (detail.settingsChanged) {
        showToast(mineRadioT('toasts.googleSettingsRestored', '已从 Google 恢复设置，重新打开 Daily Music 后全部生效。'));
      }
    }).catch(function (error) { console.warn('[GoogleSyncRefresh]', error); });
  });

  window.reconnectMineRadioLibrary = async function () {
    try {
      var result = await browserLocal.reconnectLibrary();
      persistentLocalLibraryTracks = (result.tracks || []).map(cloneSong);
      refreshLocalBodyState();
      showToast(result.granted
        ? mineRadioT('toasts.reconnectedFiles', '已重新连接 {count} 个文件', { count: result.granted })
        : mineRadioT('toasts.noPermissions', '没有授予更多文件权限'));
      if (playableLocalTracks().length) loadPersistedLocalLibraryIntoQueue();
    } catch (error) {
      console.warn('[LocalReconnect]', error);
      showToast(mineRadioT('toasts.reconnectFailed', '音乐库重新连接失败'));
    }
  };

  // Services added by the host app (the Mac app's Apple Music) that can search the
  // top search bar. Each one is { isAvailable(), search(query, page), play(song), tag }.
  function externalSearchProvider(id) {
    var providers = window.MineRadioExternalSearchProviders || {};
    var provider = Object.prototype.hasOwnProperty.call(providers, id) ? providers[id] : null;
    if (!provider || typeof provider.search !== 'function') return null;
    try { if (typeof provider.isAvailable === 'function' && !provider.isAvailable()) return null; } catch (_) { return null; }
    return provider;
  }
  function externalSearchIds() {
    return Object.keys(window.MineRadioExternalSearchProviders || {}).filter(function (id) { return !!externalSearchProvider(id); });
  }
  function searchProviderIdOf(song) {
    return String(song && (song.searchProviderId || song.providerId || song.provider || song.source) || 'local');
  }
  function externalSearchSection(providerId, provider, query, page) {
    page = page || {};
    var offset = Math.max(0, Number(page.offset) || 0);
    return Promise.resolve().then(function () {
      return provider.search(query, { offset: offset, limit: 25 });
    }).then(function (result) {
      var items = (result && Array.isArray(result.items) ? result.items : []).map(function (item) {
        return Object.assign({}, item, { searchProviderId: providerId });
      });
      return {
        providerId: providerId,
        items: items,
        // Some services also return matching artists (shown above the songs).
        artists: offset === 0 && result && Array.isArray(result.artists) ? result.artists : [],
        offset: offset,
        hasMore: !!(result && result.hasMore),
        nextOffset: offset + items.length,
      };
    }).catch(function (error) {
      console.warn('[ExternalSearch]', providerId, error);
      return { providerId: providerId, items: [], offset: offset, error: { code: error && error.code || 'PROVIDER_UNAVAILABLE' } };
    });
  }

  var mainProviderSearch = window.MineRadioMainProviderSearch && window.MineRadioMainProviderSearch.create({
    registry: providerRegistry,
    storage: window.localStorage,
    search: function (query, options) {
      options = options || {};
      var integration = window.MineRadioProviderIntegration;
      var external = externalSearchProvider(String(options.providerId || ''));
      if (external) {
        return externalSearchSection(options.providerId, external, query, options.page).then(function (section) {
          return { query: query, providerId: options.providerId, sections: [section], items: section.items };
        });
      }
      if (!integration || typeof integration.search !== 'function') return Promise.reject(new Error('Provider search is unavailable'));
      if (options.providerId !== 'all') return integration.search(query, options);
      // "All": your local music first, then the host app's services, then the rest. Every
      // service is asked once and shown as soon as it answers, so a slow one holds nobody up.
      var extraIds = externalSearchIds();
      var ids = ['local'].concat(extraIds, mainProviderSearch.getTabs().map(function (tab) { return tab.id; }).filter(function (id) {
        return id !== 'all' && id !== 'local' && extraIds.indexOf(id) < 0;
      }));
      var sections = ids.map(function (id) { return { providerId: id, items: [], pending: true }; });
      function snapshot() {
        var items = [];
        sections.forEach(function (section) { (section.items || []).forEach(function (item) { items.push(item); }); });
        return { query: query, providerId: 'all', sections: sections.slice(), items: items };
      }
      return Promise.all(ids.map(function (id, index) {
        var work = extraIds.indexOf(id) >= 0
          ? externalSearchSection(id, externalSearchProvider(id), query, null)
          : Promise.resolve().then(function () { return integration.search(query, { providerId: id }); }).then(function (result) { return result.sections[0]; });
        return work.catch(function (error) { return { providerId: id, items: [], error: { code: error && error.code || 'PROVIDER_UNAVAILABLE' } }; }).then(function (section) {
          sections[index] = section;
          if (typeof options.onPartial === 'function') options.onPartial(snapshot());
        });
      })).then(snapshot);
    }
  });
  window.MineRadioRefreshSearchTabs = function () { try { renderMainProviderSearchTabs(); } catch (_) {} };
  var mainProviderSearchResult = null;
  var mainProviderSearchQuery = '';

  function mainProviderName(providerId) {
    var id = String(providerId || '');
    if (id === 'all') return mineRadioT('providers.searchAll', '全部');
    var provider = providerRegistry.get(id);
    var key = provider && provider.displayNameKey || ('providers.' + id + '.name');
    return mineRadioT(key, id === 'local' ? '本地音乐' : id);
  }

  function renderMainProviderSearchTabs() {
    if (!mainProviderSearch) return;
    var tabs = mainProviderSearch.getTabs();
    var selected = mainProviderSearch.getSelection();
    searchMode = selected;
    var container = document.getElementById('search-mode-tabs');
    if (!container) return;
    container.setAttribute('aria-label', mineRadioT('search.providerTabsLabel', '搜索来源'));
    container.innerHTML = tabs.map(function (tab) {
      var active = tab.id === selected;
      return '<button type="button" data-main-search-provider="' + escHtml(tab.id) + '" class="' + (active ? 'active' : '') + '" aria-selected="' + (active ? 'true' : 'false') + '">' + escHtml(mainProviderName(tab.id)) + '</button>';
    }).join('');
    if (!container.dataset.mainProviderSearchBound) {
      container.dataset.mainProviderSearchBound = '1';
      container.addEventListener('click', function (event) {
        var button = event.target.closest('[data-main-search-provider]');
        if (!button || !mainProviderSearch.select(button.dataset.mainSearchProvider)) return;
        renderMainProviderSearchTabs();
        var query = String($input && $input.value || '').trim();
        if (query) doSearch(query);
        else renderSearchHistory();
      });
    }
    if ($input) {
      $input.placeholder = selected === 'local'
        ? mineRadioT('search.localPlaceholder', '搜索本地音乐…')
        : selected === 'all'
          ? mineRadioT('providers.searchPlaceholder', '搜索歌曲、歌手、专辑或歌单')
          : mineRadioT('search.providerPlaceholder', '搜索 {provider}…', { provider: mainProviderName(selected) });
    }
    if (typeof updateSearchPillGlassDisplacementMap === 'function') requestAnimationFrame(updateSearchPillGlassDisplacementMap);
  }

  function mainSearchSectionMessage(section) {
    if (section && section.pending) return mineRadioT('search.searching', '正在搜索…');
    var error = section && section.error;
    if (!error) return '';
    if (error.code === 'AUTHENTICATION_REQUIRED') return mineRadioT('search.signInRequired', '连接此服务后即可搜索');
    if (error.code === 'PERMISSION_REQUIRED') return mineRadioT('providers.status.permission_required', '需要权限');
    if (error.code === 'NETWORK_TIMEOUT') return mineRadioT('search.providerTimeout', '此服务响应超时；其他结果仍可使用');
    return mineRadioT('providers.partialFailure', '无法搜索此服务。其他结果仍可使用。');
  }

  function mainSearchCanPlay(song) {
    if (song && song.searchProviderId && externalSearchProvider(song.searchProviderId)) return song.playable !== false;
    var providerId = String(song && (song.providerId || song.provider || song.source) || 'local');
    if (providerId === 'local') return !!(song && song.localUrl && song.localMissing !== true && song.playable !== false);
    return providerRegistry.supports(providerId, 'playback');
  }

  function mainSearchResultHtml(song, index) {
    var providerId = searchProviderIdOf(song);
    var external = externalSearchProvider(providerId);
    var artwork = String(song && (song.artworkUrl || song.cover) || '');
    if (!/^(?:data:|blob:|chrome-extension:|https:\/\/[a-z0-9.-]+\.mzstatic\.com\/)/i.test(artwork)) artwork = '';
    var thumb = artwork
      ? '<img src="' + escHtml(artwork) + '" alt="" loading="lazy">'
      : '<span class="mineradio-main-search-placeholder" aria-hidden="true"></span>';
    var meta = [song && song.artist, song && song.album].filter(Boolean).join(' · ');
    var playable = mainSearchCanPlay(song);
    return '<div class="search-result mineradio-main-search-result ' + escHtml(providerId) + '-source" data-main-search-track-id="' + escHtml(mainProviderSearch.trackActionId(song)) + '">' +
      '<button class="mineradio-main-search-track" type="button" data-main-search-action="play" data-main-search-index="' + index + '"' + (playable ? '' : ' disabled aria-disabled="true"') + '>' +
      thumb + '<span class="search-result-info"><span class="search-result-title">' + escHtml(song && (song.name || song.title) || '') + '<span class="tag-source ' + escHtml(providerId) + '">' + escHtml(mineRadioT('providers.tags.' + providerId, external && external.tag || providerId.slice(0, 2).toUpperCase())) + '</span></span>' +
      '<span class="search-result-meta">' + escHtml(meta || mainProviderName(providerId)) + (playable ? '' : ' · ' + escHtml(mineRadioT('search.playUnavailable', '浏览信息；当前不可播放'))) + '</span></span></button>' +
      '<button class="add-btn" type="button" data-main-search-action="queue" data-main-search-index="' + index + '" title="' + escHtml(mineRadioT('providers.addQueue', '添加到队列')) + '">+</button>' +
      '</div>';
  }

  function renderMainProviderSearchResults(result) {
    result = result || { sections: [], items: [] };
    mainProviderSearchResult = result;
    setSearchHistorySurface(false);
    resetSearchMusicRenderState();
    var sections = Array.isArray(result.sections) ? result.sections : [];
    playlist = [];
    var sectionRows = sections.map(function (section) {
      var items = Array.isArray(section.items) ? section.items : [];
      var start = playlist.length;
      items.forEach(function (song) { playlist.push(song); });
      var status = mainSearchSectionMessage(section);
      var actions = '';
      if (section && section.error) actions += '<button type="button" data-main-search-action="retry" data-main-search-provider="' + escHtml(section.providerId) + '">' + escHtml(mineRadioT('search.retrySection', '重试')) + '</button>';
      if (section && section.hasMore) actions += '<button type="button" data-main-search-action="more" data-main-search-provider="' + escHtml(section.providerId) + '">' + escHtml(mineRadioT('search.loadMore', '加载更多')) + '</button>';
      var rows = items.map(function (song, offset) { return mainSearchResultHtml(song, start + offset); }).join('');
      var artists = Array.isArray(section.artists) ? section.artists : [];
      if (artists.length) {
        rows = '<div class="mineradio-search-artists" role="list">' + artists.map(function (artist, index) {
          var art = artist.artworkUrl ? '<img src="' + escHtml(artist.artworkUrl) + '" alt="" loading="lazy" decoding="async">' : '<span>' + escHtml(String(artist.title || '?').charAt(0)) + '</span>';
          return '<button type="button" role="listitem" class="mineradio-search-artist" data-main-search-action="artist" data-main-search-provider="' + escHtml(section.providerId) + '" data-main-search-artist="' + index + '">' +
            '<span class="mineradio-search-artist-art">' + art + '</span><span class="mineradio-search-artist-copy"><strong>' + escHtml(artist.title || '') + '</strong><small>' + escHtml(mineRadioT('search.artistAlbums', '歌手 · 查看全部专辑')) + '</small></span></button>';
        }).join('') + '</div>' + rows;
      }
      if (!rows && !status) status = section.providerId === 'local'
        ? mineRadioT('search.noMatches', '本地音乐库中没有匹配的歌曲') : mineRadioT('providers.empty', '暂无内容');
      return '<section class="mineradio-main-search-section" data-provider-section="' + escHtml(section.providerId || '') + '">' +
        '<header><strong>' + escHtml(mainProviderName(section.providerId)) + '</strong><span>' + escHtml(mineRadioT('search.sectionCount', '{count} 首', { count: items.length })) + '</span></header>' +
        (status ? '<div class="mineradio-main-search-status" role="status">' + escHtml(status) + actions + '</div>' : '') + rows +
        (!status && actions ? '<div class="mineradio-main-search-status">' + actions + '</div>' : '') + '</section>';
    });
    if (!sectionRows.length) sectionRows.push('<div class="search-empty">' + escHtml(mineRadioT('providers.empty', '暂无内容')) + '</div>');
    searchMusicRenderState.key = searchLastResultQuery;
    searchMusicRenderState.query = mainProviderSearchQuery;
    searchMusicRenderState.mode = mainProviderSearch.getSelection();
    searchMusicRenderState.songs = playlist;
    searchMusicRenderState.visibleCount = playlist.length;
    searchMusicRenderState.remoteHasMore = false;
    $results.innerHTML = sectionRows.join('');
    $results.classList.add('show', 'mineradio-main-provider-results');
    if (typeof syncSearchAreaResultState === 'function') syncSearchAreaResultState();
  }

  function mergeMainProviderSection(providerId, pageResult, replace) {
    if (!mainProviderSearchResult) return;
    var incoming = pageResult && Array.isArray(pageResult.sections) ? pageResult.sections[0] : null;
    if (!incoming) return;
    var sections = mainProviderSearchResult.sections.map(function (section) {
      if (section.providerId !== providerId) return section;
      var merged = replace || incoming.error ? incoming : mainProviderSearch.mergeSection(section, incoming);
      // "Load more" pages carry no artists; keep the ones from the first page.
      if (merged && section.artists && section.artists.length && !(merged.artists && merged.artists.length)) merged = Object.assign({}, merged, { artists: section.artists });
      return merged;
    });
    mainProviderSearchResult = Object.assign({}, mainProviderSearchResult, { sections: sections });
    renderMainProviderSearchResults(mainProviderSearchResult);
  }

  function bindMainProviderSearchResults() {
    if (!$results || $results.dataset.mainProviderSearchBound) return;
    $results.dataset.mainProviderSearchBound = '1';
    $results.addEventListener('click', function (event) {
      var action = event.target.closest('[data-main-search-action]');
      if (!action) return;
      var type = action.dataset.mainSearchAction;
      var index = Number(action.dataset.mainSearchIndex);
      if (type === 'play' && Number.isFinite(index)) playSearchResult(index);
      if (type === 'artist') {
        var artistProvider = String(action.dataset.mainSearchProvider || '');
        var artistSection = mainProviderSearchResult && mainProviderSearchResult.sections.find(function (item) { return item.providerId === artistProvider; });
        var artist = artistSection && Array.isArray(artistSection.artists) ? artistSection.artists[Number(action.dataset.mainSearchArtist)] : null;
        var host = externalSearchProvider(artistProvider);
        if (artist && host && typeof host.openArtist === 'function') host.openArtist(artist);
        return;
      }
      if (type === 'queue' && Number.isFinite(index) && playlist[index]) queueSearchResult(index);
      if (type === 'more' || type === 'retry') {
        var providerId = String(action.dataset.mainSearchProvider || '');
        var section = mainProviderSearchResult && mainProviderSearchResult.sections.find(function (item) { return item.providerId === providerId; });
        if (!section) return;
        action.disabled = true;
        var sequence = searchRequestSeq;
        mainProviderSearch[type === 'retry' ? 'retry' : 'loadMore'](mainProviderSearchQuery, section).then(function (page) {
          if (sequence === searchRequestSeq) mergeMainProviderSection(providerId, page, type === 'retry');
        }).catch(function (error) {
          if (error && error.code === 'SEARCH_CANCELLED' || sequence !== searchRequestSeq) return;
          action.disabled = false;
          showToast(mineRadioT('providers.error', '音乐服务请求失败'));
        });
      }
    });
  }

  setSearchMode = function (mode) {
    if (!mainProviderSearch) return;
    var requested = mode === 'song' ? mainProviderSearch.getSelection() : String(mode || 'all');
    if (!mainProviderSearch.select(requested)) mainProviderSearch.select('all');
    renderMainProviderSearchTabs();
  };

  doSearch = async function (query, opts) {
    opts = opts || {};
    query = String(query || '').trim();
    if (!query) {
      searchRequestSeq += 1;
      mainProviderSearch.cancel();
      mainProviderSearchResult = null;
      mainProviderSearchQuery = '';
      clearSearchResults();
      renderSearchHistory();
      return;
    }
    var requestSeq = ++searchRequestSeq;
    var selected = mainProviderSearch.getSelection();
    mainProviderSearchQuery = query;
    searchLastResultQuery = 'main:' + selected + '|' + query;
    rememberSearchQuery(query);
    try {
      var isCurrent = function () {
        return requestSeq === searchRequestSeq && selected === mainProviderSearch.getSelection() && String($input && $input.value || '').trim() === query;
      };
      var result = await mainProviderSearch.search(query, { providerId: selected, onPartial: function (partial) {
        if (!isCurrent()) return;
        var scroll = $results.scrollTop;
        renderMainProviderSearchResults(partial);
        $results.scrollTop = scroll;
      } });
      if (!isCurrent()) return;
      renderMainProviderSearchResults(result);
      if (opts.autoPlayFirst && playlist.length) playSearchResult(0);
    } catch (error) {
      if (error && error.code === 'SEARCH_CANCELLED') return;
      if (requestSeq !== searchRequestSeq) return;
      console.warn('[MainProviderSearch]', error);
      renderMainProviderSearchResults({
        query: query,
        providerId: selected,
        sections: [{ providerId: selected === 'all' ? 'local' : selected, items: [], error: { code: 'PROVIDER_UNAVAILABLE' } }],
        items: []
      });
    }
  };

  playSearchResult = async function (index) {
    var song = playlist[index];
    var integration = window.MineRadioProviderIntegration;
    var external = song && song.searchProviderId ? externalSearchProvider(song.searchProviderId) : null;
    if (!song || !external && (!integration || typeof integration.playTrack !== 'function')) return false;
    var played = external ? await external.play(song) : await integration.playTrack(song);
    if (!played) return false;
    homeForcedOpen = false;
    homeSuppressed = false;
    setHomeControlsLocked(false);
    $results.classList.remove('show');
    $input.value = '';
    $input.blur();
    return true;
  };

  bindMainProviderSearchResults();
  if (window.MineRadioI18n && window.MineRadioI18n.subscribe) window.MineRadioI18n.subscribe(function () {
    if (mainProviderSearchResult && $results.classList.contains('show')) renderMainProviderSearchResults(mainProviderSearchResult);
  });
  if (typeof providerRegistry.subscribe === 'function') providerRegistry.subscribe(function () {
    renderMainProviderSearchTabs();
  });

  loadHomeDiscover = async function () {
    var tracks = localTracks();
    homeDiscoverState.loading = false;
    homeDiscoverState.loaded = true;
    homeDiscoverState.loggedIn = false;
    homeDiscoverState.mode = 'local';
    homeDiscoverState.songs = tracks.slice(-24).reverse();
    homeDiscoverState.playlists = userPlaylists.slice(0, 16);
    homeDiscoverState.podcasts = [];
    homeDiscoverState.error = '';
    homeDiscoverState.updatedAt = Date.now();
    try { renderHomeDiscover(); } catch (_) {}
    try { renderHomeDashboard(); } catch (_) {}
    return homeDiscoverState;
  };

  openHomeDashboardLibrary = function () {
    if (!playableLocalTracks().length) {
      triggerUploadInput('audio');
      return;
    }
    loadPersistedLocalLibraryIntoQueue();
    switchPlaylistTab('queue');
    togglePlaylistPanel(true);
  };

  resumeHomeDashboardPlayback = function () {
    if (!playableLocalTracks().length) {
      triggerUploadInput('audio');
      return;
    }
    if (playQueue && playQueue.length && currentIdx >= 0 && playQueue[currentIdx]) {
      homeForcedOpen = false;
      homeSuppressed = false;
      setHomeControlsLocked(false);
      forcePlaybackControlsInteractive();
      updateEmptyHomeVisibility({ forceLoad: false });
      if (!playing && (!audio || audio.paused)) {
        Promise.resolve(togglePlay()).catch(function (error) { console.warn('[LocalResume]', error); });
      }
      return;
    }
    loadPersistedLocalLibraryIntoQueue();
  };

  playHomeRecent = async function () {
    if (!playableLocalTracks().length) return triggerUploadInput('audio');
    loadPersistedLocalLibraryIntoQueue();
  };

  playHomeDaily = function () {
    var tracks = playableLocalTracks().map(cloneSong);
    if (!tracks.length) return triggerUploadInput('audio');
    for (var i = tracks.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var swap = tracks[i]; tracks[i] = tracks[j]; tracks[j] = swap;
    }
    importLocalAudioSongs(tracks, { mode: 'local-shuffle' });
  };

  openHomeDashboardCharts = function () {
    var tracks = localTracks().slice().sort(function (a, b) {
      return String(a.album || '').localeCompare(String(b.album || '')) || String(a.name || '').localeCompare(String(b.name || ''));
    });
    if (!tracks.length) return triggerUploadInput('audio');
    importLocalAudioSongs(tracks, { mode: 'albums' });
    togglePlaylistPanel(true);
  };

  openHomeDashboardRadio = function () {
    var tracks = localTracks().slice().sort(function (a, b) {
      return String(a.artist || '').localeCompare(String(b.artist || '')) || String(a.name || '').localeCompare(String(b.name || ''));
    });
    if (!tracks.length) return triggerUploadInput('folder');
    importLocalAudioSongs(tracks, { mode: 'artists' });
    togglePlaylistPanel(true);
  };

  var renderOriginalHomeDashboard = renderHomeDashboard;
  renderHomeDashboard = function () {
    var result = renderOriginalHomeDashboard.apply(this, arguments);
    rewriteLocalOnlyCopy();
    return result;
  };

  function localPlaylistCardHtml(playlist) {
    var key = 'local:' + playlist.id;
    var expanded = playlistPanelDetailState.key === key;
    var cover = playlist.cover ? '<img src="' + escHtml(playlist.cover) + '" alt="" loading="lazy" decoding="async">' : '<div style="width:44px;height:44px;border-radius:8px;background:rgba(122,215,194,.08);flex-shrink:0"></div>';
    return '<div class="pl-card' + (expanded ? ' expanded' : '') + '" aria-expanded="' + (expanded ? 'true' : 'false') + '" data-playlist-provider="local" data-playlist-id="' + escHtml(playlist.id) + '" data-playlist-title="' + escHtml(playlist.name) + '">' +
      '<div class="local-playlist-main">' + cover +
      '<div style="flex:1;min-width:0"><div class="pl-name">' + escHtml(playlist.name) + '<span class="tag-source local" style="margin-left:6px">' + escHtml(mineRadioT('providers.tags.local', 'LOCAL')) + '</span></div><div class="pl-sub">' + escHtml(mineRadioT('playlists.cardSubtitle', '{count} 首歌曲 · 保存在此设备', { count: playlist.trackCount })) + '</div></div></div>' +
      '<div class="local-playlist-actions"><button type="button" data-local-playlist-action="add-current" title="' + escHtml(mineRadioT('playlists.addCurrent', '添加当前歌曲')) + '">＋</button><button type="button" data-local-playlist-action="shuffle" title="' + escHtml(mineRadioT('playlists.shuffle', '随机播放')) + '">↝</button><button type="button" data-local-playlist-action="rename" title="' + escHtml(mineRadioT('playlists.rename', '重命名')) + '">✎</button><button type="button" data-local-playlist-action="delete" title="' + escHtml(mineRadioT('playlists.delete', '删除')) + '">×</button></div>' +
      '</div>';
  }

  renderUserPlaylistsList = function (opts) {
    opts = opts || {};
    var root = document.getElementById('pl-list');
    if (!root) return;
    var panel = document.getElementById('playlist-panel');
    var keepTop = panel ? panel.scrollTop : 0;
    var viewport = Math.max(420, Number(panel && panel.clientHeight) || 620);
    root.innerHTML = '<div class="local-playlist-toolbar"><span>' + escHtml(mineRadioT('playlists.localTitle', '本地歌单')) + '</span><button type="button" data-local-playlist-new>＋ ' + escHtml(mineRadioT('playlists.new', '新建歌单')) + '</button></div>' +
      (userPlaylists.length ? userPlaylists.map(function (playlist) {
        var html = localPlaylistCardHtml(playlist);
        if (playlistPanelDetailState.key === 'local:' + playlist.id) {
          html += playlistPanelDetailHtml(playlist, 'local', { scrollTop: playlistPanelDetailState.scrollTop || 0, viewport: viewport });
        }
        return html;
      }).join('') : '<div class="collect-empty">' + escHtml(mineRadioT('playlists.emptyHint', '创建歌单后，可用歌单按钮添加本地歌曲。')) + '</div>');
    if (window.MineRadioProviderCatalog && window.MineRadioProviderSidebar) {
      root.insertAdjacentHTML('beforeend', window.MineRadioProviderSidebar.render(window.MineRadioProviderCatalog.snapshot(), function (key, params) {
        return window.MineRadioI18n.t(key, params);
      }, function (playlist, provider) {
        return playlistPanelDetailHtml(playlist, provider, { scrollTop: playlistPanelDetailState.scrollTop || 0, viewport: viewport });
      }));
    }
    if (panel && opts.preserveScroll) panel.scrollTop = keepTop;
    bindPlaylistPanelDetailScroller();
  };

  refreshUserPlaylists = async function () {
    userPlaylists = await activeProvider.getPlaylists();
    neteasePlaylists = [];
    qqPlaylists = [];
    kugouPlaylists = [];
    qishuiPlaylists = [];
    spotifyPlaylists = [];
    myPodcastCollections = [];
    playlistCatalogRevision += 1;
    renderUserPlaylistsList();
    safeShelfRebuild('local-playlists', true);
    return userPlaylists;
  };

  function bindProviderCatalog() {
    // This adapter is embedded in the shared runtime, before provider-integration.js.
    // Bind after all scripts load; otherwise the first login has no catalog listener.
    if (!window.MineRadioProviderCatalog) return;
    window.MineRadioProviderCatalog.subscribe(function (event) {
      playlistCatalogRevision += 1;
      var account = providerRegistry.getProviderState(event.providerId) || {};
      if ((event.invalidated || !account.authenticated) && playlistPanelDetailState.key.indexOf(event.providerId + ':') === 0) {
        cancelPlaylistPanelDetailRequest();
        playlistPanelDetailState.token += 1;
        playlistPanelDetailState.key = '';
        playlistPanelDetailState.tracks = [];
        playlistPanelDetailState.playlist = null;
      }
      if ((event.invalidated || !account.authenticated) && shelfManager && shelfManager.invalidateProvider) shelfManager.invalidateProvider(event.providerId);
      renderUserPlaylistsList({ preserveScroll: true });
      safeShelfRebuild('provider-catalog', true);
    });
    providerReady.then(function () { window.MineRadioProviderCatalog.initialize(); }).catch(function (error) { console.warn('[ProviderCatalog]', error); });
    document.addEventListener('click', function (event) {
      var button = event.target.closest && event.target.closest('[data-provider-catalog-action]');
      if (!button) return;
      event.preventDefault();
      var id = button.getAttribute('data-provider-id');
      var action = button.getAttribute('data-provider-catalog-action');
      if (action === 'connect') return window.MineRadioAccountUI.open(id);
      button.disabled = true;
      var operation = action === 'more' ? window.MineRadioProviderCatalog.loadPage(id, 'playlists') : window.MineRadioProviderCatalog.refresh(id);
      Promise.resolve(operation).catch(function () { showToast(mineRadioT('providers.error', '无法完成音乐服务请求。')); })
        .then(function () { button.disabled = false; });
    });
  }

  loadPlaylistIntoQueueById = async function (playlistId, autoplay, title, options) {
    if (String(playlistId || '').indexOf('local:') !== 0) return false;
    var result = await browserLocal.getPlaylist(localPlaylistId(playlistId));
    if (!result.ok || !result.tracks.length) {
      showToast(mineRadioT('playlists.empty', '这个本地歌单是空的'));
      return false;
    }
    var tracks = result.tracks.filter(function (track) { return track.localUrl && !track.localMissing; }).map(cloneSong);
    if (options && options.shuffle) {
      for (var i = tracks.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1));
        var swap = tracks[i]; tracks[i] = tracks[j]; tracks[j] = swap;
      }
    }
    importLocalAudioSongs(tracks, { mode: 'local-playlist' });
    return true;
  };

  openPlaylistPanelDetail = async function (provider, id, title) {
    if (provider !== 'local') {
      var remoteKey = provider + ':' + String(id).replace(new RegExp('^' + provider + ':'), '');
      cancelPlaylistPanelDetailRequest();
      var closing = playlistPanelDetailState.key === remoteKey;
      playlistPanelDetailState = { key: closing ? '' : remoteKey, token: playlistPanelDetailState.token + 1,
        playlist: { id: String(id).replace(new RegExp('^' + provider + ':'), ''), provider: provider, name: title || '', readOnly: true, editable: false },
        tracks: [], loading: !closing, loadingMore: false, total: 0, nextOffset: 0, hasMore: false, scrollTop: 0, renderLimit: 48, error: '', message: '', warmTimer: 0, controller: null };
      renderPlaylistPanelDetailState();
      if (!closing) return loadMorePlaylistPanelDetailTracks('initial');
      return;
    }
    var result = await browserLocal.getPlaylist(id);
    if (!result.ok) return showToast(mineRadioT('playlists.notFound', '本地歌单不存在'));
    var key = 'local:' + id;
    if (playlistPanelDetailState.key === key) {
      playlistPanelDetailState.key = '';
      playlistPanelDetailState.tracks = [];
      playlistPanelDetailState.playlist = null;
      renderPlaylistPanelDetailState();
      return;
    }
    playlistPanelDetailState = {
      key: key,
      loading: false,
      loadingMore: false,
      playlist: Object.assign({}, result.playlist, { provider: 'local', name: title || result.playlist.name }),
      tracks: result.tracks,
      token: playlistPanelDetailState.token + 1,
      total: result.tracks.length,
      nextOffset: result.tracks.length,
      hasMore: false,
      scrollTop: 0,
      controller: null,
      warmTimer: 0,
      renderLimit: Math.max(48, result.tracks.length),
      error: '',
      message: ''
    };
    renderPlaylistPanelDetailState();
    scrollPlaylistPanelDetailIntoView(key);
  };

  playPlaylistPanelDetail = function () {
    if (!playlistPanelDetailState) return;
    if (playlistPanelDetailState.key.indexOf('local:') !== 0) {
      var remoteTracks = playlistPanelDetailState.tracks || [];
      if (remoteTracks.length && window.MineRadioProviderIntegration) return window.MineRadioProviderIntegration.playTrack(remoteTracks[0]);
      return;
    }
    loadPlaylistIntoQueueById(playlistPanelDetailState.key, true, playlistPanelDetailState.playlist && playlistPanelDetailState.playlist.name || '');
  };

  async function updateLocalPlaylistDetail(action, rowIndex) {
    if (!playlistPanelDetailState || playlistPanelDetailState.key.indexOf('local:') !== 0) return;
    var id = localPlaylistId(playlistPanelDetailState.key);
    var tracks = playlistPanelDetailState.tracks || [];
    if (rowIndex < 0 || rowIndex >= tracks.length) return;
    var trackIds = tracks.map(localTrackId).filter(Boolean);
    if (action === 'remove') trackIds.splice(rowIndex, 1);
    if (action === 'up' && rowIndex > 0) {
      var before = trackIds[rowIndex - 1]; trackIds[rowIndex - 1] = trackIds[rowIndex]; trackIds[rowIndex] = before;
    }
    if (action === 'down' && rowIndex < trackIds.length - 1) {
      var after = trackIds[rowIndex + 1]; trackIds[rowIndex + 1] = trackIds[rowIndex]; trackIds[rowIndex] = after;
    }
    await browserLocal.updatePlaylist(id, { trackIds: trackIds });
    var result = await browserLocal.getPlaylist(id);
    playlistPanelDetailState.tracks = result.tracks || [];
    playlistPanelDetailState.total = playlistPanelDetailState.tracks.length;
    playlistPanelDetailState.playlist = Object.assign({}, result.playlist, { provider: 'local' });
    await refreshUserPlaylists();
    showToast(action === 'remove'
      ? mineRadioT('toasts.playlistRemoved', '已从本地歌单移除')
      : mineRadioT('toasts.playlistOrderSaved', '歌单顺序已保存'));
  }

  openCollectModal = function (song) {
    if (!song || !localTrackId(song)) return showToast(mineRadioT('toasts.localTracksOnly', '只有已导入的本地歌曲可以添加到本地歌单'));
    collectTargetSong = song;
    renderCollectModal();
    openAnimatedModal(document.getElementById('collect-modal'));
    refreshUserPlaylists().then(renderCollectModal);
  };
  openCollectModalForCurrent = function () { openCollectModal(currentCoverSong()); };

  renderCollectModal = function () {
    var current = document.getElementById('collect-current');
    var list = document.getElementById('collect-list');
    if (!current || !list) return;
    var song = collectTargetSong || {};
    var cover = songCoverSrc(song, 80);
    current.innerHTML = (cover ? '<img src="' + escHtml(cover) + '" alt="">' : '<div class="cover-placeholder"></div>') +
      '<div style="min-width:0"><div class="collect-title">' + escHtml(song.name || mineRadioT('playlists.currentTrack', '当前歌曲')) + '</div><div class="collect-sub">' + escHtml(song.artist || '') + '</div></div>';
    list.innerHTML = userPlaylists.length ? userPlaylists.map(function (playlist) {
      return '<button class="collect-item" type="button" data-local-collect-playlist="' + escHtml(playlist.id) + '"><div class="cover-placeholder"></div><div style="min-width:0"><div class="collect-title">' + escHtml(playlist.name) + '</div><div class="collect-sub">' + escHtml(mineRadioT('playlists.trackCount', '{count} 首歌曲', { count: playlist.trackCount })) + '</div></div></button>';
    }).join('') : '<div class="collect-empty">' + escHtml(mineRadioT('playlists.collectEmpty', '请先在下方创建本地歌单。')) + '</div>';
  };

  createPlaylistFromCollect = async function () {
    var input = document.getElementById('collect-new-name');
    var name = input && input.value.trim();
    if (!name) return showToast(mineRadioT('toasts.playlistNameRequired', '请先输入歌单名称'));
    var created = await browserLocal.createPlaylist(name);
    if (input) input.value = '';
    await refreshUserPlaylists();
    renderCollectModal();
    if (collectTargetSong) await addCollectTargetToPlaylist(created.id);
  };

  addCollectTargetToPlaylist = async function (id) {
    if (!collectTargetSong) return;
    await browserLocal.addTrackToPlaylist(id, localTrackId(collectTargetSong));
    showToast(mineRadioT('toasts.playlistAdded', '已添加到本地歌单'));
    closeCollectModal();
    await refreshUserPlaylists();
  };

  document.addEventListener('click', function (event) {
    var detailAction = event.target && event.target.closest('[data-local-detail-action]');
    if (detailAction) {
      event.preventDefault(); event.stopImmediatePropagation();
      updateLocalPlaylistDetail(
        detailAction.getAttribute('data-local-detail-action'),
        Number(detailAction.getAttribute('data-local-detail-index'))
      ).catch(function (error) {
        console.warn('[LocalPlaylistEdit]', error);
        showToast(mineRadioT('toasts.playlistUpdateFailed', '无法更新本地歌单'));
      });
      return;
    }
    var collect = event.target && event.target.closest('[data-local-collect-playlist]');
    if (collect) {
      event.preventDefault(); event.stopImmediatePropagation();
      addCollectTargetToPlaylist(collect.getAttribute('data-local-collect-playlist'));
      return;
    }
    var create = event.target && event.target.closest('[data-local-playlist-new]');
    if (create) {
      event.preventDefault(); event.stopImmediatePropagation();
      var name = prompt(mineRadioT('dialogs.playlistName', '歌单名称'), mineRadioT('dialogs.myPlaylist', '我的歌单'));
      if (name && name.trim()) browserLocal.createPlaylist(name.trim()).then(refreshUserPlaylists);
      return;
    }
    var action = event.target && event.target.closest('[data-local-playlist-action]');
    if (!action) return;
    var card = action.closest('[data-playlist-provider="local"]');
    if (!card) return;
    event.preventDefault(); event.stopImmediatePropagation();
    var id = card.getAttribute('data-playlist-id');
    var kind = action.getAttribute('data-local-playlist-action');
    if (kind === 'add-current') {
      var song = currentCoverSong();
      var trackId = localTrackId(song);
      if (!trackId) return showToast(mineRadioT('toasts.playLocalFirst', '请先播放一首已导入的本地歌曲'));
      browserLocal.addTrackToPlaylist(id, trackId).then(function () {
        showToast(mineRadioT('toasts.currentTrackAdded', '已将当前歌曲添加到本地歌单'));
        return refreshUserPlaylists();
      });
    }
    if (kind === 'shuffle') loadPlaylistIntoQueueById('local:' + id, true, card.getAttribute('data-playlist-title') || '', { shuffle: true });
    if (kind === 'rename') {
      var name = prompt(mineRadioT('dialogs.renamePlaylist', '重命名歌单'), card.getAttribute('data-playlist-title') || '');
      if (name && name.trim()) browserLocal.updatePlaylist(id, { name: name.trim() }).then(refreshUserPlaylists);
    }
    if (kind === 'delete' && confirm(mineRadioT('dialogs.deletePlaylist', '确定删除这个本地歌单吗？音频文件不会被删除。'))) {
      browserLocal.deletePlaylist(id).then(refreshUserPlaylists);
    }
  }, true);

  // The Visuals console is opened from the bottom-right button (#fx-fab) only.
  // The former duplicate top-bar entry is removed. The bottom-right button stays
  // visible in Simple Mode too (see extension-local.css); there it switches to
  // DIY mode first, because the console itself is part of DIY mode.
  function ensureLocalVisualsEntry() {
    var legacy = document.getElementById('mineradio-local-visuals-entry');
    if (legacy && legacy.parentNode) legacy.parentNode.removeChild(legacy);
    var fab = document.getElementById('fx-fab');
    if (!fab) return null;
    if (fab.dataset.mineradioVisualsEntry === '1') return fab;
    fab.dataset.mineradioVisualsEntry = '1';
    fab.setAttribute('aria-controls', 'fx-panel');
    fab.setAttribute('aria-haspopup', 'dialog');
    fab.addEventListener('click', function (event) {
      var diyEnabled = typeof isDiyMode === 'function' ? isDiyMode() : !!diyPlayerMode;
      if (diyEnabled) return;
      if (event) {
        event.preventDefault();
        if (event.stopImmediatePropagation) event.stopImmediatePropagation();
      }
      applyDiyMode(true, { save: true, toast: false, animate: true });
      toggleFxPanel(true);
    }, true);
    return fab;
  }

  function rewriteLocalOnlyCopy() {
    document.documentElement.dataset.mineradioEdition = 'local';
    var input = document.getElementById('search-input');
    if (input) input.placeholder = mineRadioT('search.localPlaceholder', '搜索本地音乐…');
    var queueChip = document.querySelector('#pl-pane .queue-chip');
    if (queueChip) queueChip.textContent = mineRadioT('queue.localOnly', '队列和本地歌单只保存在此设备');
    var libraryCard = document.querySelector('.home-card[data-home-tone="library"]');
    if (libraryCard) {
      var title = libraryCard.querySelector('.home-card-title');
      var sub = libraryCard.querySelector('.home-card-sub');
      if (title) title.textContent = mineRadioT('home.libraryTitle', '本地音乐库');
      if (sub) sub.textContent = mineRadioT('home.librarySubtitle', '已导入的音乐、专辑与歌单');
    }
    var continueCard = document.querySelector('.home-card[data-home-tone="search"]');
    if (continueCard) {
      var continueTitle = continueCard.querySelector('.home-card-title');
      var continueSub = continueCard.querySelector('.home-card-sub');
      if (continueTitle) continueTitle.textContent = playableLocalTracks().length
        ? mineRadioT('home.continueListening', '继续播放')
        : mineRadioT('home.importMusic', '导入音乐');
      if (continueSub) continueSub.textContent = playableLocalTracks().length
        ? mineRadioT('home.resumeQueue', '继续本地播放队列')
        : mineRadioT('home.importSubtitle', '从这台电脑选择音乐文件');
    }
    var mixCard = document.querySelector('.home-card[data-home-tone="mix"]');
    if (mixCard) {
      var mixTitle = mixCard.querySelector('.home-card-title');
      var mixSub = mixCard.querySelector('.home-card-sub');
      if (mixTitle) mixTitle.textContent = mineRadioT('home.shuffleTitle', '音乐库随机播放');
      if (mixSub) mixSub.textContent = mineRadioT('home.shuffleSubtitle', '只使用您自己的音乐生成私密混播');
    }
    var discoverCards = document.querySelectorAll('.home-ranking-entry:not(.mineradio-netease-home)');
    if (discoverCards[0]) {
      discoverCards[0].querySelector('.home-ranking-entry-title').textContent = mineRadioT('home.browseAlbums', '浏览专辑');
      discoverCards[0].querySelector('.home-ranking-entry-sub').textContent = mineRadioT('home.browseAlbumsSubtitle', '按专辑整理本地音乐库');
    }
    if (discoverCards[1]) {
      var artistKicker = discoverCards[1].querySelector('.home-insight-kicker');
      discoverCards[1].querySelector('.home-ranking-entry-title').textContent = mineRadioT('home.browseArtists', '浏览歌手');
      discoverCards[1].querySelector('.home-ranking-entry-sub').textContent = mineRadioT('home.browseArtistsSubtitle', '无需网络服务即可浏览本地歌手');
      if (artistKicker) artistKicker.textContent = mineRadioT('home.artistKicker', '歌手 · 本地音乐库');
    }
    var discoveryStrip = document.querySelector('.home-discovery-strip');
    if (discoveryStrip) {
      var discoverySub = discoveryStrip.querySelector('.home-discovery-sub');
      if (discoverySub) discoverySub.textContent = mineRadioT('home.discoverySubtitle', '从最近添加和播放的本地音乐中挑选');
    }
    var hero = document.querySelector('.daily-review-card');
    if (hero && !document.getElementById('mineradio-local-onboarding')) {
      var actions = document.createElement('div');
      actions.id = 'mineradio-local-onboarding';
      actions.className = 'mineradio-local-onboarding';
      actions.innerHTML = '<span class="mineradio-local-badge" data-local-onboarding-badge></span><button class="primary" type="button" data-local-import="audio"></button><button type="button" data-local-import="folder"></button><small id="mineradio-local-count"></small>';
      hero.appendChild(actions);
      actions.addEventListener('click', function (event) {
        var button = event.target.closest('[data-local-import]');
        if (button) triggerUploadInput(button.getAttribute('data-local-import'));
      });
    }
    var onboarding = document.getElementById('mineradio-local-onboarding');
    if (onboarding) {
      var badge = onboarding.querySelector('[data-local-onboarding-badge]');
      var importMusic = onboarding.querySelector('[data-local-import="audio"]');
      var importFolder = onboarding.querySelector('[data-local-import="folder"]');
      if (badge) badge.textContent = mineRadioT('library.localOnlyBadge', '仅限本地');
      if (importMusic) importMusic.textContent = mineRadioT('library.importMusic', '导入音乐');
      if (importFolder) importFolder.textContent = mineRadioT('library.importFolder', '导入文件夹');
    }
    var playlistPanel = document.getElementById('playlist-panel');
    if (playlistPanel && !document.getElementById('mineradio-local-reconnect')) {
      var reconnect = document.createElement('div');
      reconnect.id = 'mineradio-local-reconnect';
      reconnect.className = 'local-reconnect-notice';
      reconnect.hidden = true;
      reconnect.innerHTML = '<span data-local-reconnect-copy></span><button type="button"></button>';
      reconnect.querySelector('button').addEventListener('click', window.reconnectMineRadioLibrary);
      var list = document.getElementById('pl-list');
      if (list) list.parentNode.insertBefore(reconnect, list);
    }
    var reconnectNotice = document.getElementById('mineradio-local-reconnect');
    if (reconnectNotice) {
      var reconnectCopy = reconnectNotice.querySelector('[data-local-reconnect-copy]');
      var reconnectButton = reconnectNotice.querySelector('button');
      if (reconnectCopy) reconnectCopy.textContent = mineRadioT('library.reconnectNotice', 'Chrome 需要权限才能读取部分已保存文件。');
      if (reconnectButton) reconnectButton.textContent = mineRadioT('library.reconnect', '重新连接音乐库');
    }
    ensureLocalVisualsEntry();
    refreshLocalBodyState();
  }

  if (typeof registerMineRadioLocaleRenderer === 'function') {
    registerMineRadioLocaleRenderer('main-provider-search', function () {
      renderMainProviderSearchTabs();
      if (mainProviderSearchResult) renderMainProviderSearchResults(mainProviderSearchResult);
    });
    registerMineRadioLocaleRenderer('local-library', function () {
      rewriteLocalOnlyCopy();
      renderUserPlaylistsList({ preserveScroll: true });
      if (document.getElementById('collect-modal')) renderCollectModal();
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    bindProviderCatalog();
    ensureLocalVisualsEntry();
    rewriteLocalOnlyCopy();
    setSearchMode('song');
    Promise.resolve(refreshUserPlaylists()).catch(function (error) { console.warn('[LocalPlaylists]', error); });
    refreshLocalLibrarySnapshot(false).then(loadHomeDiscover).catch(function (error) { console.warn('[LocalStartup]', error); });
  });
})();
