import type { SerializedError } from '../errors.js';
import type { ModelAsset } from '../models/manifest.js';
import type { EngineInfo, Progress, Segment, Transcript } from '../types.js';

/** Checked at start-up, because a self-hosted worker can be older than the package. */
export const PROTOCOL_VERSION = 1;

export interface InitConfig {
  modelId: string;
  language: string;
  asr: ModelAsset;
  vad: ModelAsset;
  cache: boolean;
  wasm: ArrayBuffer;
  runtime: EngineInfo['runtime'];
}

/** `id` names a job: loading, one transcription or one live session. */
export type Command =
  | { type: 'INIT'; id: number; protocol: number; config: InitConfig }
  | { type: 'TRANSCRIBE'; id: number; samples: Float32Array<ArrayBuffer>; sampleRate: number }
  | { type: 'START'; id: number; sampleRate: number }
  | { type: 'AUDIO'; id: number; samples: Float32Array<ArrayBuffer> }
  | { type: 'STOP'; id: number }
  | { type: 'CANCEL'; id: number };

export type WorkerEvent =
  | { type: 'READY'; id: number; info: EngineInfo }
  | { type: 'PROGRESS'; id: number; progress: Progress }
  | { type: 'STARTED'; id: number }
  /** One AUDIO message was processed. */
  | { type: 'ACK'; id: number; samples: number }
  | { type: 'PARTIAL'; id: number; segment: Segment }
  | { type: 'FINAL'; id: number; segment: Segment }
  | { type: 'RESULT'; id: number; transcript: Transcript }
  | { type: 'ERROR'; id: number; error: SerializedError };
