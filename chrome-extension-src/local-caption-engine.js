(function (root, factory) {
  var api = factory(root || {});
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.MineRadioCaptionEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  var TARGET_SAMPLE_RATE = 16000;
  var DEFAULT_MAX_DURATION_SECONDS = 20 * 60;

  function errorCode(error, fallback) {
    var message = String(error && error.message || error || fallback || 'CAPTION_TRANSCRIPTION_FAILED');
    return message.slice(0, 300);
  }

  function create(options) {
    options = options || {};
    var core = options.core;
    if (!core) throw new Error('CAPTION_CORE_REQUIRED');
    if (typeof options.resolveAudio !== 'function') throw new Error('CAPTION_AUDIO_RESOLVER_REQUIRED');

    var WorkerConstructor = options.Worker || root.Worker;
    var AudioContextConstructor = options.AudioContext || root.AudioContext || root.webkitAudioContext;
    var OfflineAudioContextConstructor = options.OfflineAudioContext || root.OfflineAudioContext || root.webkitOfflineAudioContext;
    var maxDurationSeconds = Math.max(1, Number(options.maxDurationSeconds) || DEFAULT_MAX_DURATION_SECONDS);
    var emit = typeof options.emit === 'function' ? options.emit : function () {};
    var worker = null;
    var activeJob = null;
    var nextJobId = 1;
    var disposed = false;

    async function prepareAudio(blob) {
      if (!blob || typeof blob.arrayBuffer !== 'function') throw new Error('CAPTION_AUDIO_UNAVAILABLE');
      if (!AudioContextConstructor || !OfflineAudioContextConstructor) throw new Error('CAPTION_AUDIO_CONTEXT_UNAVAILABLE');
      var context = new AudioContextConstructor();
      try {
        var sourceBytes = await blob.arrayBuffer();
        var decoded = await context.decodeAudioData(sourceBytes.slice(0));
        var duration = Math.max(0, Number(decoded && decoded.duration) || 0);
        if (duration > maxDurationSeconds) throw new Error('CAPTION_TRACK_TOO_LONG');
        if (!decoded || !decoded.length || !decoded.numberOfChannels) throw new Error('CAPTION_AUDIO_EMPTY');

        var mono = context.createBuffer(1, decoded.length, decoded.sampleRate);
        var mixed = mono.getChannelData(0);
        for (var channel = 0; channel < decoded.numberOfChannels; channel += 1) {
          var channelData = decoded.getChannelData(channel);
          for (var frame = 0; frame < decoded.length; frame += 1) {
            mixed[frame] += Number(channelData[frame] || 0) / decoded.numberOfChannels;
          }
        }

        var outputFrames = Math.max(1, Math.ceil(duration * TARGET_SAMPLE_RATE));
        var offline = new OfflineAudioContextConstructor(1, outputFrames, TARGET_SAMPLE_RATE);
        var source = offline.createBufferSource();
        source.buffer = mono;
        source.connect(offline.destination);
        source.start();
        var rendered = await offline.startRendering();
        return {
          audio: new Float32Array(rendered.getChannelData(0)),
          duration: duration
        };
      } finally {
        if (context && typeof context.close === 'function') {
          try { await context.close(); } catch (_) {}
        }
      }
    }

    function makeResult(job, values) {
      return Object.assign({
        ok: false,
        status: 'error',
        localFileId: job.localFileId,
        generation: job.generation,
        lyric: '',
        lyricSource: 'transcribed',
        language: job.language || '',
        progress: 0,
        modelVersion: options.modelVersion || ''
      }, values || {});
    }

    function finishJob(job, result) {
      if (activeJob !== job || job.finished) return;
      job.finished = true;
      activeJob = null;
      job.resolve(result);
    }

    function terminateWorker() {
      if (!worker) return;
      try { worker.terminate(); } catch (_) {}
      worker = null;
    }

    function cancel(reason) {
      var job = activeJob;
      if (!job) return false;
      activeJob = null;
      job.finished = true;
      if (job.started) terminateWorker();
      job.resolve(makeResult(job, {
        ok: false,
        status: 'cancelled',
        error: String(reason || 'CAPTION_CANCELLED')
      }));
      return true;
    }

    function handleWorkerMessage(event) {
      var message = event && event.data || {};
      var job = activeJob;
      if (!job || job.finished || message.jobId !== job.jobId) return;

      if (message.type === 'language') {
        job.language = message.language || job.language;
        return;
      }
      if (message.type === 'model-progress' || message.type === 'backend-fallback') {
        emit(makeResult(job, {
          ok: true,
          status: 'model-loading',
          progress: job.progress,
          modelProgress: message.progress || null,
          backend: message.device || message.to || ''
        }));
        return;
      }
      if (message.type === 'segments') {
        job.language = message.language || job.language;
        job.progress = Math.max(job.progress, Math.min(1, Number(message.progress) || 0));
        var normalized = core.normalizeSegments(message.chunks, job.duration);
        job.segments = core.mergeSegments(job.segments, normalized);
        emit(makeResult(job, {
          ok: true,
          status: 'working',
          language: job.language,
          progress: job.progress,
          segments: job.segments,
          lyric: core.segmentsToLrc(job.segments)
        }));
        return;
      }
      if (message.type === 'complete') {
        job.language = message.language || job.language;
        if (Array.isArray(message.chunks) && message.chunks.length) {
          job.segments = core.mergeSegments(job.segments, core.normalizeSegments(message.chunks, job.duration));
        }
        var lyric = core.segmentsToLrc(job.segments);
        var complete = makeResult(job, {
          ok: true,
          status: lyric ? 'complete' : 'no-vocals',
          language: job.language,
          progress: 1,
          segments: job.segments,
          lyric: lyric
        });
        emit(complete);
        finishJob(job, complete);
        return;
      }
      if (message.type === 'error') {
        finishJob(job, makeResult(job, { error: errorCode(message.error) }));
      }
    }

    function handleWorkerError(event) {
      var job = activeJob;
      if (!job || job.finished) return;
      terminateWorker();
      finishJob(job, makeResult(job, { error: errorCode(event && event.message) }));
    }

    function getWorker() {
      if (worker) return worker;
      if (!WorkerConstructor) throw new Error('CAPTION_WORKER_UNAVAILABLE');
      worker = new WorkerConstructor(options.workerUrl, { type: 'module', name: 'mineradio-local-captions' });
      worker.onmessage = handleWorkerMessage;
      worker.onerror = handleWorkerError;
      return worker;
    }

    function request(localFileId, requestOptions) {
      requestOptions = requestOptions || {};
      if (disposed) return Promise.resolve({ ok: false, status: 'error', localFileId: localFileId, error: 'CAPTION_ENGINE_DISPOSED' });
      var wanted = String(localFileId || '').replace(/^local:/, '');
      // The same song again, on repeat or started over: keep the work already done and answer both.
      if (activeJob && !activeJob.finished && activeJob.localFileId === wanted) {
        activeJob.generation = requestOptions.generation;
        return activeJob.promise;
      }
      cancel('CAPTION_REPLACED_BY_CURRENT_TRACK');
      var job = {
        jobId: 'caption-' + Date.now().toString(36) + '-' + nextJobId++,
        localFileId: wanted,
        generation: requestOptions.generation,
        duration: Math.max(0, Number(requestOptions.track && requestOptions.track.duration) || 0),
        language: '',
        progress: 0,
        segments: [],
        started: false,
        finished: false,
        resolve: null
      };
      var promise = new Promise(function (resolve) { job.resolve = resolve; });
      job.promise = promise;
      activeJob = job;

      Promise.resolve().then(async function () {
        try {
          var blob = await options.resolveAudio(job.localFileId);
          var prepared = await prepareAudio(blob);
          if (activeJob !== job || job.finished) return;
          var audio = prepared.audio;
          if (!job.duration) job.duration = prepared.duration || audio.length / TARGET_SAMPLE_RATE;
          var captionWorker = getWorker();
          job.started = true;
          captionWorker.postMessage({
            type: 'transcribe',
            jobId: job.jobId,
            localFileId: job.localFileId,
            generation: job.generation,
            duration: job.duration,
            audio: audio
          }, [audio.buffer]);
        } catch (error) {
          if (activeJob !== job || job.finished) return;
          finishJob(job, makeResult(job, { error: errorCode(error) }));
        }
      });

      return promise;
    }

    function dispose() {
      if (disposed) return;
      disposed = true;
      cancel('CAPTION_ENGINE_DISPOSED');
      terminateWorker();
    }

    return { request: request, cancel: cancel, dispose: dispose };
  }

  return { create: create };
});
