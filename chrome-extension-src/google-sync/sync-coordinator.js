(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.MineRadioGoogleSyncCoordinator = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function required(options, name) {
    if (typeof options[name] !== 'function') throw new Error('GOOGLE_SYNC_' + name.toUpperCase() + '_REQUIRED');
    return options[name];
  }

  function create(options) {
    options = options || {};
    var schema = options.schema;
    var merge = options.merge;
    if (!schema || !merge) throw new Error('GOOGLE_SYNC_CORE_REQUIRED');
    var getLocalDocument = required(options, 'getLocalDocument');
    var readRemote = required(options, 'readRemote');
    var createBackup = required(options, 'createBackup');
    var applyDocument = required(options, 'applyDocument');
    var restoreBackup = required(options, 'restoreBackup');
    var writeRemote = required(options, 'writeRemote');
    // Throws once the account has been signed out.
    var guard = typeof options.guard === 'function' ? options.guard : function () {};
    var onPhase = typeof options.onPhase === 'function' ? options.onPhase : function () {};
    var running = null;

    async function execute(context) {
      guard(context);
      onPhase('reading', context);
      var local = schema.validateSyncDocument(await getLocalDocument());
      guard(context);
      var remoteEnvelope = await readRemote(context);
      guard(context);
      remoteEnvelope = remoteEnvelope && typeof remoteEnvelope === 'object' ? remoteEnvelope : {};
      onPhase('merging', context);
      var merged = remoteEnvelope.document
        ? merge.mergeSyncDocuments(local, schema.validateSyncDocument(remoteEnvelope.document))
        : { document: local, summary: { createdRemote: true } };
      var backupId = await createBackup(local);
      guard(context);
      try {
        onPhase('applying', context);
        await applyDocument(merged.document, { autoplay: false, reason: 'google-sync' });
      } catch (error) {
        await restoreBackup(backupId);
        throw error;
      }
      var written;
      try {
        guard(context);
        onPhase('writing', context);
        written = await writeRemote(merged.document, String(remoteEnvelope.fileId || ''), context);
        guard(context);
      } catch (error) {
        error.localApplied = true;
        error.backupId = backupId;
        throw error;
      }
      return {
        ok: true,
        document: merged.document,
        summary: merged.summary,
        backupId: backupId,
        fileId: String(written && written.fileId || remoteEnvelope.fileId || '')
      };
    }

    function syncNow(context) {
      if (running) return running;
      running = execute(context).finally(function () { running = null; });
      return running;
    }

    return Object.freeze({ syncNow: syncNow });
  }

  return Object.freeze({ create: create });
});
