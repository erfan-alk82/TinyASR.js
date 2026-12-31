import { TinyASRError, aborted, toTinyASRError } from '../errors.js';
import type { DetectedLanguage, EngineInfo, Progress, Segment, Transcript } from '../types.js';
import { PROTOCOL_VERSION } from './protocol.js';
import type { Command, DetectConfig, InitConfig, WorkerEvent } from './protocol.js';

interface JobHandlers {
  onEvent: (event: WorkerEvent) => void;
  onFailure: (error: TinyASRError) => void;
}

export interface RequestOptions {
  onProgress?: ((progress: Progress) => void) | undefined;
  onSegment?: ((segment: Segment) => void) | undefined;
  signal?: AbortSignal | undefined;
}

export interface LiveHandlers {
  onAck: (samples: number) => void;
  onPartial: (segment: Segment) => void;
  onFinal: (segment: Segment) => void;
  onFailure: (error: TinyASRError) => void;
}

export interface LiveJob {
  send(samples: Float32Array<ArrayBuffer>): void;
  stop(): Promise<Transcript>;
  cancel(): void;
}

/** The page's side of the protocol. Events of finished or cancelled jobs are ignored. */
export class WorkerClient {
  readonly #worker: Worker;
  readonly #jobs = new Map<number, JobHandlers>();
  #nextId = 1;
  #failure: TinyASRError | undefined;

  constructor(worker: Worker) {
    this.#worker = worker;
    worker.onmessage = ({ data }: MessageEvent<WorkerEvent>) => this.#receive(data);
    worker.onerror = (event) => {
      event.preventDefault?.();
      this.terminate(
        new TinyASRError('WORKER_FAILED', event.message || 'The worker could not start'),
      );
    };
    worker.onmessageerror = () =>
      this.terminate(new TinyASRError('WORKER_FAILED', 'The worker sent an unreadable message'));
  }

  /** Why the worker is gone, or undefined while it works. */
  get failure(): TinyASRError | undefined {
    return this.#failure;
  }

  init(config: InitConfig, options: RequestOptions = {}) {
    return this.#request<EngineInfo>(
      (id) => ({ type: 'INIT', id, protocol: PROTOCOL_VERSION, config }),
      [config.wasm],
      (event) => (event.type === 'READY' ? event.info : undefined),
      options,
    );
  }

  /** Resolves to null when nobody speaks. */
  detect(config: DetectConfig, options: RequestOptions = {}) {
    return this.#request<DetectedLanguage | null>(
      (id) => ({ type: 'DETECT', id, protocol: PROTOCOL_VERSION, config }),
      [config.wasm, config.samples.buffer],
      (event) => (event.type === 'DETECTED' ? event.detected : undefined),
      options,
    );
  }

  transcribe(samples: Float32Array<ArrayBuffer>, sampleRate: number, options: RequestOptions = {}) {
    return this.#request<Transcript>(
      (id) => ({ type: 'TRANSCRIBE', id, samples, sampleRate }),
      [samples.buffer],
      (event) => (event.type === 'RESULT' ? event.transcript : undefined),
      options,
    );
  }

  /** Starts a live job. Audio may be sent at once; the worker processes commands in order. */
  startLive(sampleRate: number, handlers: LiveHandlers): LiveJob {
    const id = this.#nextId++;
    let settle: { resolve: (t: Transcript) => void; reject: (e: unknown) => void } | undefined;
    this.#jobs.set(id, {
      onEvent: (event) => {
        if (event.type === 'ACK') handlers.onAck(event.samples);
        else if (event.type === 'PARTIAL') handlers.onPartial(event.segment);
        else if (event.type === 'FINAL') handlers.onFinal(event.segment);
        else if (event.type === 'RESULT') {
          this.#jobs.delete(id);
          settle?.resolve(event.transcript);
        }
      },
      onFailure: (error) => {
        handlers.onFailure(error);
        settle?.reject(error);
      },
    });
    this.#send({ type: 'START', id, sampleRate });
    return {
      send: (samples) => this.#send({ type: 'AUDIO', id, samples }, [samples.buffer]),
      stop: () =>
        new Promise<Transcript>((resolve, reject) => {
          if (this.#failure) return reject(this.#failure);
          settle = { resolve, reject };
          this.#send({ type: 'STOP', id });
        }),
      cancel: () => {
        this.#jobs.delete(id);
        this.#send({ type: 'CANCEL', id });
        settle?.reject(aborted());
      },
    };
  }

  /** Stops the worker. Jobs in progress, and all later ones, fail with `reason`. */
  terminate(reason: TinyASRError): void {
    if (this.#failure) return;
    this.#failure = reason;
    this.#worker.onmessage = this.#worker.onerror = this.#worker.onmessageerror = null;
    this.#worker.terminate();
    const jobs = [...this.#jobs.values()];
    this.#jobs.clear();
    for (const job of jobs) job.onFailure(reason);
  }

  #request<T>(
    command: (id: number) => Command,
    transfer: Transferable[],
    read: (event: WorkerEvent) => T | undefined,
    { onProgress, onSegment, signal }: RequestOptions,
  ): Promise<T> {
    if (this.#failure) return Promise.reject(this.#failure);
    if (signal?.aborted) return Promise.reject(aborted());
    const id = this.#nextId++;
    return new Promise<T>((resolve, reject) => {
      // The caller gets control back at once; the worker drops the job at its next check.
      const abort = () => {
        this.#jobs.delete(id);
        this.#send({ type: 'CANCEL', id });
        reject(aborted());
      };
      const finish = () => {
        this.#jobs.delete(id);
        signal?.removeEventListener('abort', abort);
      };
      signal?.addEventListener('abort', abort, { once: true });
      this.#jobs.set(id, {
        onEvent: (event) => {
          if (event.type === 'PROGRESS') return onProgress?.(event.progress);
          if (event.type === 'FINAL') return onSegment?.(event.segment);
          const value = read(event);
          if (value === undefined) return;
          finish();
          resolve(value);
        },
        onFailure: (error) => {
          finish();
          reject(error);
        },
      });
      this.#send(command(id), transfer);
    });
  }

  #send(command: Command, transfer: Transferable[] = []): void {
    if (!this.#failure) this.#worker.postMessage(command, transfer);
  }

  #receive(event: WorkerEvent): void {
    if (event.type !== 'ERROR') {
      this.#jobs.get(event.id)?.onEvent(event);
      return;
    }
    const error = new TinyASRError(event.error.code, event.error.message);
    // A crash inside WebAssembly leaves the engine in an unknown state.
    if (error.code === 'WORKER_FAILED') return this.terminate(error);
    const job = this.#jobs.get(event.id);
    this.#jobs.delete(event.id);
    job?.onFailure(error);
  }
}

export function createWorker(url: string): Worker {
  if (typeof Worker !== 'function') {
    throw new TinyASRError('UNSUPPORTED_BROWSER', 'This environment has no Web Workers');
  }
  try {
    return new Worker(url, { name: 'tinyasr' });
  } catch (cause) {
    throw toTinyASRError(cause, 'WORKER_FAILED');
  }
}
