import type { Word } from '../types.js';
import { createMemory, instantiate } from './runtime.js';

/** Beam width of full-context decoding. Upstream's demo uses greedy search too: a wider beam is slower. */
const GREEDY = 1;

export type StreamEvent =
  | { type: 'commit'; words: Word[] }
  | { type: 'partial'; open: Word[]; tail: Word[] }
  | { type: 'replace'; words: Word[] }
  | { type: 'eou'; at: number; p: number };

/** Recognition of a recording, in pieces. All audio is 16 kHz mono. */
export interface FileRecognizer {
  push(samples: Float32Array): void;
  finish(): void;
  /** The next recognized piece, or undefined when more audio is needed. */
  next(): Word[] | undefined;
  /** Seconds of audio recognized so far. */
  position(): number;
  free(): void;
}

export interface StreamRecognizer {
  push(samples: Float32Array): StreamEvent[];
  finish(): StreamEvent[];
  free(): void;
}

export interface Engine {
  readonly version: number;
  createFile(language: string): FileRecognizer;
  createStream(language: string): StreamRecognizer;
}

export interface EngineSource {
  wasm: BufferSource;
  asr: Uint8Array;
  vad: Uint8Array;
}

/** Starts the engine and loads the models into it. */
export async function createEngine({ wasm: source, asr, vad }: EngineSource): Promise<Engine> {
  const wasm = await instantiate(source);
  const memory = createMemory(wasm);
  const models = memory.withBytes(asr, (asrPointer, asrLength) =>
    memory.withBytes(vad, (vadPointer, vadLength) =>
      memory.create((error, length) =>
        wasm.tinyasr_load(asrPointer, asrLength, vadPointer, vadLength, error, length),
      ),
    ),
  );

  return {
    version: wasm.tinyasr_version(),

    createFile(language) {
      const file = memory.withString(language, (code) =>
        memory.create((error, length) =>
          wasm.tinyasr_file_new(models, code, GREEDY, error, length),
        ),
      );
      return {
        push: (samples) =>
          memory.withSamples(samples, (pointer) =>
            wasm.tinyasr_file_push(file, pointer, samples.length),
          ),
        finish: () => wasm.tinyasr_file_finish(file),
        next() {
          const json = wasm.tinyasr_file_next(file);
          return json ? (JSON.parse(memory.readString(json)) as Word[]) : undefined;
        },
        position: () => wasm.tinyasr_file_position(file),
        free: () => wasm.tinyasr_file_free(file),
      };
    },

    createStream(language) {
      const session = memory.withString(language, (code) =>
        memory.create((error, length) =>
          wasm.tinyasr_session_new(models, code, wasm.tinyasr_clock(), GREEDY, 0, error, length),
        ),
      );
      const read = (json: number) => JSON.parse(memory.readString(json)) as StreamEvent[];
      return {
        push: (samples) =>
          read(
            memory.withSamples(samples, (pointer) =>
              wasm.tinyasr_session_push(session, pointer, samples.length),
            ),
          ),
        finish: () => read(wasm.tinyasr_session_finish(session)),
        free: () => wasm.tinyasr_session_free(session),
      };
    },
  };
}
