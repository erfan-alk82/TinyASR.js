import { TinyASRError } from '../errors.js';
import { ENGINE_ABI } from '../models/manifest.js';
import type { Word } from '../types.js';

const ERROR_BYTES = 512;
/** Beam width of full-context decoding. Upstream's demo uses greedy search too: a wider beam is slower. */
const GREEDY = 1;

/** The part of the engine's C API (upstream `include/tinyasr.h`) used here. Pointers are numbers. */
interface Exports {
  memory: WebAssembly.Memory;
  tinyasr_alloc(bytes: number): number;
  tinyasr_dealloc(pointer: number, bytes: number): void;
  tinyasr_clock(): number;
  tinyasr_version(): number;
  tinyasr_load(
    asr: number,
    asrLen: number,
    vad: number,
    vadLen: number,
    err: number,
    errLen: number,
  ): number;
  tinyasr_free(models: number): void;
  tinyasr_file_new(models: number, lang: number, beam: number, err: number, errLen: number): number;
  tinyasr_file_push(file: number, pcm: number, length: number): void;
  tinyasr_file_finish(file: number): void;
  tinyasr_file_next(file: number): number;
  tinyasr_file_position(file: number): number;
  tinyasr_file_free(file: number): void;
  tinyasr_session_new(
    models: number,
    lang: number,
    clock: number,
    beam: number,
    lowCpu: number,
    err: number,
    errLen: number,
  ): number;
  tinyasr_session_push(session: number, pcm: number, length: number): number;
  tinyasr_session_finish(session: number): number;
  tinyasr_session_free(session: number): void;
}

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

const incompatible = (message: string, cause?: unknown): TinyASRError =>
  new TinyASRError('MODEL_INCOMPATIBLE', message, { cause });

async function instantiate(wasm: BufferSource): Promise<Exports> {
  let exports: Exports;
  try {
    const imports = { env: { now: () => performance.now() / 1_000 } };
    const { instance } = await WebAssembly.instantiate(wasm, imports);
    exports = instance.exports as unknown as Exports;
  } catch (cause) {
    throw new TinyASRError('UNSUPPORTED_BROWSER', 'The WebAssembly engine could not start', {
      cause,
    });
  }
  const version = exports.tinyasr_version?.();
  if (version !== ENGINE_ABI) {
    throw incompatible(`The engine has version ${version}; this package needs ${ENGINE_ABI}`);
  }
  return exports;
}

/** Copies data in and out of the engine's memory. Views are made per use: growing memory detaches them. */
function createMemory(wasm: Exports) {
  const bytes = () => new Uint8Array(wasm.memory.buffer);

  function withBytes<T>(data: Uint8Array, run: (pointer: number, length: number) => T): T {
    const pointer = wasm.tinyasr_alloc(data.length);
    if (!pointer) throw new TinyASRError('WORKER_FAILED', 'The engine is out of memory');
    try {
      bytes().set(data, pointer);
      return run(pointer, data.length);
    } finally {
      wasm.tinyasr_dealloc(pointer, data.length);
    }
  }

  function readString(pointer: number): string {
    const memory = bytes();
    return new TextDecoder().decode(memory.slice(pointer, memory.indexOf(0, pointer)));
  }

  return {
    withBytes,
    readString,
    withSamples: <T>(samples: Float32Array, run: (pointer: number) => T): T =>
      withBytes(new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength), run),
    withString: <T>(text: string, run: (pointer: number) => T): T =>
      withBytes(new TextEncoder().encode(`${text}\0`), run),
    /** Runs a call that returns an object, or null with the reason written to a buffer. */
    create(call: (error: number, errorLength: number) => number): number {
      return withBytes(new Uint8Array(ERROR_BYTES), (error) => {
        const object = call(error, ERROR_BYTES);
        if (!object) throw incompatible(readString(error) || 'The engine rejected its input');
        return object;
      });
    },
  };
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
