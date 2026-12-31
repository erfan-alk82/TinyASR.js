import { DEFAULT_LIMITS, decodeInput } from './audio/decode.js';
import { loadWasm } from './assets.js';
import { assertSupported } from './capabilities.js';
import { TinyASRError, abortable, throwIfAborted, toTinyASRError } from './errors.js';
import { loadManifest, resolveDetector } from './models/manifest.js';
import type { DetectOptions, DetectedLanguage, PCM } from './types.js';
import { createWorkerClient } from './worker/start.js';

/**
 * Tells which language is spoken in a recording, so that only one recognition model has to be
 * downloaded. Undefined when nobody speaks. It runs in a worker of its own that ends afterwards.
 */
export async function detectLanguage(
  input: Blob | AudioBuffer | PCM,
  options: DetectOptions = {},
): Promise<DetectedLanguage | undefined> {
  const { signal, onProgress, limits } = options;
  throwIfAborted(signal);
  assertSupported();
  if (options.languages?.length === 0) {
    throw new TinyASRError('INVALID_ARGUMENT', 'Give at least one language to choose from');
  }
  const [pcm, files, { wasm }] = await abortable(
    Promise.all([
      decodeInput(input, { ...DEFAULT_LIMITS, ...limits }),
      loadManifest(options.manifestUrl, signal).then(resolveDetector),
      loadWasm(options),
    ]),
    signal,
  );
  const client = await createWorkerClient(options.workerUrl);
  try {
    const detected = await client.detect(
      {
        detector: files.detector,
        vad: files.vad,
        cache: options.cache ?? true,
        wasm,
        languages: options.languages ?? files.languages,
        // A copy, because it is moved to the worker.
        samples: pcm.samples.slice(),
        sampleRate: pcm.sampleRate,
      },
      { onProgress, signal },
    );
    return detected ?? undefined;
  } catch (error) {
    throw toTinyASRError(error, 'WORKER_FAILED');
  } finally {
    client.terminate(new TinyASRError('DISPOSED', 'The language detector has finished'));
  }
}
