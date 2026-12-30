'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const core = require('../chrome-extension-src/local-caption-core.js');
const captionEngine = require('../chrome-extension-src/local-caption-engine.js');

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

async function waitForWorker(instances, index) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (instances[index]) return instances[index];
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw new Error(`worker ${index} was not created`);
}

function createAudioFakes(decoded) {
  const observations = { offline: [], mixed: null, closeCount: 0 };

  class FakeAudioContext {
    async decodeAudioData(buffer) {
      assert.notEqual(buffer, decoded.inputBuffer, 'decode receives a defensive copy');
      return decoded;
    }
    createBuffer(channels, length, sampleRate) {
      assert.equal(channels, 1);
      const data = new Float32Array(length);
      observations.mixed = data;
      return {
        sampleRate,
        getChannelData(channel) { assert.equal(channel, 0); return data; },
      };
    }
    async close() { observations.closeCount += 1; }
  }

  class FakeOfflineAudioContext {
    constructor(channels, frames, sampleRate) {
      observations.offline.push({ channels, frames, sampleRate });
      this.destination = {};
    }
    createBufferSource() {
      const source = {
        buffer: null,
        connect(destination) { assert.ok(destination); },
        start() { source.started = true; },
      };
      this.source = source;
      return source;
    }
    async startRendering() {
      assert.equal(this.source.started, true);
      return { getChannelData() { return new Float32Array([0.5, 0.25, -0.25]); } };
    }
  }

  return { FakeAudioContext, FakeOfflineAudioContext, observations };
}

function createWorkerFake() {
  const instances = [];
  class FakeWorker {
    constructor(url, options) {
      this.url = url;
      this.options = options;
      this.posted = deferred();
      this.terminated = false;
      instances.push(this);
    }
    postMessage(message, transfer) {
      this.message = message;
      this.transfer = transfer;
      this.posted.resolve(message);
    }
    dispatch(data) { this.onmessage({ data }); }
    terminate() { this.terminated = true; }
  }
  return { FakeWorker, instances };
}

test('down-mixes and resamples a copy while emitting merged progressive captions', async () => {
  const inputBuffer = new ArrayBuffer(8);
  const decoded = {
    inputBuffer,
    duration: 2,
    length: 2,
    sampleRate: 48000,
    numberOfChannels: 2,
    getChannelData(channel) {
      return channel === 0 ? new Float32Array([1, 3]) : new Float32Array([3, 5]);
    },
  };
  const audioFakes = createAudioFakes(decoded);
  const workerFake = createWorkerFake();
  const emitted = [];
  const playback = { src: 'blob:playing-track', currentTime: 12.5 };
  const engine = captionEngine.create({
    workerUrl: 'caption-worker.js',
    core,
    Worker: workerFake.FakeWorker,
    AudioContext: audioFakes.FakeAudioContext,
    OfflineAudioContext: audioFakes.FakeOfflineAudioContext,
    resolveAudio: async () => ({ async arrayBuffer() { return inputBuffer; } }),
    emit(result) { emitted.push(result); },
    modelVersion: 'model-a',
  });

  const resultPromise = engine.request('track-a', { generation: 7 });
  const worker = await waitForWorker(workerFake.instances, 0);
  const message = await worker.posted.promise;
  assert.equal(message.type, 'transcribe');
  assert.equal(message.audio.length, 3);
  assert.deepEqual(Array.from(message.audio), [0.5, 0.25, -0.25]);
  assert.deepEqual(Array.from(audioFakes.observations.mixed), [2, 4]);
  assert.deepEqual(audioFakes.observations.offline, [{ channels: 1, frames: 32000, sampleRate: 16000 }]);
  assert.deepEqual(worker.transfer, [message.audio.buffer]);

  worker.dispatch({
    type: 'segments',
    jobId: message.jobId,
    chunks: [{ timestamp: [0, 1], text: ' Hello ' }],
    language: 'en',
    progress: 0.5,
  });
  worker.dispatch({
    type: 'segments',
    jobId: message.jobId,
    chunks: [
      { timestamp: [0.4, 1.1], text: 'hello' },
      { timestamp: [1.5, 2], text: 'captions' },
    ],
    language: 'en',
    progress: 1,
  });
  worker.dispatch({
    type: 'complete',
    jobId: message.jobId,
    chunks: [],
    language: 'en',
    progress: 1,
  });

  const result = await resultPromise;
  assert.equal(result.status, 'complete');
  assert.equal(result.lyric, '[00:00.000]Hello\n[00:01.500]captions');
  assert.equal(result.language, 'en');
  assert.equal(emitted.at(-1).lyric, result.lyric);
  assert.equal(audioFakes.observations.closeCount, 1);
  assert.deepEqual(playback, { src: 'blob:playing-track', currentTime: 12.5 });
});

