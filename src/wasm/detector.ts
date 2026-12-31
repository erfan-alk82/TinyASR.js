import { TinyASRError } from '../errors.js';
import type { DetectedLanguage } from '../types.js';
import { createMemory, incompatible, instantiate } from './runtime.js';

/** Upstream promises that every language code fits. */
const CODE_BYTES = 32;

export interface DetectorSource {
  wasm: BufferSource;
  detector: Uint8Array;
  vad: Uint8Array;
}

export interface Detector {
  /** The likeliest of `languages` in 16 kHz mono audio, or null when nobody speaks. */
  detect(samples: Float32Array, languages: readonly string[]): DetectedLanguage | null;
  free(): void;
}

/** Starts an engine of its own with the language detection model. */
export async function createDetector(source: DetectorSource): Promise<Detector> {
  const wasm = await instantiate(source.wasm);
  const memory = createMemory(wasm);
  const model = memory.withBytes(source.detector, (pointer, length) =>
    wasm.tinylid_load(pointer, length),
  );
  if (!model) throw incompatible('The language detection model is not valid');
  // Only speech counts: music or noise would otherwise be given a language too.
  const status = memory.withBytes(source.vad, (pointer, length) =>
    wasm.tinylid_set_vad(model, pointer, length),
  );
  if (status !== 0) throw incompatible('The voice detection model is not valid');

  return {
    detect: (samples, languages) =>
      memory.withBytes(new Uint8Array(CODE_BYTES), (code) =>
        memory.withBytes(new Uint8Array(Float32Array.BYTES_PER_ELEMENT), (probability) => {
          const status = memory.withString(languages.join(','), (list) =>
            memory.withSamples(samples, (pcm) =>
              wasm.tinylid_detect(model, pcm, samples.length, list, code, CODE_BYTES, probability),
            ),
          );
          if (status < 0) throw new TinyASRError('WORKER_FAILED', 'Language detection failed');
          if (status === 0) return null;
          return { language: memory.readString(code), confidence: memory.readFloat(probability) };
        }),
      ),
    free: () => wasm.tinylid_free(model),
  };
}
