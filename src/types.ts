/** Lifecycle of an engine as reported by the React hook. */
export type Status =
  'idle' | 'loading' | 'ready' | 'recording' | 'processing' | 'error' | 'disposed';

export interface Progress {
  phase: 'download' | 'verify' | 'initialize' | 'transcribe';
  /** Bytes for `download` and `verify`, seconds of audio for `transcribe`, steps for `initialize`. */
  loaded: number;
  total?: number;
}

/** A recognized word. Times are seconds from the start of the input. */
export interface Word {
  text: string;
  start: number;
  end: number;
  /** Written without a space before it, as in Chinese or Khmer. */
  join?: boolean;
}

export interface Segment {
  id: string;
  text: string;
  start?: number;
  end?: number;
  words?: Word[];
}

export interface Transcript {
  text: string;
  /** The model's own code for the recognized language, for example `fa` or `uz-Latn`. */
  language: string;
  /** Duration of the audio in seconds, not the time spent recognizing it. */
  duration: number;
  segments: Segment[];
}

/** Mono samples in the range [-1, 1]. */
export interface PCM {
  samples: Float32Array;
  sampleRate: number;
}

export interface Limits {
  /** Largest accepted `Blob`, in bytes. Default: 50 MiB. */
  maxFileBytes?: number;
  /** Longest accepted recording, in seconds. Default: 600. */
  maxDurationSeconds?: number;
}

export interface Options {
  /** One language code, such as `en` or `fa`. See `listModels()`. */
  language: string;
  /** Model id, when several models know the language. Default: the manifest's choice. */
  model?: string;
  /** A self-hosted manifest. Relative model URLs resolve against it. */
  manifestUrl?: string;
  /** A self-hosted engine binary, used instead of the embedded one. */
  wasmUrl?: string;
  /** A self-hosted `assets/worker.js`, for a Content Security Policy without `blob:`. */
  workerUrl?: string;
  /** A self-hosted `assets/pcm.worklet.js`, for a Content Security Policy without `blob:`. */
  workletUrl?: string;
  /** Keep the model in Cache Storage for offline reuse. Default: true. */
  cache?: boolean;
  limits?: Limits;
  /** Aborts loading. It does not affect the engine once `createTinyASR` has resolved. */
  signal?: AbortSignal;
  onProgress?: (progress: Progress) => void;
}

export interface TranscribeOptions {
  signal?: AbortSignal;
  /** Each finished segment, in order, while the rest of the recording is still being recognized. */
  onSegment?: (segment: Segment) => void;
}

export interface DetectOptions extends Pick<
  Options,
  'manifestUrl' | 'wasmUrl' | 'workerUrl' | 'cache' | 'limits' | 'signal' | 'onProgress'
> {
  /** The language codes to choose from. Default: every language of the manifest. */
  languages?: readonly string[];
}

export interface DetectedLanguage {
  /** One of the given codes, ready to use as `language`. */
  language: string;
  /** Probability among the given codes, 0 to 1. Low when the speech is in none of them. */
  confidence: number;
}

export interface StreamOptions {
  /** The current draft. Each call replaces the previous draft; empty text clears it. */
  onPartial?: (segment: Segment) => void;
  /** A finished segment. Called exactly once per segment. */
  onFinal?: (segment: Segment) => void;
  /** The session failed and the microphone was released. */
  onError?: (error: Error) => void;
  /** Loudness of each captured block (RMS, 0 to 1), for a level meter. */
  onLevel?: (level: number) => void;
  /** A copy of each captured block of mono samples, to draw or to keep the recording. */
  onAudio?: (samples: Float32Array, sampleRate: number) => void;
  /** Cancels the session. */
  signal?: AbortSignal;
}

export interface Session {
  /** Releases the microphone, recognizes what is queued and returns the whole transcript. */
  stop(): Promise<Transcript>;
  /** Releases the microphone and discards unfinished work. */
  cancel(): Promise<void>;
}

export interface EngineInfo {
  modelId: string;
  language: string;
  engineVersion: number;
  runtime: 'simd' | 'relaxed-simd' | 'custom';
  /** True when no model bytes were downloaded. */
  fromCache: boolean;
}

export interface TinyASR {
  readonly info: EngineInfo;
  transcribe(input: Blob | AudioBuffer | PCM, options?: TranscribeOptions): Promise<Transcript>;
  startMicrophone(options?: StreamOptions): Promise<Session>;
  /** Terminates the worker and frees its memory. Safe to call more than once. */
  dispose(): Promise<void>;
}
