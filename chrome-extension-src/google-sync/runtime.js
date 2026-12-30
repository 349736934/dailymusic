(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./sync-schema.js'), require('./sync-merge.js'), require('./sync-coordinator.js'));
  } else if (root) {
    root.MineRadioGoogleSyncRuntimeModule = factory(
      root.MineRadioGoogleSyncSchema,
      root.MineRadioGoogleSyncMerge,
      root.MineRadioGoogleSyncCoordinator
    );
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (defaultSchema, defaultMerge, coordinatorModule) {
  'use strict';

  var LAST_SYNC_KEY = 'mineradio-google-sync-last-success-v1';
  // Written before anything else when signing out, so the account stays signed out even if the
  // worker cannot be reached or the browser closes at that moment.
  var SIGNED_OUT_KEY = 'mineradio-google-signed-out-v1';
  var CHANNEL = 'daily-music-google-session';
  var SYNC_LOCK = 'daily-music-google-sync';
  var AUTO_SYNC_DEBOUNCE_MS = 3000;
  var SETTINGS_POLL_MS = 5000;
  var PULL_INTERVAL_MS = 10 * 60 * 1000;

  function create(options) {
    options = options || {};
    var chromeApi = options.chrome;
    var local = options.local;
    var schema = options.schema || defaultSchema;
    var merge = options.merge || defaultMerge;
    var hasConsent = typeof options.hasConsent === 'function' ? options.hasConsent : function () { return true; };
    var storage = options.storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!chromeApi || !chromeApi.runtime || typeof chromeApi.runtime.sendMessage !== 'function') throw new Error('GOOGLE_SYNC_CHROME_REQUIRED');
    if (!local || !schema || !merge || !coordinatorModule) throw new Error('GOOGLE_SYNC_RUNTIME_DEPENDENCY_REQUIRED');

    var listeners = new Set();
    var state = {
      configured: false,
      signedIn: false,
      email: '',
      status: 'idle',
      error: '',
      lastSyncAt: readLastSync(),
      progress: null,
      summary: null
    };
    var mediaModule = options.mediaClient || (typeof globalThis !== 'undefined' ? globalThis.MineRadioGoogleDriveMediaClient : null);
    // One session per sign-in. Signing out here, in another tab or in Chrome ends it: its requests
    // are aborted and anything that still arrives for it is ignored.
    var session = newSession(0);
    var channel = options.channel === undefined ? openChannel() : options.channel;
    var locks = options.locks === undefined ? (typeof navigator !== 'undefined' && navigator.locks || null) : options.locks;
    // Wrapped so the browser timer functions keep their global receiver.
    var timers = options.timers || {
      setTimeout: function (fn, ms) { return setTimeout(fn, ms); },
      clearTimeout: function (id) { return clearTimeout(id); },
      setInterval: function (fn, ms) { return setInterval(fn, ms); },
      clearInterval: function (id) { return clearInterval(id); }
    };
    var eventTarget = options.eventTarget || (typeof window !== 'undefined' ? window : null);
    var auto = { started: false, timer: 0, poll: 0, pull: 0, signature: '', running: null, runningSession: null, again: false, failures: 0 };
    var RETRY_DELAYS_MS = options.retryDelaysMs || [20000, 60000, 120000, 300000];

    function readLastSync() {
      try { return Math.max(0, Number(storage && storage.getItem(LAST_SYNC_KEY)) || 0); } catch (_) { return 0; }
    }

    function snapshot() { return Object.freeze(Object.assign({}, state)); }

    function publish(patch) {
      state = Object.assign({}, state, patch || {});
      var value = snapshot();
      listeners.forEach(function (listener) { try { listener(value); } catch (_) {} });
      return value;
    }

    function newSession(epoch) {
      return { epoch: Number(epoch) || 0, controller: new AbortController(), media: null };
    }

    function openChannel() {
      try {
        var opened = typeof BroadcastChannel === 'function' ? new BroadcastChannel(CHANNEL) : null;
        if (opened && typeof opened.unref === 'function') opened.unref(); // Node.js tests only
        return opened;
      } catch (_) { return null; }
    }

    function cancelledError() {
      return Object.assign(new Error('The Google account was signed out'), { code: 'GOOGLE_SYNC_CANCELLED' });
    }

    function live(run) { return run === session && !run.controller.signal.aborted; }
    function guard(run) { if (!live(run)) throw cancelledError(); }
    /** Status from a sync run; ignored once that run's session has ended. */
    function report(run, patch) { if (live(run)) publish(patch); }

    function readSignedOut() { try { return !!(storage && storage.getItem(SIGNED_OUT_KEY)); } catch (_) { return false; } }
    function writeSignedOut(value) {
      try {
        if (!storage) return;
        if (value) storage.setItem(SIGNED_OUT_KEY, '1'); else storage.removeItem(SIGNED_OUT_KEY);
      } catch (_) {}
    }

    /** Stops everything belonging to the current sign-in, at once. */
    function endSession() {
      var ended = session;
      session = newSession(0);
      ended.controller.abort();
      ended.media = null;
      if (auto.timer) { timers.clearTimeout(auto.timer); auto.timer = 0; }
      auto.again = false;
      auto.failures = 0;
    }

    function signedOutState(status) {
      try { if (storage) storage.removeItem(LAST_SYNC_KEY); } catch (_) {}
      return { signedIn: false, email: '', status: status, error: '', progress: null, summary: null, lastSyncAt: 0 };
    }

    // Another tab, or the worker, says the account was signed in or out.
    function onSessionMessage(message) {
      if (!message || message.type !== 'google:session' || !state.configured) return;
      if (message.signedIn === true) {
        if (state.signedIn && (!message.epoch || message.epoch === session.epoch)) return;
        if (state.status === 'signing_in' || state.status === 'signing_out') return;
        if (session.epoch) endSession();
        initialize(true).then(function (next) { if (next.signedIn) requestSync('other-tab', 1500); });
        return;
      }
      if (message.epoch && session.epoch && message.epoch < session.epoch) return; // about an earlier session
      if (!state.signedIn && !session.epoch) return;
      endSession();
      publish(signedOutState('signed_out'));
    }

    function errorFromEnvelope(envelope) {
      var raw = envelope && envelope.error || {};
      var error = new Error(String(raw.message || raw.code || 'GOOGLE_SYNC_FAILED'));
      error.code = String(raw.code || 'GOOGLE_SYNC_FAILED');
      return error;
    }

    async function send(type, payload) {
      var envelope = await chromeApi.runtime.sendMessage(Object.assign({ type: type }, payload || {}));
      if (!envelope || envelope.ok !== true) throw errorFromEnvelope(envelope);
      return envelope.data || {};
    }

    async function initialize(workerSaysSignedIn) {
      var run = session;
      try {
        var config = await send('google:get-config');
        if (!live(run)) return snapshot();
        if (config.enabled !== true || config.clientConfigured !== true) {
          return publish({ configured: false, signedIn: false, email: '', status: 'not_configured', error: '' });
        }
        if (readSignedOut() && workerSaysSignedIn !== true) {
          // An earlier sign-out may not have reached the worker.
          publish(Object.assign({ configured: true }, signedOutState('signed_out')));
          await send('google:sign-out').catch(function () {});
          return snapshot();
        }
        var status = await send('google:get-status');
        // The answer may arrive after the person has signed out.
        if (!live(run)) return snapshot();
        if (status.signedIn === true) session.epoch = Number(status.epoch) || 0;
        return publish({
          configured: true,
          signedIn: status.signedIn === true,
          email: String(status.email || ''),
          status: status.signedIn === true ? 'idle' : 'signed_out',
          error: ''
        });
      } catch (error) {
        if (!live(run)) return snapshot();
        return publish({ status: error.code === 'GOOGLE_SYNC_NOT_CONFIGURED' ? 'not_configured' : 'error', error: error.code || error.message });
      }
    }

    function requireConfigured() {
      if (!state.configured) {
        var error = new Error('GOOGLE_SYNC_NOT_CONFIGURED');
        error.code = 'GOOGLE_SYNC_NOT_CONFIGURED';
        throw error;
      }
    }

    function requireConsent() {
      if (hasConsent()) return;
      var error = new Error('GOOGLE_SYNC_CONSENT_REQUIRED');
      error.code = 'GOOGLE_SYNC_CONSENT_REQUIRED';
      throw error;
    }

    async function signIn() {
      requireConfigured();
      requireConsent();
      endSession();
      var run = session;
      var wasSignedOut = readSignedOut();
      writeSignedOut(false);
      publish({ status: 'signing_in', error: '' });
      try {
        var result = await send('google:sign-in');
        // Signed out again while Google's window was open.
        if (!live(run)) return snapshot();
        session.epoch = Number(result.epoch) || 0;
        publish({ signedIn: true, email: String(result.email || ''), status: 'idle', error: '' });
        // First sync right after signing in: back up this computer, restore the rest.
        requestSync('sign-in', 0);
        return snapshot();
      } catch (error) {
        if (!live(run)) return snapshot();
        if (wasSignedOut) writeSignedOut(true);
        if (error.code === 'GOOGLE_SYNC_CANCELLED') return publish(signedOutState('signed_out')); // signed out in another tab
        publish({ status: 'error', signedIn: false, error: error.code || error.message });
        throw error;
      }
    }

    var coordinator = coordinatorModule.create({
      schema: schema,
      merge: merge,
      getLocalDocument: function () { return local.exportSyncState(); },
      guard: guard,
      readRemote: function (run) { return send('google:read-sync', { epoch: run.epoch }); },
      createBackup: function (document) { return local.createSyncBackup(document); },
      applyDocument: function (document, applyOptions) { return local.applySyncState(document, applyOptions); },
      restoreBackup: function (backupId) { return local.restoreSyncBackup(backupId); },
      writeRemote: function (document, fileId, run) { return send('google:write-sync', { document: document, fileId: fileId, epoch: run.epoch }); },
      onPhase: function (phase, run) { report(run, { status: phase, error: '' }); }
    });

    function mediaClient(run) {
      if (!run.media && mediaModule && typeof mediaModule.create === 'function') {
        run.media = mediaModule.create({
          signal: run.controller.signal,
          fetch: options.fetch,
          wait: options.wait,
          getToken: async function (refresh, stale) {
            var data = await send('google:media-token', Object.assign({ epoch: run.epoch }, refresh && stale ? { invalidate: stale } : {}));
            return data.token;
          }
        });
      }
      return run.media;
    }

    // Problems that end the whole run instead of skipping one song.
    function stopsSync(error) {
      return !!error && ['GOOGLE_SYNC_CANCELLED', 'GOOGLE_AUTH_REQUIRED', 'GOOGLE_AUTH_INVALID', 'GOOGLE_SYNC_NETWORK_ERROR'].indexOf(error.code) >= 0;
    }

    // Backs up every local song's audio to the private Drive app folder,
    // downloads songs this computer is missing, and removes Drive copies of
    // songs deleted anywhere.
    async function syncMedia(document, run) {
      var result = { uploaded: 0, downloaded: 0, deleted: 0, pending: 0, failed: 0, quotaFull: false, idsChanged: false, songs: 0, uploadedSongs: [] };
      var client = mediaClient(run);
      if (!client || typeof local.listSyncAudio !== 'function') return result;
      var library = new Map((document && document.library || []).map(function (entry) { return [entry.fingerprint, entry]; }));
      var tombstoned = new Set((document && document.tombstones || []).map(function (item) { return item.fingerprint; }));
      result.songs = library.size;
      report(run, { status: 'checking_music', progress: null });
      var remote = await client.listAudio();
      var localTracks = await local.listSyncAudio();
      guard(run);
      var localFingerprints = new Set(localTracks.map(function (track) { return track.fingerprint; }));
      var known = typeof local.getDriveAudioMap === 'function' ? await local.getDriveAudioMap() : {};
      var idChanges = {};

      var uploads = localTracks.filter(function (track) { return library.has(track.fingerprint) && !remote.has(track.fingerprint); });
      for (var u = 0; u < uploads.length && !result.quotaFull; u++) {
        var track = uploads[u];
        report(run, { status: 'uploading', progress: { done: u, total: uploads.length, name: track.name || '' } });
        var blob = await local.readTrackAudio(track.id);
        guard(run);
        if (!blob) { result.pending++; continue; }
        try {
          var uploaded = await client.uploadAudio(blob, { fingerprint: track.fingerprint, mimeType: track.mimeType, ext: track.ext });
          remote.set(track.fingerprint, { id: uploaded.id, size: uploaded.size });
          result.uploaded++;
          result.uploadedSongs.push(track.fingerprint);
        } catch (error) {
          if (error && error.code === 'GOOGLE_DRIVE_QUOTA') result.quotaFull = true;
          else if (stopsSync(error)) throw error;
          else result.failed++;
        }
      }
      localTracks.forEach(function (track) {
        var copy = remote.get(track.fingerprint);
        if (copy && known[track.fingerprint] !== copy.id) idChanges[track.fingerprint] = copy.id;
      });

      var downloads = Array.from(library.values()).filter(function (entry) {
        return !localFingerprints.has(entry.fingerprint) && (remote.has(entry.fingerprint) || entry.driveFileId);
      });
      for (var d = 0; d < downloads.length; d++) {
        var entry = downloads[d];
        var fileId = remote.has(entry.fingerprint) ? remote.get(entry.fingerprint).id : entry.driveFileId;
        report(run, { status: 'downloading', progress: { done: d, total: downloads.length, name: entry.title || '' } });
        try {
          var audio = await client.downloadAudio(fileId);
          guard(run);
          var imported = await local.importSyncedTrack(audio, Object.assign({}, entry, { driveFileId: fileId }), { guard: function () { guard(run); } });
          if (imported && imported.ok && !imported.existing) result.downloaded++;
        } catch (error) {
          if (stopsSync(error)) throw error;
          result.failed++;
        }
      }

      var removals = Array.from(remote.keys()).filter(function (fingerprint) { return tombstoned.has(fingerprint) && !library.has(fingerprint); });
      for (var r = 0; r < removals.length; r++) {
        report(run, { status: 'cleaning', progress: { done: r, total: removals.length, name: '' } });
        try {
          await client.deleteAudio(remote.get(removals[r]).id);
          idChanges[removals[r]] = '';
          result.deleted++;
        } catch (error) {
          if (stopsSync(error)) throw error;
          result.failed++;
        }
      }
      guard(run);
      if (Object.keys(idChanges).length && typeof local.setDriveAudioIds === 'function') {
        await local.setDriveAudioIds(idChanges);
        result.idsChanged = true;
      }
      return result;
    }

    function settingsSignature() {
      try { return typeof local.syncSettingsSignature === 'function' ? String(local.syncSettingsSignature()) : ''; } catch (_) { return ''; }
    }

    async function runSync(run) {
      guard(run);
      var before = settingsSignature();
      var result = await coordinator.syncNow(run);
      guard(run);
      var mediaResult = await syncMedia(result.document, run);
      guard(run);
      // Write the backup again so it records new Drive copies and restored songs.
      if (mediaResult.idsChanged || mediaResult.downloaded) result = await coordinator.syncNow(run);
      guard(run);
      // Another computer may have deleted a song while this one was uploading it. The list just written
      // says so: take the copy out again now instead of at the next sync.
      if (mediaResult.uploaded) {
        var gone = new Set((result.document && result.document.tombstones || []).map(function (item) { return item.fingerprint; }));
        if (mediaResult.uploadedSongs.some(function (fingerprint) { return gone.has(fingerprint); })) {
          var tidied = await syncMedia(result.document, run);
          mediaResult.deleted += tidied.deleted;
          mediaResult.songs = tidied.songs;
          guard(run);
        }
      }
      var after = settingsSignature();
      auto.signature = after;
      if (eventTarget && typeof eventTarget.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
        eventTarget.dispatchEvent(new CustomEvent('mineradio:google-sync-applied', {
          detail: { settingsChanged: before !== after, downloaded: mediaResult.downloaded, summary: result.summary || null }
        }));
      }
      return Object.assign({}, result, { media: mediaResult });
    }

    // Only one Daily Music tab syncs at a time; the others wait their turn, or stop waiting on sign-out.
    function exclusively(run, work) {
      if (!locks || typeof locks.request !== 'function') return work();
      return Promise.resolve(locks.request(SYNC_LOCK, { signal: run.controller.signal }, work)).catch(function (error) {
        if (!live(run)) throw cancelledError();
        throw error;
      });
    }

    async function syncNow() {
      requireConfigured();
      if (!state.signedIn) {
        var signedOut = new Error('GOOGLE_SYNC_SIGN_IN_REQUIRED');
        signedOut.code = 'GOOGLE_SYNC_SIGN_IN_REQUIRED';
        throw signedOut;
      }
      requireConsent();
      if (auto.running) {
        if (auto.runningSession === session) {
          auto.again = true;
          return auto.running;
        }
        // A run from before the last sign-out is still winding down.
        await auto.running.catch(function () {});
        return syncNow();
      }
      var run = session;
      auto.runningSession = run;
      auto.running = (async function () {
        try {
          var result = await exclusively(run, function () { return runSync(run); });
          guard(run);
          auto.failures = 0;
          var now = Date.now();
          try { if (storage) storage.setItem(LAST_SYNC_KEY, String(now)); } catch (_) {}
          var media = result.media || {};
          publish({
            status: media.quotaFull ? 'quota_full' : 'success',
            error: media.quotaFull ? 'GOOGLE_DRIVE_QUOTA' : '',
            lastSyncAt: now,
            progress: null,
            summary: { songs: media.songs || 0, uploaded: media.uploaded || 0, downloaded: media.downloaded || 0, deleted: media.deleted || 0, pending: media.pending || 0, failed: media.failed || 0 }
          });
          return result;
        } catch (error) {
          if (!live(run)) throw cancelledError();
          var code = error && error.code || '';
          if (code === 'GOOGLE_SYNC_CANCELLED') {
            // The worker has moved on to another session, but its message has not reached this tab yet.
            endSession();
            publish(signedOutState('signed_out'));
            initialize().then(function (next) { if (next.signedIn) requestSync('new-session', 1500); });
            throw error;
          }
          var signedOutNow = code === 'GOOGLE_AUTH_REQUIRED' || code === 'GOOGLE_AUTH_INVALID';
          // Temporary problems (offline, Drive busy) retry on their own.
          if (!signedOutNow && auto.started) {
            var delay = RETRY_DELAYS_MS[Math.min(auto.failures, RETRY_DELAYS_MS.length - 1)];
            auto.failures++;
            if (!auto.again) requestSync('retry', delay);
          }
          publish({
            status: code === 'GOOGLE_SYNC_NETWORK_ERROR' ? 'offline' : code === 'GOOGLE_AUTH_REQUIRED' || code === 'GOOGLE_AUTH_INVALID' ? 'signed_out' : 'error',
            signedIn: code === 'GOOGLE_AUTH_REQUIRED' || code === 'GOOGLE_AUTH_INVALID' ? false : state.signedIn,
            error: code || error.message,
            progress: null
          });
          throw error;
        } finally {
          auto.running = null;
          auto.runningSession = null;
          if (auto.again && live(run)) {
            auto.again = false;
            requestSync('queued', 500);
          }
        }
      })();
      return auto.running;
    }

    // ---- Automatic sync ----
    function requestSync(reason, delay) {
      if (!state.configured || !state.signedIn || !hasConsent()) return false;
      if (auto.timer) timers.clearTimeout(auto.timer);
      auto.timer = timers.setTimeout(function () {
        auto.timer = 0;
        syncNow().catch(function () {});
      }, delay == null ? AUTO_SYNC_DEBOUNCE_MS : delay);
      return true;
    }

    function checkSettings() {
      if (!state.signedIn || auto.running) return;
      var signature = settingsSignature();
      if (signature && signature !== auto.signature) {
        auto.signature = signature;
        requestSync('settings', 1500);
      }
    }

    function startAutoSync() {
      if (auto.started) return false;
      auto.started = true;
      auto.signature = settingsSignature();
      if (eventTarget && typeof eventTarget.addEventListener === 'function') {
        eventTarget.addEventListener('mineradio:local-library-changed', function () { requestSync('library'); });
      }
      if (typeof document !== 'undefined' && document && typeof document.addEventListener === 'function') {
        document.addEventListener('visibilitychange', function () {
          if (document.visibilityState === 'hidden') checkSettings();
          else if (Date.now() - (state.lastSyncAt || 0) > 2 * 60 * 1000) requestSync('focus', 1000);
        });
      }
      auto.poll = timers.setInterval(checkSettings, SETTINGS_POLL_MS);
      auto.pull = timers.setInterval(function () { requestSync('pull', 0); }, PULL_INTERVAL_MS);
      if (state.signedIn) requestSync('startup', 1500);
      return true;
    }

    function stopAutoSync() {
      if (auto.timer) timers.clearTimeout(auto.timer);
      if (auto.poll) timers.clearInterval(auto.poll);
      if (auto.pull) timers.clearInterval(auto.pull);
      auto.timer = 0; auto.poll = 0; auto.pull = 0;
      auto.started = false;
    }

    async function signOut() {
      requireConfigured();
      var finishing = auto.running;
      writeSignedOut(true);
      endSession();
      var run = session;
      publish(signedOutState('signing_out'));
      if (channel) { try { channel.postMessage({ type: 'google:session', signedIn: false }); } catch (_) {} }
      // If the worker cannot be reached, the next start signs out again before anything else.
      await send('google:sign-out').catch(function () {});
      if (finishing) await finishing.catch(function () {});
      if (live(run) && !state.signedIn) publish({ status: 'signed_out', error: '' });
      return snapshot();
    }

    if (channel) channel.onmessage = function (event) { onSessionMessage(event && event.data); };
    if (chromeApi.runtime.onMessage && typeof chromeApi.runtime.onMessage.addListener === 'function') {
      chromeApi.runtime.onMessage.addListener(function (message, sender) {
        // Only the worker: messages from tabs carry the tab they came from.
        if (sender && (sender.tab || sender.id && chromeApi.runtime.id && sender.id !== chromeApi.runtime.id)) return;
        onSessionMessage(message);
      });
    }

    function subscribe(listener) {
      if (typeof listener !== 'function') return function () {};
      listeners.add(listener);
      listener(snapshot());
      return function () { listeners.delete(listener); };
    }

    return Object.freeze({
      initialize: initialize,
      signIn: signIn,
      syncNow: syncNow,
      requestSync: requestSync,
      startAutoSync: startAutoSync,
      stopAutoSync: stopAutoSync,
      signOut: signOut,
      getState: snapshot,
      subscribe: subscribe
    });
  }

  return Object.freeze({ create: create, LAST_SYNC_KEY: LAST_SYNC_KEY, SIGNED_OUT_KEY: SIGNED_OUT_KEY });
});
