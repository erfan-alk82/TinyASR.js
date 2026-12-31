import { createTinyASR } from '../engine.js';
import { TinyASRError, toTinyASRError } from '../errors.js';
import { joinSegments } from '../text.js';
import type {
  EngineInfo,
  Options,
  PCM,
  Progress,
  Segment,
  Session,
  Status,
  StreamOptions,
  TinyASR,
  Transcript,
} from '../types.js';

export type HookOptions = Omit<Options, 'signal' | 'onProgress'>;
export type StartOptions = Pick<StreamOptions, 'onLevel' | 'onAudio'>;

export interface Snapshot {
  status: Status;
  /** Latest loading or transcription progress, while either runs. */
  progress: Progress | undefined;
  /** Final text so far. */
  text: string;
  /** The live draft after `text`. */
  partial: string;
  segments: readonly Segment[];
  /** Set when a recording was stopped or a file was transcribed. */
  transcript: Transcript | undefined;
  /** Model and runtime details, once loaded. */
  info: EngineInfo | undefined;
  error: TinyASRError | undefined;
}

const NO_RESULT = {
  progress: undefined,
  text: '',
  partial: '',
  segments: [],
  transcript: undefined,
  error: undefined,
} as const;

const IDLE: Snapshot = { ...NO_RESULT, status: 'idle', info: undefined };

/**
 * The hook's state machine, independent of React. Every operation belongs to a generation; when a
 * newer operation, a cancellation or a reset has happened, late results are ignored.
 */
export class SpeechStore {
  #snapshot: Snapshot = IDLE;
  readonly #listeners = new Set<() => void>();
  #engine: TinyASR | undefined;
  #session: Session | undefined;
  #loading: Promise<boolean> | undefined;
  #operation = new AbortController();
  #isAttached = true;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  readonly getSnapshot = (): Snapshot => this.#snapshot;

  /** Called when the component mounts, also when StrictMode mounts it again. */
  attach(): void {
    this.#isAttached = true;
  }

  /** Called on unmount. Later calls do nothing: nobody would release their engine or microphone. */
  detach(): void {
    this.#isAttached = false;
    void this.reset();
  }