test('a new current-track request cancels the old job and ignores its stale messages', async () => {
  const inputBuffer = new ArrayBuffer(4);
  const decoded = {
    inputBuffer,
    duration: 1,
    length: 1,
    sampleRate: 16000,
    numberOfChannels: 1,
    getChannelData() { return new Float32Array([0.2]); },
  };
  const audioFakes = createAudioFakes(decoded);
  const workerFake = createWorkerFake();
  const emitted = [];
  const engine = captionEngine.create({
    workerUrl: 'caption-worker.js',
    core,
    Worker: workerFake.FakeWorker,
    AudioContext: audioFakes.FakeAudioContext,
    OfflineAudioContext: audioFakes.FakeOfflineAudioContext,
    resolveAudio: async () => ({ async arrayBuffer() { return inputBuffer; } }),
    emit(result) { emitted.push(result); },
    modelVersion: 'model-a',
  });

  const firstPromise = engine.request('track-a', { generation: 1 });
  const firstWorker = await waitForWorker(workerFake.instances, 0);
  const firstMessage = await firstWorker.posted.promise;
  const secondPromise = engine.request('track-b', { generation: 2 });
  const firstResult = await firstPromise;
  assert.equal(firstResult.status, 'cancelled');
  assert.equal(firstWorker.terminated, true);

  const secondWorker = await waitForWorker(workerFake.instances, 1);
  const secondMessage = await secondWorker.posted.promise;
  firstWorker.dispatch({ type: 'segments', jobId: firstMessage.jobId, chunks: [{ timestamp: [0, 1], text: 'stale' }] });
  secondWorker.dispatch({ type: 'complete', jobId: secondMessage.jobId, chunks: [{ timestamp: [0, 1], text: 'current' }], language: 'en' });

  const secondResult = await secondPromise;
  assert.equal(secondResult.lyric, '[00:00.000]current');
  assert.equal(emitted.some((item) => item.lyric && item.lyric.includes('stale')), false);
});

test('the same song on repeat joins the captions already being made', async () => {
  const inputBuffer = new ArrayBuffer(4);
  const decoded = {
    inputBuffer,
    duration: 1,
    length: 1,
    sampleRate: 16000,
    numberOfChannels: 1,
    getChannelData() { return new Float32Array([0.2]); },
  };
  const audioFakes = createAudioFakes(decoded);
  const workerFake = createWorkerFake();
  const emitted = [];
  const engine = captionEngine.create({
    workerUrl: 'caption-worker.js',
    core,
    Worker: workerFake.FakeWorker,
    AudioContext: audioFakes.FakeAudioContext,
    OfflineAudioContext: audioFakes.FakeOfflineAudioContext,
    resolveAudio: async () => ({ async arrayBuffer() { return inputBuffer; } }),
    emit(result) { emitted.push(result); },
    modelVersion: 'model-a',
  });

  const firstPromise = engine.request('local:track-a', { generation: 1 });
  const worker = await waitForWorker(workerFake.instances, 0);
  const message = await worker.posted.promise;
  const again = engine.request('track-a', { generation: 2 });
  assert.notEqual(worker.terminated, true);
  worker.dispatch({ type: 'segments', jobId: message.jobId, chunks: [{ timestamp: [0, 1], text: 'kept' }], progress: 0.5 });
  worker.dispatch({ type: 'complete', jobId: message.jobId, chunks: [], language: 'en' });
  const [first, second] = await Promise.all([firstPromise, again]);
  assert.equal(second.status, 'complete');
  assert.equal(second.generation, 2, 'the result belongs to the newest play');
  assert.equal(first.generation, 2, 'so the earlier play ignores it');
  assert.equal(second.lyric, '[00:00.000]kept');
  assert.equal(workerFake.instances.length, 1);
});

test('rejects overlong audio before creating a transcription worker', async () => {
  const inputBuffer = new ArrayBuffer(4);
  const decoded = {
    inputBuffer,
    duration: 1201,
    length: 1,
    sampleRate: 16000,
    numberOfChannels: 1,
    getChannelData() { return new Float32Array([0]); },
  };
  const audioFakes = createAudioFakes(decoded);
  const workerFake = createWorkerFake();
  const engine = captionEngine.create({
    workerUrl: 'caption-worker.js',
    core,
    Worker: workerFake.FakeWorker,
    AudioContext: audioFakes.FakeAudioContext,
    OfflineAudioContext: audioFakes.FakeOfflineAudioContext,
    resolveAudio: async () => ({ async arrayBuffer() { return inputBuffer; } }),
    emit() {},
  });

  const result = await engine.request('track-long', { generation: 3 });

  assert.equal(result.status, 'error');
  assert.equal(result.error, 'CAPTION_TRACK_TOO_LONG');
  assert.equal(workerFake.instances.length, 0);
  assert.equal(audioFakes.observations.closeCount, 1);
});
