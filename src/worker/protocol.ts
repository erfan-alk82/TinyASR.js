import type { SerializedError } from '../errors.js';
import type { ResolvedAsset } from '../models/manifest.js';
import type { DetectedLanguage, EngineInfo, Progress, Segment, Transcript } from '../types.js';

/** Checked at start-up, because a self-hosted worker can be older than the package. */
export const PROTOCOL_VERSION = 2;

export interface InitConfig {
  modelId: string;
  language: string;
  asr: ResolvedAsset;
  vad: ResolvedAsset;
  cache: boolean;
  wasm: ArrayBuffer;
  runtime: EngineInfo['runtime'];
}

export interface DetectConfig {
  detector: ResolvedAsset;
  vad: ResolvedAsset;
  cache: boolean;
  wasm: ArrayBuffer;
  languages: readonly string[];
  samples: Float32Array<ArrayBuffer>;
  sampleRate: number;
}

/** `id` names a job: loading, one language detection, one transcription or one live session. */
export type Command =
  | { type: 'INIT'; id: number; protocol: number; config: InitConfig }
  /** Needs no INIT: it loads the detector, answers and frees it again. */
  | { type: 'DETECT'; id: number; protocol: number; config: DetectConfig }
  | { type: 'TRANSCRIBE'; id: number; samples: Float32Array<ArrayBuffer>; sampleRate: number }
  | { type: 'START'; id: number; sampleRate: number }
  | { type: 'AUDIO'; id: number; samples: Float32Array<ArrayBuffer> }
  | { type: 'STOP'; id: number }
  | { type: 'CANCEL'; id: number };

export type WorkerEvent =
  | { type: 'READY'; id: number; info: EngineInfo }
  | { type: 'PROGRESS'; id: number; progress: Progress }
  /** Null when nobody speaks. */
  | { type: 'DETECTED'; id: number; detected: DetectedLanguage | null }
  | { type: 'STARTED'; id: number }
  /** One AUDIO message was processed. */
  | { type: 'ACK'; id: number; samples: number }
  | { type: 'PARTIAL'; id: number; segment: Segment }
  | { type: 'FINAL'; id: number; segment: Segment }
  | { type: 'RESULT'; id: number; transcript: Transcript }
  | { type: 'ERROR'; id: number; error: SerializedError };