  /** Loads the engine. Returns whether it is ready; failures are in `error`. */
  load(options: HookOptions): Promise<boolean> {
    if (!this.#isAttached) return Promise.resolve(false);
    if (this.#engine) return Promise.resolve(true);
    if (!this.#loading) {
      const loading = this.#load(options, this.#begin('loading')).finally(() => {
        // A cancelled load may end after the next one has begun.
        if (this.#loading === loading) this.#loading = undefined;
      });
      this.#loading = loading;
    }
    return this.#loading;
  }

  async start(options: HookOptions, { onLevel, onAudio }: StartOptions = {}): Promise<void> {
    // "loading" also covers the browser's permission prompt.
    const signal = await this.#claim(options, 'loading');
    if (!signal) return;
    await this.#guard(signal, async (engine) => {
      const session = await engine.startMicrophone({
        signal,
        ...(onLevel && { onLevel }),
        ...(onAudio && { onAudio }),
        onPartial: ({ text }) => this.#update(signal, { partial: text }),
        onFinal: (segment) => this.#append(signal, segment),
        onError: (error) => this.#fail(signal, error),
      });
      if (signal.aborted) return session.cancel();
      this.#session = session;
      this.#update(signal, { status: 'recording' });
    });
  }

  async stop(): Promise<Transcript | undefined> {
    const session = this.#session;
    if (!session || this.#snapshot.status !== 'recording') return undefined;
    const { signal } = this.#operation;
    this.#update(signal, { status: 'processing' });
    return this.#guard(signal, async () => this.#complete(signal, await session.stop()));
  }

  async transcribe(
    options: HookOptions,
    input: Blob | AudioBuffer | PCM,
  ): Promise<Transcript | undefined> {
    const signal = await this.#claim(options, 'processing');
    if (!signal) return undefined;
    return this.#guard(signal, async (engine) =>
      this.#complete(
        signal,
        await engine.transcribe(input, {
          signal,
          onSegment: (segment) => this.#append(signal, segment),
        }),
      ),
    );
  }

  /** Drops the current operation and keeps a loaded engine. */
  async cancel(): Promise<void> {
    if (!['loading', 'recording', 'processing'].includes(this.#snapshot.status)) return;
    this.#abort();
    this.#set({
      ...this.#snapshot,
      status: this.#engine ? 'ready' : 'idle',
      progress: undefined,
      partial: '',
    });
  }

  /** Drops everything, including the engine and the results. */
  async reset(): Promise<void> {
    this.#abort();
    const engine = this.#engine;
    this.#engine = undefined;
    this.#set(IDLE);
    await engine?.dispose();
  }

  async #load(options: HookOptions, signal: AbortSignal): Promise<boolean> {
    try {
      const engine = await createTinyASR({
        ...options,
        signal,
        onProgress: (progress) => this.#update(this.#operation.signal, { progress }),
      });
      if (signal.aborted) {
        await engine.dispose();
        return false;
      }
      this.#engine = engine;
      this.#update(signal, { status: 'ready', progress: undefined, info: engine.info });
      return true;
    } catch (error) {
      this.#fail(signal, error);
      return false;
    }
  }

  /**
   * Loads if needed, then begins an operation. Undefined when loading failed or another operation
   * runs. Checking and beginning happen in one step, so of two rapid clicks only one wins.
   */
  async #claim(options: HookOptions, status: Status): Promise<AbortSignal | undefined> {
    const isBusy = this.#engine && this.#snapshot.status !== 'ready';
    if (isBusy || !(await this.load(options))) return undefined;
    return this.#snapshot.status === 'ready' ? this.#begin(status) : undefined;
  }

  async #guard<T>(
    signal: AbortSignal,
    run: (engine: TinyASR) => Promise<T>,
  ): Promise<T | undefined> {
    try {
      return this.#engine && (await run(this.#engine));
    } catch (error) {
      this.#fail(signal, error);
      return undefined;
    }
  }

  #append(signal: AbortSignal, segment: Segment): void {
    const segments = [...this.#snapshot.segments, segment];
    this.#update(signal, { segments, text: joinSegments(segments), partial: '' });
  }

  #complete(signal: AbortSignal, transcript: Transcript): Transcript | undefined {
    if (signal.aborted) return undefined;
    this.#session = undefined;
    const { text, segments } = transcript;
    this.#update(signal, {
      status: 'ready',
      progress: undefined,
      partial: '',
      text,
      segments,
      transcript,
    });
    return transcript;
  }

  #fail(signal: AbortSignal, cause: unknown): void {
    if (signal.aborted) return;
    const error = toTinyASRError(cause, 'WORKER_FAILED');
    this.#session = undefined;
    if (!error.recoverable) {
      void this.#engine?.dispose();
      this.#engine = undefined;
    }
    this.#update(signal, {
      status: this.#engine ? 'ready' : 'error',
      info: this.#engine?.info,
      progress: undefined,
      partial: '',
      error,
    });
  }

  /** Starts an operation: earlier ones become stale and old results are cleared. */
  #begin(status: Status): AbortSignal {
    this.#abort();
    this.#set({ ...NO_RESULT, status, info: this.#snapshot.info });
    return this.#operation.signal;
  }

  #abort(): void {
    this.#operation.abort();
    this.#operation = new AbortController();
    this.#session = undefined;
    this.#loading = undefined;
  }

  #update(signal: AbortSignal, change: Partial<Snapshot>): void {
    if (!signal.aborted) this.#set({ ...this.#snapshot, ...change });
  }

  #set(snapshot: Snapshot): void {
    this.#snapshot = snapshot;
    for (const listener of this.#listeners) listener();
  }
}
