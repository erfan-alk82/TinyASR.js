import { openMicrophone } from './audio/capture.js';
import { DEFAULT_LIMITS, decodeInput } from './audio/decode.js';
import { loadWasm, withScriptUrl } from './assets.js';
import { getCapabilities } from './capabilities.js';
import { TinyASRError, abortable, throwIfAborted, toTinyASRError } from './errors.js';
import workerSource from './generated/worker-source.js';
import workletSource from './generated/worklet-source.js';
import { loadManifest, resolveModel } from './models/manifest.js';
import { startSession } from './session.js';
import type {
  EngineInfo,
  Limits,
  Options,
  PCM,
  Session,
  StreamOptions,
  TinyASR,
  TranscribeOptions,
  Transcript,
} from './types.js';
import { WorkerClient, createWorker } from './worker/client.js';

const disposedError = () => new TinyASRError('DISPOSED', 'This engine was disposed');

class WorkerEngine implements TinyASR {
  readonly info: EngineInfo;
  readonly #client: WorkerClient;
  readonly #options: Options;
  readonly #limits: Required<Limits>;
  /** Aborts the job in progress; undefined while the engine is free. */
  #job: AbortController | undefined;
  #isDisposed = false;

  constructor(client: WorkerClient, info: EngineInfo, options: Options) {
    this.#client = client;
    this.info = info;
    this.#options = options;
    this.#limits = { ...DEFAULT_LIMITS, ...options.limits };
  }

  async transcribe(
    input: Blob | AudioBuffer | PCM,
    { signal }: TranscribeOptions = {},
  ): Promise<Transcript> {
    const job = this.#claim(signal);
    try {
      const { samples, sampleRate } = await abortable(decodeInput(input, this.#limits), job.signal);
      // The copy is moved to the worker; the caller keeps its own samples.
      const copy = samples.slice();
      return await this.#client.transcribe(copy, sampleRate, this.#options.onProgress, job.signal);
    } catch (error) {
      throw this.#isDisposed ? disposedError() : error;
    } finally {
      job.release();
    }
  }

  async startMicrophone(options: StreamOptions = {}): Promise<Session> {
    const job = this.#claim(options.signal);
    try {
      const capture = await withScriptUrl(this.#options.workletUrl, workletSource, (url) =>
        openMicrophone(url, job.signal),
      );
      if (this.#client.failure) {
        capture.release();
        throw this.#client.failure;
      }
      return startSession(this.#client, capture, { ...options, signal: job.signal }, job.release);
    } catch (error) {
      job.release();
      throw this.#isDisposed ? disposedError() : error;
    }
  }

  async dispose(): Promise<void> {
    this.#isDisposed = true;
    this.#client.terminate(disposedError());
    // Work that has not reached the worker yet: decoding, or waiting for the microphone.
    this.#job?.abort();
  }

  /** Reserves the engine. The returned signal aborts with the caller's signal or on dispose. */
  #claim(signal: AbortSignal | undefined): { signal: AbortSignal; release: () => void } {
    if (this.#isDisposed) throw disposedError();
    if (this.#client.failure) throw this.#client.failure;
    throwIfAborted(signal);
    if (this.#job) {
      throw new TinyASRError('BUSY', 'Finish or cancel the current recognition first');
    }
    const job = new AbortController();
    const abort = () => job.abort();
    signal?.addEventListener('abort', abort, { once: true });
    this.#job = job;
    return {
      signal: job.signal,
      release: () => {
        signal?.removeEventListener('abort', abort);
        if (this.#job === job) this.#job = undefined;
      },
    };
  }
}

function assertSupported(): void {
  const { supported, simd, worker, secureContext } = getCapabilities();
  if (supported) return;
  const missing = [
    !secureContext && 'a secure context (HTTPS or localhost)',
    !worker && 'Web Workers',
    !simd && 'WebAssembly SIMD',
  ].filter(Boolean);
  throw new TinyASRError(
    'UNSUPPORTED_BROWSER',
    `Speech recognition needs ${missing.join(', ') || 'DecompressionStream'}`,
  );
}

/** Downloads (or reuses) the model for a language and starts an engine in its own worker. */
export async function createTinyASR(options: Options): Promise<TinyASR> {
  const { signal, onProgress } = options;
  throwIfAborted(signal);
  assertSupported();
  const manifest = await loadManifest(options.manifestUrl, signal);
  const model = resolveModel(manifest, options.language, options.model);
  const { wasm, runtime } = await loadWasm(options);
  throwIfAborted(signal);

  const client = await withScriptUrl(
    options.workerUrl,
    workerSource,
    (url) => new WorkerClient(createWorker(url)),
  );
  try {
    const { id: modelId, language, asr, vad } = model;
    const config = { modelId, language, asr, vad, cache: options.cache ?? true, wasm, runtime };
    const info = await client.init(config, onProgress, signal);
    return new WorkerEngine(client, info, options);
  } catch (error) {
    const typed = toTinyASRError(error, 'WORKER_FAILED');
    client.terminate(typed);
    throw typed;
  }
}
