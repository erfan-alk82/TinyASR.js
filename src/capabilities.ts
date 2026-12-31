import { TinyASRError } from './errors.js';

/** What the current browser offers. Every field is checked on its own. */
export interface Capabilities {
  /** Transcribing files is possible. */
  supported: boolean;
  /** Live recognition is possible, if the user has a microphone and allows it. */
  microphone: boolean;
  webAssembly: boolean;
  simd: boolean;
  relaxedSimd: boolean;
  worker: boolean;
  audioDecoding: boolean;
  audioWorklet: boolean;
  /** Models can be kept for offline use. */
  cacheStorage: boolean;
  /** Needed for the microphone, the cache and model verification: HTTPS or localhost. */
  secureContext: boolean;
}

/** Minimal modules that validate only where the feature exists: `i8x16.popcnt`, and relaxed swizzle. */
const SIMD_MODULE = [
  0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15,
  253, 98, 11,
];
const RELAXED_SIMD_MODULE = [
  0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 15, 1, 13, 0, 65, 1, 253, 15,
  65, 2, 253, 15, 253, 128, 2, 11,
];

/** Safe to call anywhere, including during server-side rendering, where everything is false. */
export function getCapabilities(): Capabilities {
  const webAssembly = typeof WebAssembly === 'object';
  const validates = (module: number[]) =>
    webAssembly && WebAssembly.validate(new Uint8Array(module));
  const simd = validates(SIMD_MODULE);
  const worker = typeof Worker === 'function';
  const secureContext = globalThis.isSecureContext === true;
  const audioWorklet = typeof AudioWorkletNode === 'function';
  const supported = simd && worker && secureContext && typeof DecompressionStream === 'function';
  return {
    supported,
    microphone:
      supported &&
      audioWorklet &&
      typeof globalThis.navigator?.mediaDevices?.getUserMedia === 'function',
    webAssembly,
    simd,
    relaxedSimd: validates(RELAXED_SIMD_MODULE),
    worker,
    audioDecoding: typeof OfflineAudioContext === 'function',
    audioWorklet,
    cacheStorage: secureContext && typeof caches === 'object',
    secureContext,
  };
}

/** Throws, naming what is missing, where files cannot be transcribed. */
export function assertSupported(): void {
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
