function recoverable(error) {
  if (!error) return true;
  if (error.name === 'AbortError') return false;
  const code = String(error.code || error.message || '').toUpperCase();
  return !/CANCEL|ABORT|STALE_JOB/.test(code);
}

export async function runWithBackendFallback(options = {}) {
  if (typeof options.run !== 'function') throw new Error('CAPTION_BACKEND_RUN_REQUIRED');
  const primaryDevice = options.primaryDevice || 'webgpu';
  const fallbackDevice = options.fallbackDevice || 'wasm';
  try {
    return await options.run(primaryDevice);
  } catch (error) {
    if (primaryDevice !== 'webgpu' || fallbackDevice === primaryDevice || !recoverable(error)) throw error;
    if (typeof options.onFallback === 'function') {
      options.onFallback({
        from: primaryDevice,
        to: fallbackDevice,
        error: String(error && error.message || error || 'CAPTION_BACKEND_FAILED'),
      });
    }
    return options.run(fallbackDevice);
  }
}

export const isRecoverableBackendError = recoverable;
