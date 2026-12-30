export type ErrorCode =
  | 'UNSUPPORTED_BROWSER'
  | 'INVALID_ARGUMENT'
  | 'MODEL_DOWNLOAD_FAILED'
  | 'MODEL_INTEGRITY_FAILED'
  | 'MODEL_INCOMPATIBLE'
  | 'MIC_PERMISSION_DENIED'
  | 'MIC_UNAVAILABLE'
  | 'AUDIO_DECODE_FAILED'
  | 'AUDIO_TOO_LARGE'
  | 'AUDIO_OVERRUN'
  | 'BUSY'
  | 'ABORTED'
  | 'WORKER_FAILED'
  | 'DISPOSED';

/** Errors after which the same engine, or a retry of the same call, cannot succeed. */
const TERMINAL: ReadonlySet<ErrorCode> = new Set([
  'UNSUPPORTED_BROWSER',
  'MODEL_INCOMPATIBLE',
  'WORKER_FAILED',
  'DISPOSED',
]);

export class TinyASRError extends Error {
  override readonly name = 'TinyASRError';
  readonly code: ErrorCode;
  /** Whether trying again, possibly with other input, can succeed without a new engine. */
  readonly recoverable: boolean;

  constructor(code: ErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.code = code;
    this.recoverable = !TERMINAL.has(code);
  }
}

export interface SerializedError {
  code: ErrorCode;
  message: string;
}

/** Wraps anything thrown in a typed error. Typed errors pass through unchanged. */
export function toTinyASRError(error: unknown, fallback: ErrorCode): TinyASRError {
  if (error instanceof TinyASRError) return error;
  const message = error instanceof Error ? error.message : String(error);
  return new TinyASRError(fallback, message, { cause: error });
}

export function serializeError(error: unknown): SerializedError {
  const { code, message } = toTinyASRError(error, 'WORKER_FAILED');
  return { code, message };
}

export const aborted = (): TinyASRError => new TinyASRError('ABORTED', 'The operation was aborted');

export function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw aborted();
}

/**
 * Rejects as soon as `signal` aborts, even if `promise` never settles. A result that arrives later
 * goes to `onLate`, to be released.
 */
export function abortable<T>(
  promise: Promise<T>,
  signal: AbortSignal | undefined,
  onLate?: (value: T) => void,
): Promise<T> {
  if (!signal) return promise;
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(aborted());
    if (signal.aborted) abort();
    signal.addEventListener('abort', abort, { once: true });
    promise
      .then((value) => {
        if (signal.aborted) onLate?.(value);
        else resolve(value);
      }, reject)
      .finally(() => signal.removeEventListener('abort', abort));
  });
}
