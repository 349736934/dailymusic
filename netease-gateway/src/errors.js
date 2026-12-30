export class GatewayError extends Error {
  constructor(code, status, message, retryable = false) {
    super(`${code}: ${message}`);
    this.name = 'GatewayError';
    this.code = code;
    this.status = status;
    this.publicMessage = message;
    this.retryable = retryable === true;
  }
}

export function gatewayError(code, status, message, retryable = false) {
  return new GatewayError(code, status, message, retryable);
}

