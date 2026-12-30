import { LogLevel, env, pipeline } from '@huggingface/transformers';
import { detectSupportedWhisperLanguage } from './language-detection.mjs';
import { runWithBackendFallback } from './backend-fallback.mjs';

env.allowRemoteModels = false;
env.allowLocalModels = true;
// The model is in the package, so there is nothing to cache, and its size notice is not useful.
env.useBrowserCache = false;
env.logLevel = LogLevel.ERROR;
env.localModelPath = new URL('./caption-assets/model/', self.location.href).href;
env.backends.onnx.wasm.wasmPaths = new URL('./caption-assets/wasm/', self.location.href).href;
env.backends.onnx.wasm.numThreads = 1;

const MODEL_ID = 'onnx-community/whisper-tiny';
const SAMPLE_RATE = 16000;
const CHUNK_SECONDS = 30;
const STRIDE_SECONDS = 5;
const transcribers = new Map();
let loadingJobId = '';

function post(type, jobId, payload) {
  self.postMessage(Object.assign({ type, jobId }, payload || {}));
}

function getTranscriber(device) {
  if (!transcribers.has(device)) {
    const promise = pipeline('automatic-speech-recognition', MODEL_ID, {
      device,
      dtype: device === 'webgpu' ? 'fp16' : 'q8',
      // The q8 decoder fails to load with ONNX Runtime's extended graph optimizations.
      session_options: device === 'webgpu' ? {} : { graphOptimizationLevel: 'basic' },
      progress_callback(progress) {
        post('model-progress', loadingJobId, { progress, device });
      },
    }).catch((error) => {
      transcribers.delete(device);
      throw error;
    });
    transcribers.set(device, promise);
  }
  return transcribers.get(device);
}

async function selectTranscriber(jobId, device) {
  loadingJobId = jobId;
  try {
    return { transcriber: await getTranscriber(device), device };
  } finally {
    loadingJobId = '';
  }
}

async function transcribeWithDevice(message, audio, device) {
  const selected = await selectTranscriber(message.jobId, device);
  const detectionAudio = audio.subarray(0, Math.min(audio.length, SAMPLE_RATE * 15));
  const detectedLanguage = await detectSupportedWhisperLanguage(selected.transcriber, detectionAudio);
  post('language', message.jobId, { language: detectedLanguage, device: selected.device });
  const chunkSamples = CHUNK_SECONDS * SAMPLE_RATE;
  const strideSamples = STRIDE_SECONDS * SAMPLE_RATE;
  const stepSamples = chunkSamples - strideSamples;
  const chunks = [];

  for (let offset = 0; offset < audio.length; offset += stepSamples) {
    const audioChunk = audio.subarray(offset, Math.min(audio.length, offset + chunkSamples));
    const result = await selected.transcriber(audioChunk, {
      return_timestamps: true,
      language: detectedLanguage,
      task: 'transcribe',
    });
    const shifted = (result.chunks || []).map((chunk) => {
      const timestamp = Array.isArray(chunk.timestamp) ? chunk.timestamp : [0, 0];
      const shift = offset / SAMPLE_RATE;
      return {
        text: chunk.text,
        timestamp: [Number(timestamp[0] || 0) + shift, Number(timestamp[1] || timestamp[0] || 0) + shift],
      };
    });
    chunks.push(...shifted);
    post('segments', message.jobId, {
      chunks: shifted,
      language: detectedLanguage,
      device: selected.device,
      progress: Math.min(1, (offset + audioChunk.length) / audio.length),
    });
  }

  post('complete', message.jobId, { chunks, language: detectedLanguage, device: selected.device, progress: 1 });
  return { chunks, language: detectedLanguage, device: selected.device };
}

async function transcribe(message) {
  const audio = message.audio instanceof Float32Array
    ? message.audio
    : new Float32Array(message.audio || 0);
  if (!audio.length) throw new Error('CAPTION_AUDIO_EMPTY');
  return runWithBackendFallback({
    run(device) { return transcribeWithDevice(message, audio, device); },
    onFallback(details) { post('backend-fallback', message.jobId, details); },
  });
}

self.onmessage = function onCaptionWorkerMessage(event) {
  const message = event.data || {};
  if (message.type !== 'transcribe') return;
  transcribe(message).catch((error) => {
    post('error', message.jobId, {
      error: String(error && error.message || error || 'CAPTION_TRANSCRIPTION_FAILED'),
    });
  });
};
