import { TinyASRError } from '../errors.js';
import { ENGINE_ABI } from '../models/manifest.js';

const ERROR_BYTES = 512;

/** The part of the engine's C API (upstream `include/tinyasr.h` and `tinylid.h`) used here. Pointers are numbers. */
export interface Exports {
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
  tinylid_load(model: number, length: number): number;
  tinylid_free(model: number): void;
  tinylid_set_vad(model: number, vad: number, length: number): number;
  tinylid_detect(
    model: number,
    pcm: number,
    length: number,
    languages: number,
    language: number,
    languageLen: number,
    probability: number,
  ): number;
}

export const incompatible = (message: string, cause?: unknown): TinyASRError =>
  new TinyASRError('MODEL_INCOMPATIBLE', message, { cause });

/** Starts the engine binary. */
export async function instantiate(wasm: BufferSource): Promise<Exports> {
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
export function createMemory(wasm: Exports) {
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
    readFloat: (pointer: number): number =>
      new DataView(wasm.memory.buffer).getFloat32(pointer, true),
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
