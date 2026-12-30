import { gatewayError } from './errors.js';

function retryable(error) {
  return error?.code === 'UPSTREAM_TIMEOUT' || [429, 502, 503, 504].includes(Number(error?.status));
}

export function createRequestController(options = {}) {
  const sleep = typeof options.sleep === 'function'
    ? options.sleep
    : (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));
  const inFlight = new Map();

  async function attempt(operation, timeoutMs, attemptNumber) {
    const abortController = new AbortController();
    const timeoutError = gatewayError('UPSTREAM_TIMEOUT', 504, 'The upstream request timed out', true);
    let timer;
    const timeoutPromise = new Promise((_resolve, reject) => {
      timer = setTimeout(() => {
        abortController.abort(timeoutError);
        reject(timeoutError);
      }, timeoutMs);
    });
    try {
      let operationPromise;
      try {
        operationPromise = Promise.resolve(operation({ signal: abortController.signal, attempt: attemptNumber }));
      } catch (error) {
        operationPromise = Promise.reject(error);
      }
      return await Promise.race([
        operationPromise,
        timeoutPromise,
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function execute(operation, runOptions) {
    const idempotent = runOptions.idempotent === true;
    const maxRetries = idempotent ? Math.max(0, Math.min(2, Math.floor(Number(runOptions.maxRetries) || 0))) : 0;
    const baseDelayMs = Math.max(1, Math.floor(Number(runOptions.baseDelayMs) || 100));
    const timeoutMs = Math.max(1, Math.floor(Number(runOptions.timeoutMs) || 10_000));
    for (let attemptNumber = 0; ; attemptNumber += 1) {
      try {
        return await attempt(operation, timeoutMs, attemptNumber);
      } catch (error) {
        if (attemptNumber >= maxRetries || !retryable(error)) throw error;
        await sleep(baseDelayMs * (2 ** attemptNumber));
      }
    }
  }

  function run(key, operation, runOptions = {}) {
    const requestKey = String(key || '');
    if (runOptions.idempotent === true && inFlight.has(requestKey)) return inFlight.get(requestKey);
    const task = execute(operation, runOptions);
    if (runOptions.idempotent !== true) return task;
    const shared = task.finally(() => {
      if (inFlight.get(requestKey) === shared) inFlight.delete(requestKey);
    });
    inFlight.set(requestKey, shared);
    return shared;
  }

  return Object.freeze({ run });
}
